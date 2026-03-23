import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException
} from '@nestjs/common';
import { timingSafeEqual } from 'crypto';

import { ENDPOINTS_CONFIG } from '../endpoints.constants';
import { ResolvedEndpointsConfig } from '../endpoints.config';

@Injectable()
export class DashboardAuthGuard implements CanActivate {
  constructor(
    @Inject(ENDPOINTS_CONFIG)
    private readonly config: ResolvedEndpointsConfig,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    if (!this.config.auth.enabled || context.getType<'http'>() !== 'http') {
      return true;
    }

    const request = context.switchToHttp().getRequest<{
      headers?: Record<string, string | string[] | undefined>;
    }>();
    const header = request.headers?.authorization;
    const rawHeader = Array.isArray(header) ? header[0] : header;

    if (!rawHeader?.startsWith('Basic ')) {
      throw new UnauthorizedException('Authentication required');
    }

    try {
      const decoded = Buffer.from(rawHeader.slice(6), 'base64').toString('utf-8');
      const separatorIndex = decoded.indexOf(':');

      if (separatorIndex < 0) {
        throw new UnauthorizedException('Authentication required');
      }

      const username = decoded.slice(0, separatorIndex);
      const password = decoded.slice(separatorIndex + 1);

      if (
        safeCompare(username, this.config.auth.username) &&
        safeCompare(password, this.config.auth.password)
      ) {
        return true;
      }
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        throw error;
      }
    }

    throw new UnauthorizedException('Authentication required');
  }
}

function safeCompare(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);

  if (leftBuffer.length !== rightBuffer.length) {
    return false;
  }

  return timingSafeEqual(leftBuffer, rightBuffer);
}
