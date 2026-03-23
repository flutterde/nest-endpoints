import { Injectable } from '@nestjs/common';

import { RouteRecord } from '../scanner/route-scanner.types';
import { EndpointsStore } from '../store/endpoints.store';
import { AggregatedStat, RequestStat } from '../store/store.types';

export interface TimelineBucket {
  timestamp: number;
  count: number;
}

@Injectable()
export class MetricsService {
  constructor(private readonly store: EndpointsStore) {}

  getStats(routeId?: string): AggregatedStat[] {
    const routes = routeId
      ? [this.store.getRoute(routeId)].filter(Boolean)
      : this.store.getRoutes();

    return (routes as RouteRecord[]).map((route) =>
      this.aggregateRouteStats(route.id, this.store.getRequestHistory(route.id)),
    );
  }

  getStatsForRoute(routeId: string): AggregatedStat | undefined {
    const route = this.store.getRoute(routeId);
    if (!route) {
      return undefined;
    }

    return this.aggregateRouteStats(route.id, this.store.getRequestHistory(route.id));
  }

  getOverview(): Record<string, unknown> {
    const routes = this.store.getRoutes();
    const stats = this.getStats();
    const externalRoutes = routes.filter((route) => route.isFromExternalPackage);
    const allRequestStats = Object.values(this.store.getAllRequestHistory()).flat();

    const statusBreakdown = allRequestStats.reduce(
      (accumulator, stat) => {
        if (stat.statusCode >= 500) {
          accumulator.serverErrors += 1;
        } else if (stat.statusCode >= 400) {
          accumulator.clientErrors += 1;
        }

        return accumulator;
      },
      { clientErrors: 0, serverErrors: 0 },
    );

    return {
      totalRoutes: routes.length,
      uniqueControllers: new Set(routes.map((route) => route.controllerClass)).size,
      uniqueModules: new Set(routes.map((route) => route.moduleName)).size,
      externalRoutes: externalRoutes.length,
      ownRoutes: routes.length - externalRoutes.length,
      topSlowestRoutes: [...stats]
        .sort((left, right) => right.avgDurationMs - left.avgDurationMs)
        .slice(0, 5),
      topCalledRoutes: [...stats]
        .sort((left, right) => right.totalRequests - left.totalRequests)
        .slice(0, 5),
      errorRates: {
        clientErrorRate: toPercentage(
          statusBreakdown.clientErrors,
          allRequestStats.length,
        ),
        serverErrorRate: toPercentage(
          statusBreakdown.serverErrors,
          allRequestStats.length,
        )
      }
    };
  }

  getTimeline(routeId?: string, windowMinutes = 60): TimelineBucket[] {
    const stats = routeId
      ? this.store.getRequestHistory(routeId)
      : Object.values(this.store.getAllRequestHistory()).flat();
    const bucketSizeMs = 60_000;
    const end = Date.now();
    const start = end - windowMinutes * bucketSizeMs;
    const buckets = new Map<number, number>();

    for (let cursor = start; cursor <= end; cursor += bucketSizeMs) {
      buckets.set(cursor, 0);
    }

    for (const stat of stats) {
      if (stat.timestamp < start) {
        continue;
      }

      const bucket = start + Math.floor((stat.timestamp - start) / bucketSizeMs) * bucketSizeMs;
      buckets.set(bucket, (buckets.get(bucket) ?? 0) + 1);
    }

    return Array.from(buckets.entries()).map(([timestamp, count]) => ({
      timestamp,
      count
    }));
  }

  estimateMemoryUsageBytes(): number {
    return Object.values(this.store.getAllRequestHistory())
      .flat()
      .reduce((total, stat) => total + estimateRequestStatSize(stat), 0);
  }

  private aggregateRouteStats(
    routeId: string,
    history: RequestStat[],
  ): AggregatedStat {
    const totalRequests = history.length;
    const durations = history.map((stat) => stat.durationMs).sort((a, b) => a - b);
    const durationSum = durations.reduce((sum, value) => sum + value, 0);
    const lastCalledAt =
      history.length > 0
        ? new Date(Math.max(...history.map((stat) => stat.timestamp)))
        : undefined;
    const recentRequests = history.filter(
      (stat) => stat.timestamp >= Date.now() - 60_000,
    ).length;
    const statusCodeDistribution = history.reduce<Record<number, number>>(
      (accumulator, stat) => {
        accumulator[stat.statusCode] = (accumulator[stat.statusCode] ?? 0) + 1;
        return accumulator;
      },
      {},
    );

    return {
      routeId,
      totalRequests,
      avgDurationMs: totalRequests ? durationSum / totalRequests : 0,
      p50Ms: percentile(durations, 50),
      p95Ms: percentile(durations, 95),
      p99Ms: percentile(durations, 99),
      errorRate: toPercentage(
        history.filter((stat) => stat.statusCode >= 400).length,
        totalRequests,
      ),
      requestsPerMinute: recentRequests,
      lastCalledAt,
      statusCodeDistribution
    };
  }
}

function percentile(values: number[], percentileValue: number): number {
  if (!values.length) {
    return 0;
  }

  const index = Math.ceil((percentileValue / 100) * values.length) - 1;
  return values[Math.max(0, Math.min(index, values.length - 1))];
}

function toPercentage(value: number, total: number): number {
  if (!total) {
    return 0;
  }

  return Number(((value / total) * 100).toFixed(2));
}

function estimateRequestStatSize(stat: RequestStat): number {
  return (
    8 * 3 +
    (stat.method.length ?? 0) * 2 +
    (stat.userAgent?.length ?? 0) * 2 +
    (stat.ip?.length ?? 0) * 2
  );
}
