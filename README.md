# nest-endpoints

`nest-endpoints` is a NestJS module that discovers your application's HTTP routes at startup, tracks request metrics in memory, and exposes both a built-in dashboard and a JSON API.

It is designed to work with one import in your Nest app. You do not need to decorate your controllers differently or wire custom interceptors manually.

![nest-endpoints dashboard](./public/nest-endpoints.png)

## What It Gives You

- Automatic route discovery across your app and imported modules
- A built-in dashboard for browsing routes and request statistics
- A JSON API for routes, stats, and runtime metadata
- Optional basic auth for the dashboard/API
- Bounded in-memory request history per route
- Route exclusion support for paths you do not want to expose

## Installation

```bash
npm install nest-endpoints
```

Required peer dependencies:

- `@nestjs/common`
- `@nestjs/core`
- `reflect-metadata`
- `rxjs`

## Quick Start

Add `EndpointsModule.forRoot()` to your Nest app:

```ts
import { Module } from '@nestjs/common';
import { EndpointsModule } from 'nest-endpoints';

@Module({
  imports: [EndpointsModule.forRoot()],
})
export class AppModule {}
```

Start your server, then open:

- `/_endpoints`

That is enough to enable route scanning, the dashboard, and the JSON API.

## Basic Example

```ts
import { Module } from '@nestjs/common';
import { EndpointsModule } from 'nest-endpoints';

@Module({
  imports: [
    EndpointsModule.forRoot({
      path: '_endpoints',
      trackRequests: true,
      maxRequestHistory: 1000,
      exclude: ['/health', '/metrics'],
      auth: {
        enabled: true,
        username: 'admin',
        password: 'secret',
      },
      ui: {
        enabled: true,
        theme: 'auto',
      },
    }),
  ],
})
export class AppModule {}
```

## Dashboard And API Routes

With the default config, the module exposes:

| Method | Route | Description |
| --- | --- | --- |
| `GET` | `/_endpoints` | Dashboard UI |
| `GET` | `/_endpoints/api/routes` | All discovered routes |
| `GET` | `/_endpoints/api/routes/:id` | Single route with metrics history |
| `GET` | `/_endpoints/api/stats` | Aggregated stats for all routes |
| `GET` | `/_endpoints/api/stats/:routeId` | Aggregated stats for one route |
| `GET` | `/_endpoints/api/meta` | Runtime metadata and active config |
| `DELETE` | `/_endpoints/api/stats` | Clear recorded request history |

If you change `path`, these routes move with it.

## Configuration

```ts
export interface EndpointsConfig {
  path?: string;
  auth?: {
    enabled: boolean;
    username: string;
    password: string;
  };
  exclude?: string[];
  trackRequests?: boolean;
  maxRequestHistory?: number;
  globalPrefix?: string;
  ui?: {
    enabled?: boolean;
    theme?: 'light' | 'dark' | 'auto';
  };
}
```

### Options

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `path` | `string` | `'_endpoints'` | Base path for the dashboard and API |
| `auth.enabled` | `boolean` | `false` | Protect dashboard and API with basic auth |
| `auth.username` | `string` | `''` | Basic auth username |
| `auth.password` | `string` | `''` | Basic auth password |
| `exclude` | `string[]` | `[]` | Exclude routes from the discovered route list |
| `trackRequests` | `boolean` | `true` | Enable request timing and status tracking |
| `maxRequestHistory` | `number` | `1000` | Max in-memory request samples kept per route |
| `globalPrefix` | `string` | `undefined` | Fallback global prefix if your app prefix cannot be inferred |
| `ui.enabled` | `boolean` | `true` | Enable or disable the dashboard UI |
| `ui.theme` | `'light' \| 'dark' \| 'auto'` | `'auto'` | Preferred dashboard theme |

## Common Usage Patterns

### Change The Dashboard Path

```ts
EndpointsModule.forRoot({
  path: 'internal/routes',
});
```

Dashboard:

- `/internal/routes`

API:

- `/internal/routes/api/routes`

### Protect The Dashboard

```ts
EndpointsModule.forRoot({
  auth: {
    enabled: true,
    username: 'admin',
    password: 'secret',
  },
});
```

### Exclude Utility Endpoints

```ts
EndpointsModule.forRoot({
  exclude: ['/health', '/metrics', '/docs*'],
});
```

### Disable Request Tracking

```ts
EndpointsModule.forRoot({
  trackRequests: false,
});
```

This still keeps route discovery and the JSON API enabled, but no request stats are recorded.

## How It Works

- Route scanning runs during `onApplicationBootstrap`, after Nest has registered application routes.
- Request metrics are collected through a global interceptor.
- Metrics are stored in memory using a fixed-size buffer per route.
- Internal dashboard routes are excluded from the discovered route list.

## Programmatic Access

The package also exports useful types and services:

```ts
import {
  EndpointsModule,
  EndpointsStore,
  MetricsService,
  RouteRecord,
  AggregatedStat,
} from 'nest-endpoints';
```

This is useful if you want to inspect discovered routes or metrics from inside your application code.

## Notes

- The dashboard assets are embedded into the package, so there is no separate frontend app to host.
- Request stats are runtime-only and in-memory; they are not persisted across restarts.
- If your app already uses the chosen dashboard path, the module logs a warning so you can move it.
