import {
  CallHandler,
  ExecutionContext,
  Inject,
  Injectable,
  NestInterceptor
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { finalize } from 'rxjs/operators';

import { ENDPOINTS_CONFIG } from '../endpoints.constants';
import { ResolvedEndpointsConfig } from '../endpoints.config';
import { EndpointsStore } from '../store/endpoints.store';
import { RequestStat } from '../store/store.types';
import { normalizePath } from '../utils/path-normalizer.util';

@Injectable()
export class MetricsInterceptor implements NestInterceptor {
  constructor(
    private readonly store: EndpointsStore,
    @Inject(ENDPOINTS_CONFIG)
    private readonly config: ResolvedEndpointsConfig,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (!this.config.trackRequests || context.getType<'http'>() !== 'http') {
      return next.handle();
    }

    const request = context.switchToHttp().getRequest();
    const response = context.switchToHttp().getResponse();
    const requestPath = normalizePath(
      request.path ?? request.originalUrl ?? request.url ?? '/',
    );
    const dashboardBasePath = normalizePath(this.config.path);

    if (requestPath === dashboardBasePath || requestPath.startsWith(`${dashboardBasePath}/`)) {
      return next.handle();
    }

    const start = Date.now();

    return next.handle().pipe(
      finalize(() => {
        const routePath = normalizePath(
          request.route?.path ??
            request.routeOptions?.url ??
            request.routerPath ??
            request.path ??
            request.originalUrl ??
            request.url ??
            '/',
        );
        const routeId = this.store.findRouteId(request.method ?? 'GET', routePath);

        if (!routeId) {
          return;
        }

        const stat: RequestStat = {
          timestamp: start,
          durationMs: Date.now() - start,
          statusCode: response?.statusCode ?? 200,
          method: request.method ?? 'GET',
          userAgent: request.headers?.['user-agent'],
          ip: request.ip
        };

        this.store.recordRequest(routeId, stat);
      }),
    );
  }
}
