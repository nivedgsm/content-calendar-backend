import { BadRequestException, ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import type { User } from '@prisma/client';
import { createHash, randomBytes } from 'crypto';
import * as jwt from 'jsonwebtoken';
import { PrismaService } from './prisma.service';
import { hashPassword, verifyPassword } from './password';

const REFRESH_TOKEN_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;

type SessionUser = Pick<User, 'id' | 'name' | 'email' | 'role' | 'agencyId' | 'clientId' | 'department'>;

function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

@Injectable()
export class AuthService {
  constructor(private readonly db: PrismaService) {}

  private accessToken(user: SessionUser): string {
    return jwt.sign(
      {
        id: user.id,
        email: user.email,
        role: user.role === Role.SUPER_ADMIN ? Role.ADMIN : user.role,
        superAdmin: user.role === Role.SUPER_ADMIN,
        agencyId: user.agencyId,
        clientId: user.clientId,
        name: user.name,
      },
      process.env.JWT_ACCESS_SECRET!,
      { algorithm: 'HS256', expiresIn: '15m' },
    );
  }

  private publicUser(user: SessionUser) {
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role === Role.SUPER_ADMIN ? Role.ADMIN : user.role,
      superAdmin: user.role === Role.SUPER_ADMIN,
      agencyId: user.agencyId,
      clientId: user.clientId,
      ...(user.role === Role.TEAM_MEMBER ? { department: user.department } : {}),
    };
  }

  private async createSession(user: SessionUser) {
    const refreshToken = randomBytes(32).toString('base64url');
    await this.db.refreshToken.create({
      data: {
        tokenHash: hashRefreshToken(refreshToken),
        userId: user.id,
        selectedAgencyId: user.role === Role.SUPER_ADMIN ? user.agencyId : null,
        expiresAt: new Date(Date.now() + REFRESH_TOKEN_LIFETIME_MS),
      },
    });

    return {
      accessToken: this.accessToken(user),
      refreshToken,
      user: this.publicUser(user),
    };
  }

  async login(email: string, password: string) {
    const normalizedEmail = email.trim().toLowerCase();
    const user = await this.db.user.findUnique({ where: { email: normalizedEmail } });
    if (!user || user.deletedAt || !(await verifyPassword(password, user.passwordHash))) {
      throw new UnauthorizedException('Invalid email or password');
    }

    return this.createSession(user);
  }

  async register(name: string, email: string, password: string, agencyName: string) {
    const normalizedEmail = email.trim().toLowerCase();
    const existing = await this.db.user.findUnique({ where: { email: normalizedEmail } });
    if (existing) throw new ConflictException('An account with this email already exists');

    const passwordHash = await hashPassword(password);
    let user: User;
    try {
      user = await this.db.$transaction(async (transaction) => {
        const agency = await transaction.agency.create({ data: { name: agencyName.trim() } });
        return transaction.user.create({
          data: {
            name: name.trim(),
            email: normalizedEmail,
            passwordHash,
            role: Role.ADMIN,
            agencyId: agency.id,
          },
        });
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('An account with this email already exists');
      }
      throw error;
    }

    return this.createSession(user);
  }

  async createClientAccount(input: {
    name: string;
    email: string;
    password: string;
    agencyId: string;
    clientId: string;
  }) {
    const { id, email, role } = await this.createAgencyAccount(input, Role.CLIENT);
    return { id, email, role };
  }

  async createStaffAccount(input: { name: string; email: string; password: string; agencyId: string; designation?: string; department?: import('@prisma/client').TaskDepartment; phone?: string; joinedDate?: string }) {
    if (Buffer.byteLength(input.password, 'utf8') > 72) {
      throw new BadRequestException('Staff passwords must be at most 72 bytes');
    }
    return this.createAgencyAccount(input, Role.TEAM_MEMBER);
  }

  async resetAccountPassword(agencyId: string, accountId: string, role: typeof Role.CLIENT | typeof Role.TEAM_MEMBER, password: string) {
    if (Buffer.byteLength(password, 'utf8') > 72) throw new BadRequestException('Password must be at most 72 bytes');
    const passwordHash = await hashPassword(password);
    const updated = await this.db.$transaction(async transaction => {
      const result = await transaction.user.updateMany({ where: { id: accountId, agencyId, role, deletedAt: null }, data: { passwordHash } });
      if (!result.count) throw new BadRequestException('Account not found');
      await transaction.refreshToken.deleteMany({ where: { userId: accountId } });
      return result;
    });
    return { success: updated.count === 1 };
  }

  private async createAgencyAccount(input: {
    name: string;
    email: string;
    password: string;
    agencyId: string;
    clientId?: string;
    designation?: string;
    department?: import('@prisma/client').TaskDepartment;
    phone?: string;
    joinedDate?: string;
  }, role: typeof Role.CLIENT | typeof Role.TEAM_MEMBER) {
    const email = input.email.trim().toLowerCase();
    const existing = await this.db.user.findUnique({ where: { email } });
    if (existing) throw new ConflictException('A user with this email already exists');

    try {
      const user = await this.db.user.create({
        data: {
          name: input.name.trim(),
          email,
          passwordHash: await hashPassword(input.password),
          role,
          agencyId: input.agencyId,
          clientId: input.clientId,
          ...(role === Role.TEAM_MEMBER ? {
            designation: input.designation || null,
            department: input.department || null,
            phone: input.phone || null,
            joinedDate: input.joinedDate ? new Date(input.joinedDate + 'T00:00:00.000Z') : null,
          } : {}),
        },
        select: { id: true, name: true, email: true, role: true, designation: true, department: true, phone: true, joinedDate: true },
      });
      return user;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('A user with this email already exists');
      }
      throw error;
    }
  }

  async refresh(rawToken: string) {
    if (!rawToken) throw new BadRequestException('Refresh token required');

    const tokenHash = hashRefreshToken(rawToken);
    const now = new Date();
    const nextRefreshToken = randomBytes(32).toString('base64url');
    const session = await this.db.$transaction(async (transaction) => {
      const record = await transaction.refreshToken.findUnique({
        where: { tokenHash },
        include: { user: true },
      });

      if (!record || record.expiresAt <= now || record.user.deletedAt) throw new UnauthorizedException('Invalid refresh token');

      // Claim the current token exactly once. Concurrent reuse sees count 0 and fails.
      const claimed = await transaction.refreshToken.deleteMany({
        where: { id: record.id, tokenHash, expiresAt: { gt: now } },
      });
      if (claimed.count !== 1) throw new UnauthorizedException('Invalid refresh token');

      await transaction.refreshToken.create({
        data: {
          tokenHash: hashRefreshToken(nextRefreshToken),
          userId: record.userId,
          selectedAgencyId: record.user.role === Role.SUPER_ADMIN ? record.selectedAgencyId : null,
          expiresAt: new Date(Date.now() + REFRESH_TOKEN_LIFETIME_MS),
        },
      });

      return { user: record.user, selectedAgencyId: record.selectedAgencyId };
    });

    const user = session.user.role === Role.SUPER_ADMIN && session.selectedAgencyId
      ? { ...session.user, agencyId: session.selectedAgencyId }
      : session.user;

    return {
      accessToken: this.accessToken(user),
      refreshToken: nextRefreshToken,
      user: this.publicUser(user),
    };
  }

  async logout(rawToken?: string) {
    if (rawToken) {
      await this.db.refreshToken.deleteMany({ where: { tokenHash: hashRefreshToken(rawToken) } });
    }
    return { success: true };
  }

  async companies(userId: string) {
    const user = await this.db.user.findUnique({ where: { id: userId }, select: { role: true } });
    if (user?.role !== Role.SUPER_ADMIN) throw new UnauthorizedException('Super Admin access required');
    return this.db.agency.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } });
  }

  async switchCompany(userId: string, rawToken: string, agencyId: string) {
    const user = await this.db.user.findUnique({ where: { id: userId } });
    if (user?.role !== Role.SUPER_ADMIN) throw new UnauthorizedException('Super Admin access required');
    const company = await this.db.agency.findUnique({ where: { id: agencyId }, select: { id: true } });
    if (!company) throw new BadRequestException('Media company not found');
    const tokenHash = hashRefreshToken(rawToken);
    const claimed = await this.db.refreshToken.updateMany({
      where: { tokenHash, userId, expiresAt: { gt: new Date() } },
      data: { selectedAgencyId: agencyId },
    });
    if (claimed.count !== 1) throw new UnauthorizedException('Invalid refresh token');
    const selected = { ...user, agencyId };
    return { accessToken: this.accessToken(selected), user: this.publicUser(selected) };
  }
}
