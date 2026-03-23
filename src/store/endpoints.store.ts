import { Inject, Injectable } from '@nestjs/common';

import { ENDPOINTS_CONFIG } from '../endpoints.constants';
import { ResolvedEndpointsConfig } from '../endpoints.config';
import { RouteRecord } from '../scanner/route-scanner.types';
import { CircularBuffer } from '../utils/circular-buffer';
import { cleanComparablePath } from '../utils/path-normalizer.util';
import { RequestStat } from './store.types';

@Injectable()
export class EndpointsStore {
  private readonly routes = new Map<string, RouteRecord>();

  private readonly stats = new Map<string, CircularBuffer<RequestStat>>();

  private readonly routeIndex = new Map<string, string>();

  constructor(
    @Inject(ENDPOINTS_CONFIG)
    private readonly config: ResolvedEndpointsConfig,
  ) {}

  setRoutes(routes: RouteRecord[]): void {
    const nextRoutes = new Map<string, RouteRecord>();
    const nextIndex = new Map<string, string>();

    for (const route of routes) {
      nextRoutes.set(route.id, route);
      nextIndex.set(this.buildRouteIndexKey(route.method, route.path), route.id);

      if (!this.stats.has(route.id)) {
        this.stats.set(
          route.id,
          new CircularBuffer<RequestStat>(this.config.maxRequestHistory),
        );
      }
    }

    for (const routeId of Array.from(this.stats.keys())) {
      if (!nextRoutes.has(routeId)) {
        this.stats.delete(routeId);
      }
    }

    this.routes.clear();
    this.routeIndex.clear();

    for (const [routeId, route] of nextRoutes) {
      this.routes.set(routeId, route);
    }

    for (const [indexKey, routeId] of nextIndex) {
      this.routeIndex.set(indexKey, routeId);
    }
  }

  getRoutes(): RouteRecord[] {
    return Array.from(this.routes.values()).sort((left, right) =>
      left.path.localeCompare(right.path) || left.method.localeCompare(right.method),
    );
  }

  getRoute(routeId: string): RouteRecord | undefined {
    return this.routes.get(routeId);
  }

  findRouteId(method: string, path: string): string | undefined {
    return this.routeIndex.get(this.buildRouteIndexKey(method, path));
  }

  recordRequest(routeId: string, stat: RequestStat): void {
    if (!this.routes.has(routeId)) {
      return;
    }

    const bucket =
      this.stats.get(routeId) ??
      new CircularBuffer<RequestStat>(this.config.maxRequestHistory);

    bucket.push(stat);
    this.stats.set(routeId, bucket);
  }

  getRequestHistory(routeId: string): RequestStat[] {
    return this.stats.get(routeId)?.toArray() ?? [];
  }

  getAllRequestHistory(): Record<string, RequestStat[]> {
    return Object.fromEntries(
      Array.from(this.stats.entries()).map(([routeId, statBuffer]) => [
        routeId,
        statBuffer.toArray()
      ]),
    );
  }

  clear(): void {
    for (const buffer of this.stats.values()) {
      buffer.clear();
    }
  }

  private buildRouteIndexKey(method: string, path: string): string {
    return `${method.toUpperCase()}::${cleanComparablePath(path)}`;
  }
}
