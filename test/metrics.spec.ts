import { resolveEndpointsConfig } from '../src/endpoints.config';
import { MetricsService } from '../src/metrics/metrics.service';
import { RouteRecord } from '../src/scanner/route-scanner.types';
import { EndpointsStore } from '../src/store/endpoints.store';

describe('MetricsService', () => {
  it('keeps a bounded request history and computes aggregated stats', () => {
    const config = resolveEndpointsConfig({ maxRequestHistory: 2 });
    const store = new EndpointsStore(config);
    const metricsService = new MetricsService(store);
    const route: RouteRecord = {
      id: 'route-id',
      method: 'GET',
      path: '/users/:id',
      controllerName: 'UsersController',
      controllerClass: 'UsersController',
      moduleName: 'AppModule',
      handlerName: 'getUser',
      isFromExternalPackage: false,
      guards: [],
      interceptors: [],
      params: [],
      defaultStatusCode: 200,
      registeredAt: new Date()
    };

    store.setRoutes([route]);
    store.recordRequest('route-id', {
      timestamp: Date.now() - 5_000,
      durationMs: 30,
      statusCode: 200,
      method: 'GET'
    });
    store.recordRequest('route-id', {
      timestamp: Date.now() - 3_000,
      durationMs: 60,
      statusCode: 500,
      method: 'GET'
    });
    store.recordRequest('route-id', {
      timestamp: Date.now() - 1_000,
      durationMs: 90,
      statusCode: 200,
      method: 'GET'
    });

    expect(store.getRequestHistory('route-id')).toHaveLength(2);

    const stats = metricsService.getStatsForRoute('route-id');

    expect(stats).toEqual(
      expect.objectContaining({
        routeId: 'route-id',
        totalRequests: 2,
        avgDurationMs: 75,
        p50Ms: 60,
        p95Ms: 90,
        errorRate: 50
      }),
    );
  });

  it('clears request history without removing known routes', () => {
    const config = resolveEndpointsConfig();
    const store = new EndpointsStore(config);
    const route: RouteRecord = {
      id: 'clear-test',
      method: 'GET',
      path: '/health',
      controllerName: 'HealthController',
      controllerClass: 'HealthController',
      moduleName: 'AppModule',
      handlerName: 'getHealth',
      isFromExternalPackage: false,
      guards: [],
      interceptors: [],
      params: [],
      defaultStatusCode: 200,
      registeredAt: new Date()
    };

    store.setRoutes([route]);
    store.recordRequest('clear-test', {
      timestamp: Date.now(),
      durationMs: 12,
      statusCode: 200,
      method: 'GET'
    });

    store.clear();

    expect(store.getRoutes()).toHaveLength(1);
    expect(store.getRequestHistory('clear-test')).toHaveLength(0);
  });
});
