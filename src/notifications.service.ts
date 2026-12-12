import { Injectable } from '@nestjs/common';
import { PrismaService } from './prisma.service';
import { createHash } from 'crypto';
import { AuthUser } from './auth';

export type NotificationPayload = {
  type: string;
  title: string;
  message: string;
  link?: string;
};

@Injectable()
export class NotificationsService {
  constructor(private db: PrismaService) {}

  async createUpcomingReminders(user: AuthUser) {
    const now = new Date();
    const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const reminders: { key: string; payload: NotificationPayload }[] = [];
    if (user.role === 'TEAM_MEMBER') {
      const tasks = await this.db.staffTask.findMany({
        where: { agencyId: user.agencyId, assigneeId: user.id, status: { not: 'COMPLETED' }, deadline: { gt: now, lte: tomorrow } },
        select: { id: true, title: true, deadline: true }, take: 100,
      });
      for (const task of tasks) {
        if (!task.deadline) continue;
        reminders.push({
          key: `task:${task.id}:${task.deadline.toISOString()}`,
          payload: { type: 'TASK_DEADLINE_REMINDER', title: 'Task deadline approaching',
            message: `${task.title} is due ${task.deadline.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })}.`, link: '/tasks' },
        });
      }
    }
    if (user.role === 'CLIENT' && user.clientId) {
      // Shoot and content dates represent calendar days. Remind on the day before or on the day itself.
      const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
      const dayAfterTomorrow = new Date(today.getTime() + 2 * 24 * 60 * 60 * 1000);
      const [shoots, contents] = await Promise.all([
        this.db.shoot.findMany({ where: { clientId: user.clientId, date: { gte: today, lt: dayAfterTomorrow } }, select: { id: true, title: true, date: true, startTime: true }, take: 100 }),
        this.db.content.findMany({ where: { clientId: user.clientId, date: { gte: today, lt: dayAfterTomorrow }, status: { not: 'PUBLISHED' } }, select: { id: true, title: true, date: true }, take: 100 }),
      ]);
      for (const shoot of shoots) reminders.push({
        key: `shoot:${shoot.id}:${shoot.date.toISOString()}:${shoot.startTime || ''}`,
        payload: { type: 'SHOOT_REMINDER', title: 'Upcoming shoot',
          message: `${shoot.title} is scheduled for ${shoot.date.toLocaleDateString('en-IN', { timeZone: 'UTC', dateStyle: 'medium' })}${shoot.startTime ? ` at ${shoot.startTime}` : ''}.`, link: '/shoots' },
      });
      for (const content of contents) reminders.push({
        key: `content:${content.id}:${content.date.toISOString()}`,
        payload: { type: 'CONTENT_REMINDER', title: 'Upcoming content calendar event',
          message: `${content.title} is scheduled for ${content.date.toLocaleDateString('en-IN', { timeZone: 'UTC', dateStyle: 'medium' })}.`, link: '/calendar' },
      });
    }
    if (reminders.length) await this.db.notification.createMany({
      data: reminders.map(({ key, payload }) => ({ ...payload, userId: user.id,
        id: createHash('sha256').update(`${user.id}:${key}`).digest('hex') })),
      skipDuplicates: true,
    });
  }

  async toUser(userId: string, payload: NotificationPayload) {
    await this.createForUsers([userId], payload);
  }

  async toClient(clientId: string, payload: NotificationPayload, excludeUserId?: string) {
    try {
      const users = await this.db.user.findMany({
        where: { clientId, role: 'CLIENT', ...(excludeUserId ? { id: { not: excludeUserId } } : {}) },
        select: { id: true },
      });
      await this.createForUsers(users.map(user => user.id), payload);
    } catch (error) {
      console.error('[notifications] Could not find client recipients', error);
    }
  }

  async toAgency(agencyId: string, payload: NotificationPayload, excludeUserId?: string) {
    try {
      const users = await this.db.user.findMany({
        where: {
          agencyId,
          role: { in: ['ADMIN', 'TEAM_MEMBER'] }, deletedAt: null,
          ...(excludeUserId ? { id: { not: excludeUserId } } : {}),
        },
        select: { id: true },
      });
      await this.createForUsers(users.map(user => user.id), payload);
    } catch (error) {
      console.error('[notifications] Could not find agency recipients', error);
    }
  }

  async toAgencyAdmins(agencyId: string, payload: NotificationPayload) {
    try {
      const users = await this.db.user.findMany({
        where: { agencyId, role: 'ADMIN' },
        select: { id: true },
      });
      await this.createForUsers(users.map(user => user.id), payload);
    } catch (error) {
      console.error('[notifications] Could not find media company admins', error);
    }
  }

  private async createForUsers(userIds: string[], payload: NotificationPayload) {
    if (!userIds.length) return;
    try {
      await this.db.notification.createMany({
        data: userIds.map(userId => ({ ...payload, userId })),
      });
    } catch (error) {
      // A notification failure should not roll back a content or scheduling action.
      console.error('[notifications] Could not persist notifications', error);
    }
  }
}
