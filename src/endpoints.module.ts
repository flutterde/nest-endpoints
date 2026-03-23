import {
  DynamicModule,
  Inject,
  Logger,
  Module,
  ModuleMetadata,
  OnApplicationBootstrap,
  Provider,
  Type
} from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';

import {
  DEFAULT_CONFIG,
  EndpointsConfig,
  resolveEndpointsConfig,
  ResolvedEndpointsConfig
} from './endpoints.config';
import { ENDPOINTS_CONFIG } from './endpoints.constants';
import {
  createApiController,
  EndpointsApiService
} from './dashboard/api.controller';
import { DashboardAuthGuard } from './dashboard/dashboard-auth.guard';
import {
  createDashboardController,
  DashboardPageService
} from './dashboard/dashboard.controller';
import { MetricsInterceptor } from './metrics/metrics.interceptor';
import { MetricsService } from './metrics/metrics.service';
import { RouteScannerService } from './scanner/route-scanner.service';
import { RouteRecord } from './scanner/route-scanner.types';
import { EndpointsStore } from './store/endpoints.store';

export interface EndpointsOptionsFactory {
  createEndpointsConfig():
    | Promise<EndpointsConfig>
    | EndpointsConfig;
}

export interface EndpointsAsyncOptions
  extends Pick<ModuleMetadata, 'imports'> {
  useExisting?: Type<EndpointsOptionsFactory>;
  useClass?: Type<EndpointsOptionsFactory>;
  useFactory?: (...args: any[]) => Promise<EndpointsConfig> | EndpointsConfig;
  inject?: any[];
}

@Module({})
export class EndpointsModule implements OnApplicationBootstrap {
  private readonly logger = new Logger(EndpointsModule.name);

  constructor(
    private readonly scanner: RouteScannerService,
    private readonly store: EndpointsStore,
    @Inject(ENDPOINTS_CONFIG)
    private readonly config: ResolvedEndpointsConfig,
  ) {}

  static forRoot(config: EndpointsConfig = {}): DynamicModule {
    const resolvedConfig = resolveEndpointsConfig(config);

    return {
      module: EndpointsModule,
      controllers: [
        createDashboardController(resolvedConfig.path),
        createApiController(resolvedConfig.path)
      ],
      providers: [
        {
          provide: ENDPOINTS_CONFIG,
          useValue: resolvedConfig
        },
        ...this.createCoreProviders()
      ],
      exports: [EndpointsStore, MetricsService, RouteScannerService]
    };
  }

  static forRootAsync(options: EndpointsAsyncOptions): DynamicModule {
    const asyncProviders = this.createAsyncProviders(options);

    return {
      module: EndpointsModule,
      imports: [...(options.imports ?? [])],
      controllers: [
        createDashboardController(DEFAULT_CONFIG.path),
        createApiController(DEFAULT_CONFIG.path)
      ],
      providers: [...asyncProviders, ...this.createCoreProviders()],
      exports: [EndpointsStore, MetricsService, RouteScannerService]
    };
  }

  async onApplicationBootstrap(): Promise<void> {
    const routes = await this.scanner.scan();
    this.warnOnDashboardPathCollision(routes);
    this.store.setRoutes(routes);
  }

  private warnOnDashboardPathCollision(routes: RouteRecord[]): void {
    const dashboardBasePath = `/${this.config.path}`;
    const collision = routes.find(
      (route) =>
        route.path === dashboardBasePath ||
        route.path.startsWith(`${dashboardBasePath}/`),
    );

    if (collision) {
      this.logger.warn(
        `A user route overlaps the dashboard path "${dashboardBasePath}". Consider changing EndpointsModule path.`,
      );
    }
  }

  private static createCoreProviders(): Provider[] {
    return [
      EndpointsStore,
      RouteScannerService,
      MetricsService,
      DashboardPageService,
      EndpointsApiService,
      DashboardAuthGuard,
      {
        provide: APP_INTERCEPTOR,
        inject: [EndpointsStore, ENDPOINTS_CONFIG],
        useFactory: (
          store: EndpointsStore,
          config: ResolvedEndpointsConfig,
        ) => new MetricsInterceptor(store, config)
      }
    ];
  }

  private static createAsyncProviders(
    options: EndpointsAsyncOptions,
  ): Provider[] {
    if (options.useFactory) {
      return [
        {
          provide: ENDPOINTS_CONFIG,
          inject: options.inject ?? [],
          useFactory: async (...args: unknown[]) =>
            resolveEndpointsConfig(await options.useFactory!(...args))
        }
      ];
    }

    const inject = [options.useExisting ?? options.useClass] as Type<EndpointsOptionsFactory>[];

    return [
      ...(options.useClass
        ? [
            {
              provide: options.useClass,
              useClass: options.useClass
            }
          ]
        : []),
      {
        provide: ENDPOINTS_CONFIG,
        inject,
        useFactory: async (factory: EndpointsOptionsFactory) =>
          resolveEndpointsConfig(await factory.createEndpointsConfig())
      }
    ];
  }
}
