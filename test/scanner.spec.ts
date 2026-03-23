import {
  Controller,
  Get,
  Query,
  UseGuards,
  UseInterceptors,
  VersioningType
} from '@nestjs/common';
import { VERSION_METADATA } from '@nestjs/common/constants';
import { ModulesContainer } from '@nestjs/core';
import { InstanceWrapper } from '@nestjs/core/injector/instance-wrapper';

import { resolveEndpointsConfig } from '../src/endpoints.config';
import { RouteScannerService } from '../src/scanner/route-scanner.service';

class DemoGuard {}
class DemoInterceptor {}

@Controller('users')
class UsersController {
  @Get(':id')
  @UseGuards(DemoGuard)
  @UseInterceptors(DemoInterceptor)
  getUser(@Query('expand') expand?: string) {
    return { expand };
  }
}

Reflect.defineMetadata(VERSION_METADATA, '1', UsersController);

class DemoModule {}

describe('RouteScannerService', () => {
  it('discovers controller routes with metadata, versioning, and global prefix', async () => {
    const modules = new Map([
      [
        'DemoModule',
        {
          metatype: DemoModule,
          controllers: new Map([
            [
              'UsersController',
              {
                metatype: UsersController
              } as InstanceWrapper
            ]
          ]),
          providers: new Map()
        }
      ]
    ]) as unknown as ModulesContainer;
    const scanner = new RouteScannerService(
      modules,
      {
        getGlobalPrefix: () => 'api',
        getVersioning: () => ({ type: VersioningType.URI, prefix: 'v' })
      } as any,
      resolveEndpointsConfig(),
    );

    const routes = await scanner.scan();
    const route = routes.find((entry) => entry.handlerName === 'getUser');

    expect(route).toBeDefined();
    expect(route?.path).toBe('/api/v1/users/:id');
    expect(route?.method).toBe('GET');
    expect(route?.moduleName).toBe('DemoModule');
    expect(route?.guards).toContain('DemoGuard');
    expect(route?.interceptors).toContain('DemoInterceptor');
    expect(route?.params).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'query',
          name: 'expand'
        })
      ]),
    );
  });

  it('applies route exclusions', async () => {
    const modules = new Map([
      [
        'DemoModule',
        {
          metatype: DemoModule,
          controllers: new Map([
            [
              'UsersController',
              {
                metatype: UsersController
              } as InstanceWrapper
            ]
          ]),
          providers: new Map()
        }
      ]
    ]) as unknown as ModulesContainer;
    const scanner = new RouteScannerService(
      modules,
      {
        getGlobalPrefix: () => undefined,
        getVersioning: () => undefined
      } as any,
      resolveEndpointsConfig({ exclude: ['/users/*'] }),
    );

    const routes = await scanner.scan();

    expect(routes).toHaveLength(0);
  });
});
