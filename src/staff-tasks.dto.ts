import { TaskAttachmentKind, TaskDepartment, TaskPriority, TaskStatus, TaskType } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsDateString, IsEnum, IsOptional, IsString, IsUrl, Matches, MaxLength, MinLength } from 'class-validator';

const trim = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;

export class TaskStatusDto {
  @IsEnum(TaskStatus)
  status!: TaskStatus;
}

export class StaffTaskDto {
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  title!: string;

  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string | null;

  @IsString()
  @MinLength(1)
  @MaxLength(100)
  assigneeId!: string;

  @IsEnum(TaskDepartment)
  department!: TaskDepartment;

  @IsOptional()
  @IsEnum(TaskPriority)
  priority?: TaskPriority | null;

  @IsEnum(TaskType)
  type!: TaskType;

  @IsOptional()
  @IsDateString({ strict: true, strictSeparator: true })
  @Matches(/T\d{2}:\d{2}.*(?:Z|[+-]\d{2}:\d{2})$/, { message: 'Deadline needs a date, time and time zone' })
  deadline?: string | null;

  @IsDateString()
  allottedAt!: string;

  @IsOptional()
  @IsUrl({ protocols: ['https'], require_protocol: true })
  @MaxLength(2000)
  referenceUrl?: string;

  @IsOptional()
  @IsUrl({ protocols: ['https'], require_protocol: true })
  @MaxLength(2000)
  driveUrl?: string;
}

export class TaskCommentDto {
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(3000)
  text!: string;
}

export class TaskAttachmentDto {
  @IsEnum(TaskAttachmentKind)
  kind!: TaskAttachmentKind;

  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  @Matches(/^[^\u0000-\u001f\u007f/\\]+$/, { message: 'File name contains an invalid character' })
  fileName!: string;
}
