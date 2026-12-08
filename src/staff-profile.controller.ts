import { Body, Controller, ForbiddenException, Get, NotFoundException, Put, UseGuards } from '@nestjs/common';
import { Role } from '@prisma/client';
import { AuthUser, CurrentUser, JwtGuard } from './auth';
import { PrismaService } from './prisma.service';
import { UpdateStaffProfileDto } from './staff-profile.dto';

const fields = { id: true, name: true, email: true, designation: true, department: true, phone: true, joinedDate: true, avatarUrl: true,
  client: { select: { name: true, logoUrl: true } } };

@UseGuards(JwtGuard)
@Controller('account-profile')
export class StaffProfileController {
  constructor(private readonly db: PrismaService) {}

  @Get()
  async get(@CurrentUser() user: AuthUser) {
    this.requireAccount(user);
    const profile = await this.db.user.findFirst({ where: { id: user.id, agencyId: user.agencyId, role: { in: [Role.TEAM_MEMBER, Role.CLIENT] }, deletedAt: null }, select: fields });
    if (!profile) throw new NotFoundException('Profile not found');
    return profile;
  }

  @Put()
  async update(@CurrentUser() user: AuthUser, @Body() body: UpdateStaffProfileDto) {
    this.requireAccount(user);
    const result = await this.db.user.updateMany({ where: { id: user.id, agencyId: user.agencyId, role: { in: [Role.TEAM_MEMBER, Role.CLIENT] }, deletedAt: null },
      data: { name: body.name, phone: body.phone || null } });
    if (!result.count) throw new NotFoundException('Profile not found');
    return this.get(user);
  }

  private requireAccount(user: AuthUser) {
    if (user.role !== Role.TEAM_MEMBER && user.role !== Role.CLIENT) throw new ForbiddenException('Client or staff access required');
  }
}
