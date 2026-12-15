import {
  BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Header, NotFoundException,
  Param, Patch, Post, StreamableFile, UploadedFile, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Prisma, Role, TaskStatus } from '@prisma/client';
import { AuthUser, CurrentUser, JwtGuard } from './auth';
import { CreateStaffAccountDto, EmployeeProfileDto, ResetAccountPasswordDto } from './auth.dto';
import { AuthService } from './auth.service';
import { PrismaService } from './prisma.service';
import { CreateStaffTasksDto, StaffTaskDto, TaskAttachmentDto, TaskCommentDto, TaskStatusDto } from './staff-tasks.dto';
import { NotificationsService } from './notifications.service';

const statusLabels = {
  NOT_STARTED: 'Not Started', IN_PROGRESS: 'In Progress', REVIEW: 'Review',
  REVISION: 'Revision', COMPLETED: 'Completed',
} satisfies Record<TaskStatus, string>;
const maxAttachmentBytes = 4 * 1024 * 1024;
const person = { id: true, name: true };
const staffAccount = { ...person, email: true, role: true, designation: true, department: true, phone: true, joinedDate: true, avatarUrl: true };
const taskSummary = {
  include: { assignee: { select: person }, _count: { select: { comments: true, attachments: true } } },
} satisfies Prisma.StaffTaskDefaultArgs;
const taskDetail = {
  include: {
    ...taskSummary.include,
    comments: { include: { author: { select: person } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
    attachments: {
      select: { id: true, fileName: true, size: true, kind: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    },
  },
} satisfies Prisma.StaffTaskDefaultArgs;

@UseGuards(JwtGuard)
@Controller('staff-tasks')
export class StaffTasksController {
  constructor(private readonly db: PrismaService, private readonly auth: AuthService, private readonly notifications: NotificationsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.db.staffTask.findMany({
      where: this.scope(user),
      orderBy: [{ deadline: 'asc' }, { id: 'asc' }],
      ...taskSummary,
    });
  }

  @Get('assignees')
  listAssignees(@CurrentUser() user: AuthUser) {
    this.requireAdmin(user);
    return this.db.user.findMany({
      where: { agencyId: user.agencyId, role: Role.TEAM_MEMBER, deletedAt: null },
      select: staffAccount,
      orderBy: [{ name: 'asc' }, { email: 'asc' }],
    });
  }

  @Post('assignees')
  createAssignee(@CurrentUser() user: AuthUser, @Body() body: CreateStaffAccountDto) {
    this.requireAdmin(user);
    return this.auth.createStaffAccount({ ...body, agencyId: user.agencyId });
  }

  @Patch('assignees/:id/password')
  resetStaffPassword(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: ResetAccountPasswordDto) {
    this.requireAdmin(user);
    return this.auth.resetAccountPassword(user.agencyId, id, Role.TEAM_MEMBER, body.password);
  }

  @Delete('assignees/:id')
  async removeAssignee(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    this.requireAdmin(user);
    const removed = await this.db.$transaction(async tx => {
      const result = await tx.user.updateMany({
        where: { id, agencyId: user.agencyId, role: Role.TEAM_MEMBER, deletedAt: null },
        data: { deletedAt: new Date(), email: `${id}@deleted.contentflow.invalid` },
      });
      if (result.count) {
        await tx.refreshToken.deleteMany({ where: { userId: id } });
        await tx.staffTask.updateMany({ where: { agencyId: user.agencyId, assigneeId: id, status: { not: TaskStatus.COMPLETED } }, data: { assigneeId: null } });
      }
      return result.count;
    });
    if (!removed) throw new NotFoundException('Employee not found');
    return { success: true };
  }

  @Patch('assignees/:id')
  async editAssignee(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: EmployeeProfileDto) {
    this.requireAdmin(user);
    let updated: { count: number };
    try {
      updated = await this.db.user.updateMany({
        where: { id, agencyId: user.agencyId, role: Role.TEAM_MEMBER, deletedAt: null },
        data: { name: body.name, email: body.email, designation: body.designation || null,
          department: body.department || null, phone: body.phone || null,
          joinedDate: body.joinedDate ? new Date(body.joinedDate + 'T00:00:00.000Z') : null },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new BadRequestException('An account with this email already exists');
      }
      throw error;
    }
    if (!updated.count) throw new NotFoundException('Employee not found');
    return this.db.user.findUnique({ where: { id }, select: staffAccount });
  }

  @Get(':id')
  async detail(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const task = await this.db.staffTask.findUnique({ where: { id, ...this.scope(user) }, ...taskDetail });
    if (!task) throw new NotFoundException('Task not found');
    return task;
  }

  @Post()
  async create(@CurrentUser() user: AuthUser, @Body() body: StaffTaskDto) {
    const [task] = await this.createAssignments(user, body, [body.assigneeId]);
    return task;
  }

  @Post('assignments')
  createBatch(@CurrentUser() user: AuthUser, @Body() body: CreateStaffTasksDto) {
    return this.createAssignments(user, body, body.assigneeIds);
  }

  private async createAssignments(user: AuthUser, body: StaffTaskDto | CreateStaffTasksDto, assigneeIds: string[]) {
    this.requireAdmin(user);
    const data = this.taskFields(body);
    await this.validateAssignees(user.agencyId, assigneeIds);
    const tasks = await this.db.$transaction(assigneeIds.map(assigneeId => this.db.staffTask.create({
      data: { ...data, description: data.description ?? '', agencyId: user.agencyId, assigneeId },
      ...taskDetail,
    })));
    await Promise.all(tasks.map(task => this.notifications.toUser(task.assigneeId!, {
      type: 'TASK_ASSIGNED', title: 'New task assigned', message: `${task.title} has been assigned to you.`, link: '/tasks',
    })));
    return tasks;
  }

  @Patch(':id')
  async edit(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: StaffTaskDto) {
    this.requireAdmin(user);
    const previous = await this.db.staffTask.findFirst({ where: { id, agencyId: user.agencyId }, select: { assigneeId: true, deadline: true } });
    if (!previous) throw new NotFoundException('Task not found');
    const data = this.taskFields(body, previous.deadline);
    await this.validateAssignees(user.agencyId, [body.assigneeId]);
    const task = await this.update(user, id, { ...data, assigneeId: body.assigneeId });
    await this.notifications.toUser(task.assigneeId!, {
      type: previous.assigneeId === task.assigneeId ? 'TASK_UPDATED' : 'TASK_ASSIGNED',
      title: previous.assigneeId === task.assigneeId ? 'Task updated' : 'New task assigned',
      message: `${task.title} ${previous.assigneeId === task.assigneeId ? 'has been updated' : 'has been assigned to you'}.`, link: '/tasks',
    });
    return task;
  }

  @Delete(':id')
  async remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    this.requireAdmin(user);
    const result = await this.db.staffTask.deleteMany({ where: { id, agencyId: user.agencyId } });
    if (!result.count) throw new NotFoundException('Task not found');
    return { success: true };
  }

  @Patch(':id/status')
  async changeStatus(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: TaskStatusDto) {
    if (user.role !== Role.TEAM_MEMBER) throw new ForbiddenException('Only the assigned employee can change task status');
    const previous = await this.db.staffTask.findFirst({
      where: { id, agencyId: user.agencyId, assigneeId: user.id }, select: { status: true },
    });
    if (!previous) throw new NotFoundException('Task not found');
    if (previous.status === body.status) return this.detail(user, id);
    const task = await this.update(user, id, { status: body.status });
    await this.notifications.toAgencyAdmins(user.agencyId, {
      type: 'TASK_STATUS_UPDATED', title: 'Staff task status updated',
      message: `${user.name} changed ${task.title} to ${statusLabels[body.status]}.`,
      link: `/tasks?task=${encodeURIComponent(task.id)}`,
    });
    return task;
  }

  @Post(':id/comments')
  comment(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: TaskCommentDto) {
    return this.update(user, id, { comments: { create: { text: body.text, authorId: user.id } } });
  }

  @Post(':id/attachments')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: maxAttachmentBytes + 1, files: 1, fields: 2 } }))
  attach(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() body: TaskAttachmentDto,
    @UploadedFile() file?: { buffer: Buffer; size: number },
  ) {
    if (!file?.size) throw new BadRequestException('Choose a non-empty file');
    if (file.size > maxAttachmentBytes) throw new BadRequestException('Attachments must be 4 MB or smaller');
    if (body.kind === 'REFERENCE' && user.role !== Role.ADMIN) throw new ForbiddenException('Only admins can add task materials');
    if (body.kind === 'FINAL' && user.role !== Role.TEAM_MEMBER) throw new ForbiddenException('Only the assigned employee can add final files');
    return this.update(user, id, {
      attachments: { create: { fileName: body.fileName, kind: body.kind, size: file.size, bytes: new Uint8Array(file.buffer) } },
    });
  }

  @Get(':id/attachments/:attachmentId')
  @Header('Cache-Control', 'private, no-store')
  async download(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('attachmentId') attachmentId: string) {
    const attachment = await this.db.staffTaskAttachment.findFirst({
      where: { id: attachmentId, taskId: id, task: this.scope(user) },
      select: { bytes: true, fileName: true, size: true },
    });
    if (!attachment) throw new NotFoundException('Attachment not found');
    const fileName = encodeURIComponent(attachment.fileName).replace(/['()*]/g, char => `%${char.charCodeAt(0).toString(16)}`);
    return new StreamableFile(attachment.bytes, {
      disposition: `attachment; filename*=UTF-8''${fileName}`,
      length: attachment.size,
    });
  }

  private scope(user: AuthUser) {
    if (user.role === Role.ADMIN) return { agencyId: user.agencyId };
    if (user.role === Role.TEAM_MEMBER) return { agencyId: user.agencyId, assigneeId: user.id };
    throw new ForbiddenException('Staff access required');
  }

  private requireAdmin(user: AuthUser) {
    if (user.role !== Role.ADMIN) throw new ForbiddenException('Admin access required');
  }

  private taskFields(body: StaffTaskDto | CreateStaffTasksDto, existingDeadline: Date | null = null) {
    const { title, description, department, priority, type, referenceUrl, driveUrl } = body;
    const deadline = typeof body.deadline === 'string' ? new Date(body.deadline) : body.deadline;
    const effectiveDeadline = deadline === undefined ? existingDeadline : deadline;
    const allottedAt = new Date(body.allottedAt);
    if (deadline && !Number.isFinite(deadline.getTime())) throw new BadRequestException('Invalid deadline');
    if (!Number.isFinite(allottedAt.getTime())) throw new BadRequestException('Invalid allotted date');
    if (effectiveDeadline && allottedAt > effectiveDeadline) throw new BadRequestException('Allotted date must be on or before the deadline');

    return { title, description: description === null ? '' : description, department, priority, type, deadline, allottedAt, referenceUrl: referenceUrl || null, driveUrl: driveUrl || null };
  }

  private async validateAssignees(agencyId: string, assigneeIds: string[]) {
    const count = await this.db.user.count({
      where: { id: { in: assigneeIds }, agencyId, role: Role.TEAM_MEMBER, deletedAt: null },
    });
    if (count !== assigneeIds.length) throw new BadRequestException('Choose staff members from your media company');
  }

  private async update(user: AuthUser, id: string, data: Prisma.StaffTaskUncheckedUpdateInput) {
    try {
      return await this.db.staffTask.update({ where: { id, ...this.scope(user) }, data, ...taskDetail });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw new NotFoundException('Task not found');
      }
      throw error;
    }
  }
}
