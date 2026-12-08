import { CanActivate, ExecutionContext, Injectable, Optional, UnauthorizedException, createParamDecorator } from '@nestjs/common';
import * as jwt from 'jsonwebtoken';
import { PrismaService } from './prisma.service';
export type AuthUser={id:string;email:string;role:string;agencyId:string;clientId?:string|null;name:string};
@Injectable()
export class JwtGuard implements CanActivate {
  constructor(@Optional() private readonly db?: PrismaService) {}

  canActivate(ctx: ExecutionContext): boolean | Promise<boolean> {
    const request = ctx.switchToHttp().getRequest();
    const authorization = request.headers.authorization || '';
    if (!authorization.startsWith('Bearer ')) throw new UnauthorizedException('Sign in required');

    try {
      request.user = jwt.verify(authorization.slice(7), process.env.JWT_ACCESS_SECRET!, {
        algorithms: ['HS256'],
      }) as AuthUser;
      if (request.user.role === 'TEAM_MEMBER' && this.db) {
        return this.db.user.findFirst({ where: { id: request.user.id, agencyId: request.user.agencyId, role: 'TEAM_MEMBER', deletedAt: null }, select: { id: true } })
          .then(account => { if (!account) throw new UnauthorizedException('Account no longer active'); return true; });
      }
      return true;
    } catch {
      throw new UnauthorizedException('Session expired');
    }
  }
}

export const CurrentUser=createParamDecorator((_:unknown,ctx:ExecutionContext)=>ctx.switchToHttp().getRequest().user as AuthUser);
