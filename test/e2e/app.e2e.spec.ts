import { Controller, Get, INestApplication, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';

import { EndpointsConfig } from '../../src/endpoints.config';
import { EndpointsModule } from '../../src/endpoints.module';
import { FakeExternalModule } from '../fixtures/node_modules/fake-external';

@Controller('cats')
class CatsController {
  @Get()
  list() {
    return [{ id: 1 }];
  }
}

@Controller('health')
class HealthController {
  @Get()
  ping() {
    return { ok: true };
  }
}

describe('nest-endpoints e2e', () => {
  let app: INestApplication | undefined;

  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  it('exposes discovered routes and records request statistics', async () => {
    app = await createApp({ exclude: ['/health'] });

    const htmlResponse = await request(app.getHttpServer())
      .get('/_endpoints')
      .expect(200);
    expect(htmlResponse.text).toContain('<div id="root"></div>');

    await request(app.getHttpServer()).get('/cats').expect(200);
    const routesResponse = await request(app.getHttpServer())
      .get('/_endpoints/api/routes')
      .expect(200);

    expect(routesResponse.body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: '/cats',
          method: 'GET'
        }),
        expect.objectContaining({
          packageName: 'fake-external',
          isFromExternalPackage: true
        })
      ]),
    );
    expect(
      routesResponse.body.some((route: { path: string }) => route.path === '/health'),
    ).toBe(false);

    const statsResponse = await request(app.getHttpServer())
      .get('/_endpoints/api/stats')
      .expect(200);
    const catsStats = statsResponse.body.find(
      (entry: { routeId: string }) =>
        routesResponse.body.find(
          (route: { id: string; path: string }) =>
            route.id === entry.routeId && route.path === '/cats',
        ),
    );

    expect(catsStats).toEqual(
      expect.objectContaining({
        totalRequests: 1
      }),
    );
  });

  it('can secure the dashboard with basic auth', async () => {
    app = await createApp({
      auth: { enabled: true, username: 'admin', password: 'secret' }
    });

    await request(app.getHttpServer()).get('/_endpoints/api/routes').expect(401);
    await request(app.getHttpServer())
      .get('/_endpoints/api/routes')
      .set('Authorization', `Basic ${Buffer.from('admin:secret').toString('base64')}`)
      .expect(200);
  });

  it('supports disabling request tracking', async () => {
    app = await createApp({ trackRequests: false });

    await request(app.getHttpServer()).get('/cats').expect(200);
    const statsResponse = await request(app.getHttpServer())
      .get('/_endpoints/api/stats')
      .expect(200);

    expect(
      statsResponse.body.every(
        (entry: { totalRequests: number }) => entry.totalRequests === 0,
      ),
    ).toBe(true);
  });
});

async function createApp(config: EndpointsConfig = {}): Promise<INestApplication> {
  @Module({
    imports: [EndpointsModule.forRoot(config), FakeExternalModule],
    controllers: [CatsController, HealthController]
  })
  class TestAppModule {}

  const moduleRef = await Test.createTestingModule({
    imports: [TestAppModule]
  }).compile();

  const app = moduleRef.createNestApplication();
  await app.init();
  return app;
}
