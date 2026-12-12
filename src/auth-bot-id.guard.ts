import { CanActivate, ExecutionContext, ForbiddenException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { checkBotId } from 'botid/server';
import type { IncomingMessage } from 'node:http';

@Injectable()
export class AuthBotIdGuard implements CanActivate {
  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (process.env.BOTID_ENABLED !== '1') return true;

    const { headers } = context.switchToHttp().getRequest<IncomingMessage>();
    if (!headers['x-is-human']) {
      throw new ForbiddenException('Browser verification failed. Reload the page and try again.');
    }
    const extraAllowedHosts = (process.env.BOTID_ALLOWED_HOSTS ?? '')
      .split(',')
      .map(host => host.trim())
      .filter(Boolean);
    const result = await checkBotId({
      developmentOptions: { isDevelopment: false },
      advancedOptions: { checkLevel: 'basic', extraAllowedHosts, headers },
    }).catch(() => {
      throw new ServiceUnavailableException('Browser verification is temporarily unavailable. Try again shortly.');
    });
    if (result.isBot) {
      throw new ForbiddenException('Browser verification failed. Reload the page and try again.');
    }
    return true;
  }
}
