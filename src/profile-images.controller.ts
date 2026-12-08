import { BadRequestException, Controller, Delete, ForbiddenException, NotFoundException, Param, Post, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Role } from '@prisma/client';
import { AuthUser, CurrentUser, JwtGuard } from './auth';
import { ImageUploadRateLimitService } from './image-upload-rate-limit.service';
import { MarketingImageService } from './marketing-image.service';
import { PrismaService } from './prisma.service';

const maxBytes = 2 * 1024 * 1024;
const mimeTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
const imageUpload = FileInterceptor('image', { limits: { fileSize: maxBytes, files: 1 },
  fileFilter: (_request, file, callback) => callback(mimeTypes.has(file.mimetype)
    ? null : new BadRequestException('Upload a JPEG, PNG, or WebP image.'), mimeTypes.has(file.mimetype)) });

@UseGuards(JwtGuard)
@Controller('profile-images')
export class ProfileImagesController {
  constructor(private readonly db: PrismaService, private readonly images: MarketingImageService,
    private readonly uploadLimit: ImageUploadRateLimitService) {}

  @Post('clients/:id')
  @UseInterceptors(imageUpload)
  async clientLogo(@CurrentUser() user: AuthUser, @Param('id') id: string, @UploadedFile() file?: { buffer: Buffer; mimetype: string; size: number }) {
    this.requireAdmin(user);
    const client = await this.db.client.findFirst({ where: { id, agencyId: user.agencyId }, select: { logoPublicId: true } });
    if (!client) throw new NotFoundException('Client not found');
    this.validateFile(file);
    await this.uploadLimit.check(user);
    const uploaded = await this.images.upload(file!.buffer, file!.mimetype, user.agencyId, 'client-logos');
    try {
      const updated = await this.db.client.update({ where: { id }, data: { logoUrl: uploaded.imageUrl, logoPublicId: uploaded.imagePublicId } });
      await this.deleteOld(client.logoPublicId);
      return updated;
    } catch (error) {
      await this.deleteOld(uploaded.imagePublicId);
      throw error;
    }
  }

  @Delete('clients/:id')
  async removeClientLogo(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    this.requireAdmin(user);
    const client = await this.db.client.findFirst({ where: { id, agencyId: user.agencyId }, select: { logoPublicId: true } });
    if (!client) throw new NotFoundException('Client not found');
    await this.uploadLimit.check(user);
    const updated = await this.db.client.update({ where: { id }, data: { logoUrl: null, logoPublicId: null } });
    await this.deleteOld(client.logoPublicId);
    return updated;
  }

  @Post('staff/:id')
  @UseInterceptors(imageUpload)
  async staffPhoto(@CurrentUser() user: AuthUser, @Param('id') id: string, @UploadedFile() file?: { buffer: Buffer; mimetype: string; size: number }) {
    this.requireAdmin(user);
    return this.saveStaffPhoto(user, id, file);
  }

  @Post('me')
  @UseInterceptors(imageUpload)
  async myPhoto(@CurrentUser() user: AuthUser, @UploadedFile() file?: { buffer: Buffer; mimetype: string; size: number }) {
    if (user.role !== Role.TEAM_MEMBER) throw new ForbiddenException('Staff access required');
    return this.saveStaffPhoto(user, user.id, file);
  }

  @Delete('staff/:id')
  async removeStaffPhoto(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    this.requireAdmin(user);
    return this.clearStaffPhoto(user, id);
  }

  @Delete('me')
  async removeMyPhoto(@CurrentUser() user: AuthUser) {
    if (user.role !== Role.TEAM_MEMBER) throw new ForbiddenException('Staff access required');
    return this.clearStaffPhoto(user, user.id);
  }

  private async saveStaffPhoto(user: AuthUser, id: string, file?: { buffer: Buffer; mimetype: string; size: number }) {
    const staff = await this.db.user.findFirst({ where: { id, agencyId: user.agencyId, role: Role.TEAM_MEMBER, deletedAt: null }, select: { avatarPublicId: true } });
    if (!staff) throw new NotFoundException('Employee not found');
    this.validateFile(file);
    await this.uploadLimit.check(user);
    const uploaded = await this.images.upload(file!.buffer, file!.mimetype, user.agencyId, 'staff-photos');
    try {
      const updated = await this.db.user.update({ where: { id }, data: { avatarUrl: uploaded.imageUrl, avatarPublicId: uploaded.imagePublicId },
        select: { id: true, avatarUrl: true } });
      await this.deleteOld(staff.avatarPublicId);
      return updated;
    } catch (error) {
      await this.deleteOld(uploaded.imagePublicId);
      throw error;
    }
  }

  private async clearStaffPhoto(user: AuthUser, id: string) {
    const staff = await this.db.user.findFirst({ where: { id, agencyId: user.agencyId, role: Role.TEAM_MEMBER, deletedAt: null }, select: { avatarPublicId: true } });
    if (!staff) throw new NotFoundException('Employee not found');
    await this.uploadLimit.check(user);
    const updated = await this.db.user.update({ where: { id }, data: { avatarUrl: null, avatarPublicId: null }, select: { id: true, avatarUrl: true } });
    await this.deleteOld(staff.avatarPublicId);
    return updated;
  }

  private validateFile(file?: { buffer: Buffer; mimetype: string; size: number }) {
    if (!file?.buffer || !file.size) throw new BadRequestException('Choose an image.');
    if (file.size > maxBytes) throw new BadRequestException('Image must be 2 MB or smaller.');
    if (!mimeTypes.has(file.mimetype)) throw new BadRequestException('Upload a JPEG, PNG, or WebP image.');
  }

  private requireAdmin(user: AuthUser) {
    if (user.role !== Role.ADMIN) throw new ForbiddenException('Admin access required');
  }

  private async deleteOld(publicId: string | null) {
    if (publicId) await this.images.delete(publicId).catch(error => console.error('[profile-images] Could not remove old image', error));
  }
}
