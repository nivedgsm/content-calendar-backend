import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { ClientsController } from './clients.controller';
import { ContentController } from './content.controller';
import { ShootsController } from './shoots.controller';
import { DashboardController } from './dashboard.controller';
import { PublicController } from './public.controller';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { validateEnvironment } from './env.validation';
import { MarketingPerformanceController } from './marketing-performance.controller';
import { MarketingImageService } from './marketing-image.service';
import { HolidaysModule } from './holidays.module';
import { PrismaModule } from './prisma.module';
import { StaffTasksController } from './staff-tasks.controller';
import { MediaCompanyController } from './media-company.controller';
import { WorkLogsController } from './work-logs.controller';
import { StaffProfileController } from './staff-profile.controller';
import { ProfileImagesController } from './profile-images.controller';
import { ImageUploadRateLimitService } from './image-upload-rate-limit.service';
import { LeadsController, LeadIntakeController } from './leads.controller';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true, validate: validateEnvironment }), PrismaModule, HolidaysModule],
  controllers: [AuthController, ClientsController, ContentController, ShootsController, DashboardController, PublicController, NotificationsController, MarketingPerformanceController, StaffTasksController, MediaCompanyController, WorkLogsController, StaffProfileController, ProfileImagesController, LeadsController, LeadIntakeController],
  providers: [AuthService, NotificationsService, MarketingImageService, ImageUploadRateLimitService],
})
export class AppModule {}

