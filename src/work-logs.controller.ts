import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { Role } from '@prisma/client';
import { AuthUser, CurrentUser, JwtGuard } from './auth';
import { PrismaService } from './prisma.service';
import { WorkLogDto } from './work-logs.dto';

@UseGuards(JwtGuard)
@Controller('work-logs')
export class WorkLogsController {
  constructor(private readonly db: PrismaService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query('userId') userId?: string, @Query('date') date?: string) {
    this.requireStaffOrAdmin(user);
    if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00.000Z`)) || new Date(`${date}T00:00:00.000Z`).toISOString().slice(0, 10) !== date)) {
      throw new BadRequestException('Invalid work log date');
    }
    return this.db.workLog.findMany({
      where: { agencyId: user.agencyId, ...(user.role === Role.TEAM_MEMBER ? { userId: user.id } : userId ? { userId } : {}),
        ...(date ? { workDate: new Date(`${date}T00:00:00.000Z`) } : {}) },
      include: { user: { select: { id: true, name: true } }, task: { select: { id: true, title: true } } },
      orderBy: [{ workDate: 'desc' }, { createdAt: 'desc' }], take: 200,
    });
  }

  @Post()
  async create(@CurrentUser() user: AuthUser, @Body() body: WorkLogDto) {
    this.requireStaff(user);
    const data = await this.fields(user, body);
    return this.db.workLog.create({ data: { ...data, agencyId: user.agencyId, userId: user.id },
      include: { user: { select: { id: true, name: true } }, task: { select: { id: true, title: true } } } });
  }

  @Patch(':id')
  async update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: WorkLogDto) {
    this.requireStaff(user);
    const entry = await this.db.workLog.findFirst({ where: { id, agencyId: user.agencyId, userId: user.id }, select: { id: true } });
    if (!entry) throw new NotFoundException('Work log entry not found');
    const data = await this.fields(user, body);
    return this.db.workLog.update({ where: { id }, data,
      include: { user: { select: { id: true, name: true } }, task: { select: { id: true, title: true } } } });
  }

  @Delete(':id')
  async remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    this.requireStaff(user);
    const result = await this.db.workLog.deleteMany({ where: { id, agencyId: user.agencyId, userId: user.id } });
    if (!result.count) throw new NotFoundException('Work log entry not found');
    return { success: true };
  }

  private requireStaffOrAdmin(user: AuthUser) {
    if (user.role !== Role.TEAM_MEMBER && user.role !== Role.ADMIN) throw new ForbiddenException('Staff access required');
  }

  private requireStaff(user: AuthUser) {
    if (user.role !== Role.TEAM_MEMBER) throw new ForbiddenException('Staff access required');
  }

  private async fields(user: AuthUser, body: WorkLogDto) {
    const workDate = new Date(`${body.workDate}T00:00:00.000Z`);
    if (!Number.isFinite(workDate.getTime()) || workDate.toISOString().slice(0, 10) !== body.workDate) throw new BadRequestException('Invalid work date');
    if (workDate.getTime() > Date.now()) throw new BadRequestException('Work date cannot be in the future');
    if (body.taskId) {
      const task = await this.db.staffTask.findFirst({ where: { id: body.taskId, agencyId: user.agencyId, assigneeId: user.id }, select: { id: true } });
      if (!task) throw new BadRequestException('Choose one of your assigned tasks');
    }
    return { workDate, summary: body.summary, hours: body.hours ?? null, taskId: body.taskId || null };
  }
}
