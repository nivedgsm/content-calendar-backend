import { Body, Controller, ForbiddenException, Get, NotFoundException, Put, UseGuards } from '@nestjs/common';
import { AuthUser, CurrentUser, JwtGuard } from './auth';
import { PrismaService } from './prisma.service';
import { UpdateMediaCompanyDto } from './media-company.dto';

const profileFields = { id: true, name: true, legalName: true, email: true, phone: true, website: true, address: true, description: true };

@UseGuards(JwtGuard)
@Controller('media-company')
export class MediaCompanyController {
  constructor(private readonly db: PrismaService) {}

  @Get()
  async get(@CurrentUser() user: AuthUser) {
    if (user.role === 'CLIENT') throw new ForbiddenException('Media company access required');
    const profile = await this.db.agency.findUnique({ where: { id: user.agencyId }, select: profileFields });
    if (!profile) throw new NotFoundException('Media company not found');
    return profile;
  }

  @Put()
  async update(@CurrentUser() user: AuthUser, @Body() body: UpdateMediaCompanyDto) {
    if (user.role !== 'ADMIN') throw new ForbiddenException('Admin access required');
    const updated = await this.db.agency.updateMany({
      where: { id: user.agencyId },
      data: { name: body.name, legalName: body.legalName || null, email: body.email || null,
        phone: body.phone || null, website: body.website || null, address: body.address || null,
        description: body.description || null },
    });
    if (!updated.count) throw new NotFoundException('Media company not found');
    return this.db.agency.findUnique({ where: { id: user.agencyId }, select: profileFields });
  }
}
