import {
  Body, Controller, DefaultValuePipe, Delete, ForbiddenException, Get, Header, HttpCode, HttpException,
  NotFoundException, Param, ParseIntPipe, Post, Query, UseGuards,
} from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsEmail, IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { randomUUID } from 'node:crypto';
import { AuthUser, CurrentUser, JwtGuard } from './auth';
import { PrismaService } from './prisma.service';

const trim = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;
const pageSize = 30;

class LeadSubmission {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  fullName!: string;

  @Transform(trim)
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @Transform(trim)
  @IsString()
  @MaxLength(40)
  @Matches(/^\+?[\d().\s-]+$/, { message: 'Enter a valid phone number' })
  @Matches(/(?:\d\D*){7}/, { message: 'Phone number must contain at least seven digits' })
  phone!: string;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  projectType!: string;

  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  projectBudget?: string;
}

@Controller('leads')
@UseGuards(JwtGuard)
export class LeadsController {
  constructor(private readonly db: PrismaService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async list(
    @CurrentUser() user: AuthUser,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) requestedPage: number,
  ) {
    if (user.role !== 'ADMIN') throw new ForbiddenException('Admin access required');
    const where = { agencyId: user.agencyId };
    const [total, agency] = await Promise.all([
      this.db.lead.count({ where }),
      this.db.agency.findUniqueOrThrow({ where: { id: user.agencyId }, select: { leadFormToken: true } }),
    ]);
    const pageCount = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(pageCount, Math.max(1, requestedPage));
    const leads = await this.db.lead.findMany({
      where,
      select: { id: true, fullName: true, email: true, phone: true, projectType: true, projectBudget: true, createdAt: true },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return { leads, total, page, pageCount, formToken: agency.leadFormToken };
  }

  @Post('form')
  @Header('Cache-Control', 'no-store')
  async enableForm(@CurrentUser() user: AuthUser) {
    if (user.role !== 'ADMIN') throw new ForbiddenException('Admin access required');
    await this.db.agency.updateMany({
      where: { id: user.agencyId, leadFormToken: null },
      data: { leadFormToken: randomUUID() },
    });
    const agency = await this.db.agency.findUniqueOrThrow({
      where: { id: user.agencyId },
      select: { leadFormToken: true },
    });
    return { formToken: agency.leadFormToken };
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    if (user.role !== 'ADMIN') throw new ForbiddenException('Admin access required');
    const result = await this.db.lead.deleteMany({ where: { id, agencyId: user.agencyId } });
    if (!result.count) throw new NotFoundException('Lead not found');
  }
}

@Controller('public/leads')
export class LeadIntakeController {
  constructor(private readonly db: PrismaService) {}

  @Post(':token')
  async submit(@Param('token') token: string, @Body() body: LeadSubmission) {
    const agency = await this.db.agency.findUnique({
      where: { leadFormToken: token },
      select: { id: true },
    });
    if (!agency) throw new NotFoundException('Contact form not found');

    const bucket = Math.floor(Date.now() / (10 * 60 * 1000));
    const key = `leads:${agency.id}:${bucket}`;
    const quota = await this.db.imageUploadQuota.upsert({
      where: { key },
      create: { key, count: 1 },
      update: { count: { increment: 1 } },
      select: { count: true },
    });
    if (quota.count > 100) throw new HttpException('Too many submissions. Try again in a few minutes.', 429);

    await this.db.lead.create({
      data: {
        agencyId: agency.id,
        fullName: body.fullName,
        email: body.email,
        phone: body.phone,
        projectType: body.projectType,
        projectBudget: body.projectBudget || null,
      },
      select: { id: true },
    });
    return { accepted: true };
  }
}
