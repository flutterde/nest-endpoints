import {
  GUARDS_METADATA,
  HOST_METADATA,
  HTTP_CODE_METADATA,
  INTERCEPTORS_METADATA,
  METHOD_METADATA,
  PARAMTYPES_METADATA,
  PATH_METADATA,
  ROUTE_ARGS_METADATA,
  VERSION_METADATA
} from '@nestjs/common/constants';
import {
  Inject,
  Injectable,
  Logger,
  RequestMethod,
  Type
} from '@nestjs/common';
import { RouteParamtypes } from '@nestjs/common/enums/route-paramtypes.enum';
import { ApplicationConfig, ModulesContainer } from '@nestjs/core';
import { InstanceWrapper } from '@nestjs/core/injector/instance-wrapper';
import { dirname, sep } from 'path';
import { existsSync, readFileSync } from 'fs';

import { ENDPOINTS_CONFIG } from '../endpoints.constants';
import { ResolvedEndpointsConfig } from '../endpoints.config';
import { matchesAnyGlob } from '../utils/glob.util';
import { stableHash } from '../utils/hash.util';
import {
  buildVersionPrefix,
  normalizePath,
  toPathVariants,
  toVersionVariants,
  VersioningSnapshot
} from '../utils/path-normalizer.util';
import { ParamRecord, RouteRecord } from './route-scanner.types';

@Injectable()
export class RouteScannerService {
  private readonly logger = new Logger(RouteScannerService.name);

  constructor(
    private readonly modulesContainer: ModulesContainer,
    private readonly applicationConfig: ApplicationConfig,
    @Inject(ENDPOINTS_CONFIG)
    private readonly config: ResolvedEndpointsConfig,
  ) {}

  async scan(): Promise<RouteRecord[]> {
    const discoveredRoutes = new Map<string, RouteRecord>();
    const registeredAt = new Date();

    for (const [, nestModule] of this.modulesContainer.entries()) {
      const moduleName = nestModule.metatype?.name ?? 'AnonymousModule';

      for (const wrapper of this.getCandidateWrappers(nestModule)) {
        const routes = this.extractFromController(
          wrapper,
          moduleName,
          nestModule.metatype,
          registeredAt,
        );

        for (const route of routes) {
          discoveredRoutes.set(route.id, route);
        }
      }
    }

    return this.applyExclusions(Array.from(discoveredRoutes.values()));
  }

  private getCandidateWrappers(nestModule: {
    controllers: Map<unknown, InstanceWrapper>;
    providers: Map<unknown, InstanceWrapper>;
  }): InstanceWrapper[] {
    const wrappers = [
      ...Array.from(nestModule.controllers.values()),
      ...Array.from(nestModule.providers.values())
    ];
    const seen = new Set<Function>();
    const candidates: InstanceWrapper[] = [];

    for (const wrapper of wrappers) {
      if (!wrapper.metatype || seen.has(wrapper.metatype)) {
        continue;
      }

      if (!this.isControllerWrapper(wrapper)) {
        continue;
      }

      seen.add(wrapper.metatype);
      candidates.push(wrapper);
    }

    return candidates;
  }

  private isControllerWrapper(wrapper: InstanceWrapper): boolean {
    return Boolean(wrapper.metatype && Reflect.hasMetadata(PATH_METADATA, wrapper.metatype));
  }

  private extractFromController(
    instanceWrapper: InstanceWrapper,
    moduleName: string,
    moduleMetatype: Type<unknown> | undefined,
    registeredAt: Date,
  ): RouteRecord[] {
    const metatype = instanceWrapper.metatype as Type<unknown> | undefined;
    if (!metatype?.prototype) {
      return [];
    }

    const controllerPathVariants = toPathVariants(
      Reflect.getMetadata(PATH_METADATA, metatype),
    );
    const controllerVersionVariants = toVersionVariants(
      Reflect.getMetadata(VERSION_METADATA, metatype),
    );
    const hostMetadata = Reflect.getMetadata(HOST_METADATA, metatype) as
      | string
      | string[]
      | undefined;
    const classGuards = this.readProviderNames(
      Reflect.getMetadata(GUARDS_METADATA, metatype),
    );
    const classInterceptors = this.readProviderNames(
      Reflect.getMetadata(INTERCEPTORS_METADATA, metatype),
    );
    const sourceFile = this.findSourceFile(metatype) ?? this.findSourceFile(moduleMetatype);
    const isFromExternalPackage = sourceFile?.includes(`${sep}node_modules${sep}`) ?? false;
    const packageName = isFromExternalPackage
      ? this.findNearestPackageName(sourceFile)
      : undefined;
    const routes: RouteRecord[] = [];

    for (const methodName of this.getMethodNames(metatype.prototype)) {
      const handler = metatype.prototype[methodName];
      const methodMetadata = Reflect.getMetadata(METHOD_METADATA, handler) as
        | RequestMethod
        | undefined;

      if (methodMetadata === undefined) {
        continue;
      }

      const methodPathVariants = toPathVariants(
        Reflect.getMetadata(PATH_METADATA, handler),
      );
      const methodVersionVariants = toVersionVariants(
        Reflect.getMetadata(VERSION_METADATA, handler),
      );
      const httpMethod = this.mapRequestMethod(methodMetadata);
      const defaultStatusCode =
        Reflect.getMetadata(HTTP_CODE_METADATA, handler) ??
        this.defaultStatusCodeForMethod(httpMethod);
      const guards = unique([
        ...classGuards,
        ...this.readProviderNames(Reflect.getMetadata(GUARDS_METADATA, handler))
      ]);
      const interceptors = unique([
        ...classInterceptors,
        ...this.readProviderNames(
          Reflect.getMetadata(INTERCEPTORS_METADATA, handler),
        )
      ]);
      const params = this.extractParams(metatype, methodName);
      const swagger = this.extractSwaggerMetadata(metatype, handler);
      const resolvedVersionVariants = methodVersionVariants.some(Boolean)
        ? methodVersionVariants
        : controllerVersionVariants;

      for (const controllerPath of controllerPathVariants) {
        for (const methodPath of methodPathVariants) {
          for (const version of resolvedVersionVariants) {
            const fullPath = normalizePath(
              this.readGlobalPrefix(),
              buildVersionPrefix(version, this.readVersioningConfig()),
              controllerPath,
              methodPath,
            );

            routes.push({
              id: stableHash(`${httpMethod}:${fullPath}`),
              method: httpMethod,
              path: fullPath,
              controllerName: metatype.name,
              controllerClass: metatype.name,
              moduleName,
              handlerName: methodName,
              host: hostMetadata,
              version,
              isFromExternalPackage,
              packageName,
              sourceFile,
              guards,
              interceptors,
              params,
              defaultStatusCode,
              swagger,
              registeredAt
            });
          }
        }
      }
    }

    return routes;
  }

  private extractParams(
    controllerType: Type<unknown>,
    methodName: string,
  ): ParamRecord[] {
    const paramTypes =
      Reflect.getMetadata(PARAMTYPES_METADATA, controllerType.prototype, methodName) ??
      Reflect.getMetadata('design:paramtypes', controllerType.prototype, methodName) ??
      [];
    const routeArgsMetadata =
      Reflect.getMetadata(ROUTE_ARGS_METADATA, controllerType, methodName) ?? {};
    const params: ParamRecord[] = [];

    for (const [metadataKey, metadataValue] of Object.entries(routeArgsMetadata)) {
      const [paramTypeRaw, indexRaw] = metadataKey.split(':');
      const index = Number(indexRaw);

      if (Number.isNaN(index)) {
        continue;
      }

      const data =
        typeof metadataValue === 'object' && metadataValue !== null
          ? (metadataValue as { data?: string }).data
          : undefined;

      params.push({
        index,
        type: this.mapParamType(Number(paramTypeRaw)),
        name: data,
        dataType: paramTypes[index]?.name
      });
    }

    return params.sort((left, right) => left.index - right.index);
  }

  private mapParamType(paramType: number): ParamRecord['type'] {
    switch (paramType) {
      case RouteParamtypes.BODY:
        return 'body';
      case RouteParamtypes.PARAM:
        return 'param';
      case RouteParamtypes.QUERY:
        return 'query';
      case RouteParamtypes.HEADERS:
        return 'headers';
      case RouteParamtypes.IP:
        return 'ip';
      case RouteParamtypes.HOST:
        return 'host';
      default:
        return 'custom';
    }
  }

  private extractSwaggerMetadata(
    controllerType: Type<unknown>,
    handler: Function,
  ): RouteRecord['swagger'] | undefined {
    const operationMetadata = Reflect.getMetadata('swagger/apiOperation', handler) as
      | { summary?: string; description?: string }
      | undefined;
    const controllerTags = Reflect.getMetadata('swagger/apiUseTags', controllerType) as
      | string[]
      | undefined;
    const methodTags = Reflect.getMetadata('swagger/apiUseTags', handler) as
      | string[]
      | undefined;
    const responseMetadata =
      Reflect.getMetadata('swagger/apiResponse', handler) ??
      Reflect.getMetadata('swagger/apiResponseMetadata', handler);
    const responses = this.normalizeSwaggerResponses(responseMetadata);

    if (
      !operationMetadata?.summary &&
      !operationMetadata?.description &&
      !controllerTags?.length &&
      !methodTags?.length &&
      !Object.keys(responses).length
    ) {
      return undefined;
    }

    return {
      summary: operationMetadata?.summary,
      description: operationMetadata?.description,
      tags: unique([...(controllerTags ?? []), ...(methodTags ?? [])]),
      responses
    };
  }

  private normalizeSwaggerResponses(metadata: unknown): Record<number, string> {
    if (!metadata) {
      return {};
    }

    if (Array.isArray(metadata)) {
      return metadata.reduce<Record<number, string>>((accumulator, value) => {
        if (typeof value !== 'object' || value === null) {
          return accumulator;
        }

        const status = Number((value as { status?: number }).status);
        if (Number.isNaN(status)) {
          return accumulator;
        }

        accumulator[status] =
          (value as { description?: string }).description ?? 'Response';
        return accumulator;
      }, {});
    }

    if (typeof metadata === 'object') {
      return Object.entries(metadata as Record<string, unknown>).reduce<
        Record<number, string>
      >((accumulator, [statusKey, value]) => {
        const status = Number(statusKey);
        if (Number.isNaN(status)) {
          return accumulator;
        }

        accumulator[status] =
          typeof value === 'string'
            ? value
            : ((value as { description?: string })?.description ?? 'Response');
        return accumulator;
      }, {});
    }

    return {};
  }

  private mapRequestMethod(method: RequestMethod): string {
    return RequestMethod[method]?.toUpperCase?.() ?? 'GET';
  }

  private defaultStatusCodeForMethod(method: string): number {
    return method === 'POST' ? 201 : 200;
  }

  private readProviderNames(metadata: unknown): string[] {
    if (!Array.isArray(metadata)) {
      return [];
    }

    return unique(
      metadata
        .map((value) => {
          if (typeof value === 'function') {
            return value.name;
          }

          if (typeof value === 'object' && value !== null) {
            return (value as { name?: string; constructor?: { name?: string } }).name ??
              value.constructor?.name;
          }

          if (typeof value === 'string') {
            return value;
          }

          return undefined;
        })
        .filter((name): name is string => Boolean(name)),
    );
  }

  private getMethodNames(prototype: object): string[] {
    const methodNames = new Set<string>();
    let cursor: object | null = prototype;

    while (cursor && cursor !== Object.prototype) {
      for (const name of Object.getOwnPropertyNames(cursor)) {
        if (name === 'constructor') {
          continue;
        }

        const descriptor = Object.getOwnPropertyDescriptor(cursor, name);
        if (typeof descriptor?.value === 'function') {
          methodNames.add(name);
        }
      }

      cursor = Object.getPrototypeOf(cursor);
    }

    return Array.from(methodNames.values());
  }

  private applyExclusions(routes: RouteRecord[]): RouteRecord[] {
    const dashboardPath = normalizePath(this.config.path);

    return routes.filter((route) => {
      if (route.path === dashboardPath || route.path.startsWith(`${dashboardPath}/`)) {
        return false;
      }

      return !matchesAnyGlob(route.path, this.config.exclude);
    });
  }

  private readGlobalPrefix(): string | undefined {
    const configured = this.config.globalPrefix;
    if (configured) {
      return configured;
    }

    try {
      return this.applicationConfig.getGlobalPrefix();
    } catch (error) {
      this.logger.debug(`Unable to read global prefix: ${String(error)}`);
      return undefined;
    }
  }

  private readVersioningConfig(): VersioningSnapshot | undefined {
    try {
      return this.applicationConfig.getVersioning() as VersioningSnapshot | undefined;
    } catch (error) {
      this.logger.debug(`Unable to read versioning configuration: ${String(error)}`);
      return undefined;
    }
  }

  private findSourceFile(metatype?: Type<unknown>): string | undefined {
    if (typeof require === 'undefined' || !metatype) {
      return undefined;
    }

    for (const loadedModule of Object.values(require.cache ?? {})) {
      const exported = loadedModule?.exports;

      if (exported === metatype) {
        return loadedModule?.filename;
      }

      if (!exported || typeof exported !== 'object') {
        continue;
      }

      for (const descriptor of Object.values(
        Object.getOwnPropertyDescriptors(exported),
      )) {
        if (!('value' in descriptor)) {
          continue;
        }

        const value = descriptor.value;
        if (value === metatype) {
          return loadedModule?.filename;
        }
      }
    }

    return undefined;
  }

  private findNearestPackageName(sourceFile?: string): string | undefined {
    if (!sourceFile) {
      return undefined;
    }

    let cursor = dirname(sourceFile);

    while (cursor !== dirname(cursor)) {
      const packageJsonPath = `${cursor}${sep}package.json`;

      if (existsSync(packageJsonPath)) {
        try {
          const packageJson = JSON.parse(readFileSync(packageJsonPath, 'utf-8')) as {
            name?: string;
          };
          return packageJson.name;
        } catch (error) {
          this.logger.debug(`Unable to parse ${packageJsonPath}: ${String(error)}`);
          return undefined;
        }
      }

      cursor = dirname(cursor);
    }

    return undefined;
  }
}

function unique(values: string[]): string[] {
  return Array.from(new Set(values));
}
