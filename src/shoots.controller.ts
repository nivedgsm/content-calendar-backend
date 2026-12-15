import { BadRequestException, Body, Controller, Delete, Get, Param, Post, Put, Query, UseGuards, ForbiddenException, NotFoundException } from '@nestjs/common';
import { PrismaService } from './prisma.service';
import { Role, TaskDepartment, TaskPriority, TaskType } from '@prisma/client';
import { JwtGuard, CurrentUser, AuthUser } from './auth';
import { NotificationsService } from './notifications.service';

@UseGuards(JwtGuard)
@Controller('shoots')
export class ShootsController {
  constructor(private db: PrismaService, private notifications: NotificationsService) {}

  @Get()
  async list(@CurrentUser() u: AuthUser, @Query('clientId') clientId?: string) {
    if (u.role === Role.TEAM_MEMBER) {
      const production = await this.db.user.findFirst({ where: { id: u.id, agencyId: u.agencyId, role: Role.TEAM_MEMBER, department: TaskDepartment.PRODUCTION, deletedAt: null }, select: { id: true } });
      if (!production) throw new ForbiddenException('Production staff access required');
    }
    const where = { client: { agencyId: u.agencyId, ...(u.role === Role.CLIENT ? { id: u.clientId || 'none' } : {}) }, ...(clientId && u.role !== Role.CLIENT ? { clientId } : {}) };
    const client = { select: { id: true, name: true, color: true } } as const;
    const orderBy = { date: 'asc' } as const;
    if (u.role !== Role.ADMIN) return this.db.shoot.findMany({ where, include: { client }, orderBy });
    const shoots = await this.db.shoot.findMany({
      where, orderBy, include: {
        client,
        staffTasks: {
          where: { assigneeId: { not: null } },
          select: { assignee: { select: { id: true, name: true } } },
        },
      },
    });
    return shoots.map(({ staffTasks, ...shoot }) => ({
      ...shoot, crewMembers: staffTasks.flatMap(task => task.assignee ? [task.assignee] : []),
    }));
  }

  @Post()
  async create(@Body() b: any, @CurrentUser() u: AuthUser) {
    if (u.role !== Role.ADMIN) throw new ForbiddenException('Admin access required');
    const client = await this.db.client.findFirst({ where: { id: b.clientId, agencyId: u.agencyId }, select: { id: true, name: true } });
    if (!client) throw new NotFoundException('Client not found');
    const productionStaff = await this.selectedCrew(u.agencyId, b.crewIds);
    const shoot = await this.db.$transaction(async tx => {
      const created = await tx.shoot.create({ data: { title: b.title, date: new Date(b.date), startTime: b.startTime || null, endTime: b.endTime || null, location: b.location, crew: productionStaff ? productionStaff.map(staff => staff.name).join(', ') : b.crew, shotList: b.shotList, notes: b.notes, clientId: client.id } });
      if (productionStaff?.length) await tx.staffTask.createMany({ data: productionStaff.map(staff => this.shootTask(created, client.name, u.agencyId, staff.id)) });
      return created;
    });
    await this.notifications.toClient(client.id, {
      type: 'SHOOT_SCHEDULED',
      title: 'New shoot scheduled',
      message: `${shoot.title} has been scheduled.`,
      link: '/shoots',
    });
    for (const staff of productionStaff ?? []) await this.notifications.toUser(staff.id, {
      type: 'SHOOT_TASK_ASSIGNED', title: 'Shoot task assigned',
      message: `${shoot.title} for ${client.name} is scheduled.`, link: '/tasks',
    });
    return shoot;
  }

  @Put(':id')
  async update(@Param('id') id: string, @Body() b: any, @CurrentUser() u: AuthUser) {
    if (u.role !== Role.ADMIN) throw new ForbiddenException('Admin access required');
    const s = await this.db.shoot.findFirst({ where: { id, client: { agencyId: u.agencyId } }, include: { client: { select: { name: true } } } });
    if (!s) throw new NotFoundException();
    const crew = await this.selectedCrew(u.agencyId, b.crewIds);
    const { shoot, retained, added } = await this.db.$transaction(async tx => {
      const shoot = await tx.shoot.update({ where: { id }, data: { title: b.title, date: b.date ? new Date(b.date) : undefined, startTime: b.startTime === '' ? null : b.startTime, endTime: b.endTime === '' ? null : b.endTime, location: b.location, crew: crew ? crew.map(staff => staff.name).join(', ') : b.crew, shotList: b.shotList, notes: b.notes } });
      const assignments = await tx.staffTask.findMany({
        where: { shootId: id, assigneeId: { not: null } }, select: { id: true, assigneeId: true },
      });
      const crewIds = crew && new Set(crew.map(staff => staff.id));
      const retained = assignments.filter(task => !crewIds || crewIds.has(task.assigneeId!));
      const removed = assignments.filter(task => crewIds && !crewIds.has(task.assigneeId!));
      const assigned = new Set(assignments.map(task => task.assigneeId));
      const added = crew?.filter(staff => !assigned.has(staff.id)) ?? [];
      if (removed.length) await tx.staffTask.updateMany({
        where: { id: { in: removed.map(task => task.id) } }, data: { assigneeId: null },
      });
      if (retained.length) await tx.staffTask.updateMany({ where: { id: { in: retained.map(task => task.id) } }, data: {
        title: `Shoot: ${shoot.title}`, description: this.shootDescription(shoot, s.client.name),
        deadline: this.shootDeadline(shoot.date),
      } });
      if (added.length) await tx.staffTask.createMany({ data: added.map(staff => this.shootTask(shoot, s.client.name, u.agencyId, staff.id)) });
      return { shoot, retained, added };
    });
    await this.notifications.toClient(s.clientId, {
      type: 'SHOOT_UPDATED',
      title: 'Shoot schedule updated',
      message: `${shoot.title} has been updated.`,
      link: '/shoots',
    });
    for (const assignment of retained) await this.notifications.toUser(assignment.assigneeId!, {
      type: 'SHOOT_UPDATED', title: 'Shoot schedule updated', message: `${shoot.title} has been updated.`, link: '/shoots',
    });
    for (const staff of added) await this.notifications.toUser(staff.id, {
      type: 'SHOOT_TASK_ASSIGNED', title: 'Shoot task assigned',
      message: `${shoot.title} for ${s.client.name} is scheduled.`, link: '/tasks',
    });
    return shoot;
  }

  @Delete(':id')
  async remove(@Param('id') id: string, @CurrentUser() u: AuthUser) {
    if (u.role !== 'ADMIN') throw new ForbiddenException();
    const shoot = await this.db.shoot.findFirst({ where: { id, client: { agencyId: u.agencyId } } });
    if (!shoot) return { success: true };
    const assignments = await this.db.staffTask.findMany({ where: { shootId: shoot.id, assigneeId: { not: null } }, select: { assigneeId: true } });
    await this.db.shoot.delete({ where: { id } });
    await this.notifications.toClient(shoot.clientId, {
      type: 'SHOOT_CANCELLED',
      title: 'Shoot cancelled',
      message: `${shoot.title} has been removed from the schedule.`,
      link: '/shoots',
    });
    for (const assignment of assignments) await this.notifications.toUser(assignment.assigneeId!, {
      type: 'SHOOT_CANCELLED', title: 'Shoot cancelled', message: `${shoot.title} has been removed from the schedule.`, link: '/shoots',
    });
    return { success: true };
  }

  private async selectedCrew(agencyId: string, value: unknown) {
    if (value === undefined) return undefined;
    if (!Array.isArray(value) || value.some(id => typeof id !== 'string' || !id)) {
      throw new BadRequestException('Choose Production employees for the crew');
    }
    const ids = [...new Set<string>(value)];
    if (!ids.length) return [];
    const staff = await this.db.user.findMany({
      where: { id: { in: ids }, agencyId, role: Role.TEAM_MEMBER, department: TaskDepartment.PRODUCTION, deletedAt: null },
      select: { id: true, name: true }, orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
    if (staff.length !== ids.length) throw new BadRequestException('Choose Production employees from your media company');
    return staff;
  }

  private shootDeadline(date: Date) {
    return new Date(`${date.toISOString().slice(0, 10)}T18:29:59.000Z`);
  }

  private shootDescription(shoot: { title: string; date: Date; startTime: string | null; location: string | null; shotList: string | null; notes: string | null }, clientName: string) {
    return [`Shoot for ${clientName}.`, `Date: ${shoot.date.toISOString().slice(0, 10)}${shoot.startTime ? `, ${shoot.startTime}` : ''}.`,
      shoot.location ? `Location: ${shoot.location}` : '', shoot.shotList ? `Shot list: ${shoot.shotList}` : '', shoot.notes ? `Notes: ${shoot.notes}` : ''].filter(Boolean).join('\n');
  }

  private shootTask(shoot: { id: string; title: string; date: Date; startTime: string | null; location: string | null; shotList: string | null; notes: string | null }, clientName: string, agencyId: string, assigneeId: string) {
    return { shootId: shoot.id, title: `Shoot: ${shoot.title}`, description: this.shootDescription(shoot, clientName),
      department: TaskDepartment.PRODUCTION, priority: TaskPriority.HIGH, type: TaskType.SHOOTS,
      deadline: this.shootDeadline(shoot.date), allottedAt: new Date(), agencyId, assigneeId };
  }
}
