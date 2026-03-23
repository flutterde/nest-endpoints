import {
  Controller,
  Delete,
  Get,
  Inject,
  Injectable,
  NotFoundException,
  Param,
  Type,
  UseGuards
} from '@nestjs/common';

import { ENDPOINTS_CONFIG } from '../endpoints.constants';
import { ResolvedEndpointsConfig } from '../endpoints.config';
import { MetricsService } from '../metrics/metrics.service';
import { EndpointsStore } from '../store/endpoints.store';
import { DashboardAuthGuard } from './dashboard-auth.guard';

@Injectable()
export class EndpointsApiService {
  constructor(
    private readonly store: EndpointsStore,
    private readonly metricsService: MetricsService,
    @Inject(ENDPOINTS_CONFIG)
    private readonly config: ResolvedEndpointsConfig,
  ) {}

  getRoutes() {
    return this.store.getRoutes();
  }

  getRouteDetail(routeId: string) {
    const route = this.store.getRoute(routeId);

    if (!route) {
      return undefined;
    }

    return {
      route,
      stats: this.metricsService.getStatsForRoute(routeId),
      history: this.store.getRequestHistory(routeId)
    };
  }

  getStats(routeId?: string) {
    return routeId
      ? this.metricsService.getStatsForRoute(routeId)
      : this.metricsService.getStats();
  }

  getMeta() {
    return {
      config: sanitizeConfig(this.config),
      uptimeSeconds: Math.round(process.uptime()),
      nodeVersion: process.version,
      nestVersion: readPackageVersion('@nestjs/core/package.json'),
      memoryUsageBytes: this.metricsService.estimateMemoryUsageBytes(),
      overview: this.metricsService.getOverview()
    };
  }

  clearStats() {
    this.store.clear();
    return { cleared: true };
  }
}

export function createApiController(basePath: string): Type<unknown> {
  @Controller(`${basePath}/api`)
  @UseGuards(DashboardAuthGuard)
  class GeneratedApiController {
    constructor(private readonly apiService: EndpointsApiService) {}

    @Get('routes')
    getRoutes() {
      return this.apiService.getRoutes();
    }

    @Get('routes/:id')
    getRouteDetail(@Param('id') routeId: string) {
      const detail = this.apiService.getRouteDetail(routeId);

      if (!detail) {
        throw new NotFoundException('Route not found');
      }

      return detail;
    }

    @Get('stats')
    getStats() {
      return this.apiService.getStats();
    }

    @Get('stats/:routeId')
    getStatsForRoute(@Param('routeId') routeId: string) {
      const stats = this.apiService.getStats(routeId);

      if (!stats) {
        throw new NotFoundException('Route not found');
      }

      return stats;
    }

    @Get('meta')
    getMeta() {
      return this.apiService.getMeta();
    }

    @Delete('stats')
    clearStats() {
      return this.apiService.clearStats();
    }
  }

  return GeneratedApiController;
}

function sanitizeConfig(config: ResolvedEndpointsConfig) {
  return {
    ...config,
    auth: {
      ...config.auth,
      password: config.auth.password ? '********' : ''
    }
  };
}

function readPackageVersion(packagePath: string): string | undefined {
  try {
    const packageJson = require(packagePath) as { version?: string };
    return packageJson.version;
  } catch {
    return undefined;
  }
}
