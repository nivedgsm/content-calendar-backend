import { HttpException, Injectable } from '@nestjs/common';
import { AuthUser } from './auth';
import { PrismaService } from './prisma.service';

@Injectable()
export class ImageUploadRateLimitService {
  constructor(private readonly db: PrismaService) {}

  async check(user: AuthUser) {
    const bucket = Math.floor(Date.now() / (10 * 60 * 1000));
    for (const [key, limit] of [[`user:${user.id}:${bucket}`, 12], [`company:${user.agencyId}:${bucket}`, 60]] as const) {
      const quota = await this.db.imageUploadQuota.upsert({
        where: { key }, create: { key, count: 1 }, update: { count: { increment: 1 } }, select: { count: true },
      });
      if (quota.count > limit) throw new HttpException('Image upload limit reached. Try again in a few minutes.', 429);
    }
  }
}
