import {
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  Optional
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { timingSafeEqual } from 'crypto';

import { ENDPOINTS_CONFIG } from '../endpoints.constants';
import { ResolvedEndpointsConfig } from '../endpoints.config';
import { normalizePath } from '../utils/path-normalizer.util';
import { EndpointsApiService } from './api.controller';
import { DashboardPageService } from './dashboard.controller';

type RequestLike = {
  headers?: Record<string, string | string[] | undefined>;
  params?: Record<string, string | undefined>;
};

type ResponseLike = unknown;

@Injectable()
export class DashboardRegistrarService {
  private readonly logger = new Logger(DashboardRegistrarService.name);

  private registered = false;

  constructor(
    @Optional() private readonly httpAdapterHost: HttpAdapterHost | undefined,
    private readonly apiController: EndpointsApiService,
    private readonly dashboardController: DashboardPageService,
    @Inject(ENDPOINTS_CONFIG)
    private readonly config: ResolvedEndpointsConfig,
  ) {}

  registerRoutes(): void {
    if (!this.httpAdapterHost?.httpAdapter) {
      this.logger.warn(
        'HTTP adapter unavailable, dashboard routes will not be registered.',
      );
      return;
    }

    if (this.registered) {
      return;
    }

    const httpAdapter = this.httpAdapterHost.httpAdapter;
    const httpInstance = httpAdapter.getInstance() as {
      get: (path: string, handler: (request: RequestLike, response: ResponseLike) => unknown) => void;
      delete: (path: string, handler: (request: RequestLike, response: ResponseLike) => unknown) => void;
    };
    const apiController = this.apiController;
    const dashboardController = this.dashboardController;
    const config = this.config;
    const basePath = normalizePath(config.path);

    if (config.ui.enabled) {
      httpInstance.get(basePath, this.wrap(async () => dashboardController.renderHtml(basePath), 'text/html; charset=utf-8'));
      httpInstance.get(
        `${basePath}/static/dashboard.bundle.js`,
        this.wrap(
          async () => dashboardController.getScript(),
          'application/javascript; charset=utf-8',
        ),
      );
      httpInstance.get(
        `${basePath}/static/dashboard.bundle.css`,
        this.wrap(
          async () => dashboardController.getStyles(),
          'text/css; charset=utf-8',
        ),
      );
    }

    httpInstance.get(`${basePath}/api/routes`, this.wrap(async () => apiController.getRoutes()));
    httpInstance.get(
      `${basePath}/api/routes/:id`,
      this.wrap(async (request) => {
        const detail = apiController.getRouteDetail(request.params?.id ?? '');

        if (!detail) {
          return { statusCode: HttpStatus.NOT_FOUND, body: { message: 'Route not found' } };
        }

        return detail;
      }),
    );
    httpInstance.get(`${basePath}/api/stats`, this.wrap(async () => apiController.getStats()));
    httpInstance.get(
      `${basePath}/api/stats/:routeId`,
      this.wrap(async (request) => {
        const stats = apiController.getStats(request.params?.routeId ?? '');

        if (!stats) {
          return { statusCode: HttpStatus.NOT_FOUND, body: { message: 'Route not found' } };
        }

        return stats;
      }),
    );
    httpInstance.get(`${basePath}/api/meta`, this.wrap(async () => apiController.getMeta()));
    httpInstance.delete(
      `${basePath}/api/stats`,
      this.wrap(async () => apiController.clearStats()),
    );

    this.registered = true;
  }

  private wrap(
    responder: (request: RequestLike) => Promise<unknown>,
    contentType = 'application/json; charset=utf-8',
  ) {
    return async (request: RequestLike, response: ResponseLike) => {
      if (!this.isAuthorized(request)) {
        this.reply(
          response,
          {
            message: 'Authentication required'
          },
          HttpStatus.UNAUTHORIZED,
          'application/json; charset=utf-8',
          { 'WWW-Authenticate': 'Basic realm="nest-endpoints"' },
        );
        return;
      }

      try {
        const result = await responder(request);

        if (isHttpEnvelope(result)) {
          this.reply(response, result.body, result.statusCode, contentType);
          return;
        }

        this.reply(response, result, HttpStatus.OK, contentType);
      } catch (error) {
        this.logger.error(`Dashboard route failed: ${String(error)}`);
        this.reply(
          response,
          { message: 'Internal server error' },
          HttpStatus.INTERNAL_SERVER_ERROR,
          'application/json; charset=utf-8',
        );
      }
    };
  }

  private isAuthorized(request: RequestLike): boolean {
    if (!this.config.auth.enabled) {
      return true;
    }

    const header = request.headers?.authorization;
    const rawHeader = Array.isArray(header) ? header[0] : header;

    if (!rawHeader?.startsWith('Basic ')) {
      return false;
    }

    try {
      const decoded = Buffer.from(rawHeader.slice(6), 'base64').toString('utf-8');
      const separatorIndex = decoded.indexOf(':');

      if (separatorIndex < 0) {
        return false;
      }

      const username = decoded.slice(0, separatorIndex);
      const password = decoded.slice(separatorIndex + 1);

      return (
        safeCompare(username, this.config.auth.username) &&
        safeCompare(password, this.config.auth.password)
      );
    } catch {
      return false;
    }
  }

  private reply(
    response: ResponseLike,
    body: unknown,
    statusCode: number,
    contentType: string,
    headers: Record<string, string> = {},
  ): void {
    const httpAdapter = this.httpAdapterHost?.httpAdapter;
    if (!httpAdapter) {
      return;
    }

    for (const [headerName, headerValue] of Object.entries(headers)) {
      httpAdapter.setHeader(response, headerName, headerValue);
    }

    httpAdapter.setHeader(response, 'Content-Type', contentType);
    httpAdapter.reply(response, body, statusCode);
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

function isHttpEnvelope(
  value: unknown,
): value is { statusCode: number; body: unknown } {
  return Boolean(
    value &&
      typeof value === 'object' &&
      'statusCode' in value &&
      'body' in value,
  );
}
