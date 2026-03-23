

# `nest-endpoints` — Full Implementation Plan

## 1. Package identity & philosophy

**Package name:** `nest-endpoints`
**Purpose:** Zero-config NestJS module that, at startup, scans every registered route in the application (including those from third-party modules), persists runtime request statistics, and exposes a visual dashboard + a JSON API.
**Core constraint:** Must work with any NestJS app without modifying the user's controllers or interceptors beyond one `imports` line in `AppModule`.

---

## 2. Repository structure

```
nest-endpoints/
├── src/
│   ├── index.ts                         # public barrel
│   ├── endpoints.module.ts              # forRoot / forRootAsync
│   ├── endpoints.config.ts              # config interface + defaults
│   ├── scanner/
│   │   ├── route-scanner.service.ts     # core metadata reflection
│   │   └── route-scanner.types.ts       # RouteRecord, ParamRecord, etc.
│   ├── store/
│   │   ├── endpoints.store.ts           # in-memory storage service
│   │   └── store.types.ts              # RequestStat, AggregatedStat
│   ├── metrics/
│   │   ├── metrics.service.ts           # aggregate, compute stats
│   │   └── metrics.interceptor.ts       # global interceptor for timing
│   ├── dashboard/
│   │   ├── dashboard.module.ts
│   │   ├── dashboard.controller.ts      # serves UI HTML + static
│   │   ├── api.controller.ts            # /_endpoints/api/* JSON endpoints
│   │   └── ui/                          # bundled frontend (built separately)
│   │       ├── index.html
│   │       ├── main.tsx                 # React app entry
│   │       └── ...components
│   └── utils/
│       ├── method-color.util.ts
│       └── path-normalizer.util.ts
├── test/
│   ├── scanner.spec.ts
│   ├── metrics.spec.ts
│   └── e2e/
│       └── app.e2e-spec.ts
├── package.json
├── tsconfig.json
├── tsconfig.build.json
├── rollup.config.js                     # for bundling UI into dist
└── README.md
```

---

## 3. Configuration interface

```typescript
// endpoints.config.ts
export interface EndpointsConfig {
  path?: string;             // default: '_endpoints'
  auth?: {
    enabled: boolean;
    username: string;
    password: string;
  };
  exclude?: string[];        // glob patterns to exclude from scan
  trackRequests?: boolean;   // default: true — enables metrics interceptor
  maxRequestHistory?: number;// default: 1000 per route (circular buffer)
  ui?: {
    enabled?: boolean;       // default: true
    theme?: 'light' | 'dark' | 'auto';
  };
}

export const DEFAULT_CONFIG: EndpointsConfig = {
  path: '_endpoints',
  auth: { enabled: false, username: '', password: '' },
  exclude: [],
  trackRequests: true,
  maxRequestHistory: 1000,
  ui: { enabled: true, theme: 'auto' },
};
```

---

## 4. `EndpointsModule` — module entry point

```typescript
// endpoints.module.ts
@Module({})
export class EndpointsModule implements OnApplicationBootstrap {
  static forRoot(config: EndpointsConfig = {}): DynamicModule { ... }
  static forRootAsync(options: EndpointsAsyncOptions): DynamicModule { ... }

  constructor(
    private readonly scanner: RouteScannerService,
    private readonly store: EndpointsStore,
    private readonly config: EndpointsConfig,
  ) {}

  async onApplicationBootstrap() {
    // Run AFTER all modules are initialized so all routes are registered
    const routes = await this.scanner.scan();
    this.store.setRoutes(routes);
  }
}
```

**Critical timing:** The scan MUST happen in `onApplicationBootstrap`, not `onModuleInit`. At `onModuleInit` time, NestJS has not yet fully registered all routes into the `HttpAdapterHost`. Using `onApplicationBootstrap` guarantees every module's routes are registered.

---

## 5. `RouteScannerService` — the hard part

This is the most complex piece. It must handle:

**5a. Core scan logic**

```typescript
@Injectable()
export class RouteScannerService {
  constructor(
    private readonly modulesContainer: ModulesContainer,
    private readonly httpAdapterHost: HttpAdapterHost,
    private readonly config: EndpointsConfig,
  ) {}

  async scan(): Promise<RouteRecord[]> {
    const routes: RouteRecord[] = [];
    
    // Walk every registered NestJS module
    for (const [, module] of this.modulesContainer) {
      for (const [, instanceWrapper] of module.controllers) {
        const routes = this.extractFromController(instanceWrapper, module);
        routes.push(...routes);
      }
    }
    
    return this.applyExclusions(routes);
  }
}
```

**5b. Metadata extraction per controller**

For each controller wrapper, extract:

- `Reflect.getMetadata(PATH_METADATA, Controller)` → controller base path
- `Reflect.getMetadata(HOST_METADATA, Controller)` → host binding (optional)
- For each method on the prototype:
  - `Reflect.getMetadata(METHOD_METADATA, method)` → HTTP method (GET, POST, etc.)
  - `Reflect.getMetadata(PATH_METADATA, method)` → route path fragment
  - `Reflect.getMetadata('roles', method)` → custom guard metadata (best-effort)
  - `Reflect.getMetadata(INTERCEPTORS_METADATA, method)` → applied interceptors
  - `Reflect.getMetadata(GUARDS_METADATA, method)` → applied guards
  - `Reflect.getMetadata(HTTP_CODE_METADATA, method)` → default status code
  - `Reflect.getMetadata('swagger/apiOperation', method)` → Swagger metadata if present
  - `Reflect.getMetadata('swagger/apiResponse', method)` → response schemas
  - Parameter decorators via `Reflect.getMetadata(PARAMTYPES_METADATA, ...)` + `Reflect.getMetadata(ROUTE_ARGS_METADATA, ...)`

**5c. RouteRecord shape**

```typescript
export interface RouteRecord {
  id: string;                    // stable hash of method + fullPath
  method: HttpMethod;
  path: string;                  // full resolved path
  controllerName: string;
  controllerClass: string;       // class name
  moduleName: string;            // owning NestJS module name
  handlerName: string;           // method name on controller
  isFromExternalPackage: boolean;// true if module is from node_modules
  packageName?: string;          // e.g. "@nestjs/terminus"
  guards: string[];
  interceptors: string[];
  params: ParamRecord[];
  defaultStatusCode: number;
  swagger?: {
    summary?: string;
    description?: string;
    tags?: string[];
    responses?: Record<number, string>;
  };
  registeredAt: Date;
}

export interface ParamRecord {
  index: number;
  type: 'body' | 'param' | 'query' | 'headers' | 'ip' | 'host' | 'custom';
  name?: string;
  dataType?: string;  // from TypeScript type reflection (best-effort)
}
```

**5d. Detecting external packages**

```typescript
private isExternalPackage(instanceWrapper: InstanceWrapper): boolean {
  const filePath = instanceWrapper.metatype?.prototype?.constructor
    ? require.resolve(instanceWrapper.metatype)
    : null;
  return filePath?.includes('node_modules') ?? false;
}

private getPackageName(instanceWrapper: InstanceWrapper): string | undefined {
  // Walk up from filePath to nearest package.json, read "name"
}
```

**5e. Path normalization edge cases**

- Strip trailing slashes
- Normalize double slashes (`//api//users` → `/api/users`)
- Handle versioned routes: `Reflect.getMetadata(VERSION_METADATA, ...)` → prepend `/v{version}`
- Handle global prefix from `app.setGlobalPrefix(...)` — query `HttpAdapterHost` for the prefix
- Handle `forRoutes` exclusions in `MiddlewareConsumer` (best-effort, not always reflectable)

---

## 6. `EndpointsStore`

Simple in-memory singleton. Must survive across requests.

```typescript
@Injectable()
export class EndpointsStore {
  private routes: Map<string, RouteRecord> = new Map();
  private stats: Map<string, CircularBuffer<RequestStat>> = new Map();

  setRoutes(routes: RouteRecord[]) { ... }
  getRoutes(): RouteRecord[] { ... }
  recordRequest(routeId: string, stat: RequestStat) { ... }
  getStats(routeId?: string): AggregatedStat[] { ... }
  clear() { ... }
}

export interface RequestStat {
  timestamp: number;
  durationMs: number;
  statusCode: number;
  method: string;
  userAgent?: string;
  ip?: string;
}

export interface AggregatedStat {
  routeId: string;
  totalRequests: number;
  avgDurationMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  errorRate: number;       // % of 4xx + 5xx
  requestsPerMinute: number;
  lastCalledAt?: Date;
  statusCodeDistribution: Record<number, number>;
}
```

**CircularBuffer:** Implement a fixed-size ring buffer so memory is bounded regardless of request volume. Size controlled by `maxRequestHistory` config option.

---

## 7. `MetricsInterceptor`

```typescript
@Injectable()
export class MetricsInterceptor implements NestInterceptor {
  constructor(
    private readonly store: EndpointsStore,
    private readonly config: EndpointsConfig,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler) {
    if (!this.config.trackRequests) return next.handle();
    
    // Skip if the request is to the dashboard itself
    const request = context.switchToHttp().getRequest();
    if (request.path.startsWith(`/${this.config.path}`)) return next.handle();
    
    const start = Date.now();
    return next.handle().pipe(
      tap((response) => {
        const stat: RequestStat = {
          timestamp: start,
          durationMs: Date.now() - start,
          statusCode: context.switchToHttp().getResponse().statusCode,
          method: request.method,
          userAgent: request.headers['user-agent'],
          ip: request.ip,
        };
        // Match the request to a known RouteRecord by path + method
        const routeId = this.matchRoute(request.method, request.route?.path);
        if (routeId) this.store.recordRequest(routeId, stat);
      }),
      catchError((err) => {
        // Record error stats too
        ...
        throw err;
      })
    );
  }
}
```

**Registered as global interceptor** inside `EndpointsModule.forRoot` automatically, unless user opts out with `trackRequests: false`.

---

## 8. Dashboard & API

**8a. Routes served**

| Path | Description |
|---|---|
| `GET /_endpoints` | Serves the UI HTML (SPA shell) |
| `GET /_endpoints/static/*` | Serves bundled JS/CSS |
| `GET /_endpoints/api/routes` | All RouteRecord[] |
| `GET /_endpoints/api/routes/:id` | Single route + its stats |
| `GET /_endpoints/api/stats` | Global aggregated stats |
| `GET /_endpoints/api/stats/:routeId` | Per-route stats |
| `GET /_endpoints/api/meta` | App metadata (NestJS version, node version, uptime, config) |
| `DELETE /_endpoints/api/stats` | Clear request history |

**8b. `DashboardController`** — serves the UI as an embedded HTML string (no file system dependency in production). The entire React UI is compiled at build time and embedded as a base64 string in the dist output, then injected into an HTML template.

**8c. Basic auth middleware** — if `auth.enabled`, a custom middleware checks the `Authorization` header against bcrypt-hashed credentials. Applied only to routes under `/_endpoints`.

---

## 9. The UI (React SPA)

Built separately as a Vite + React app, output bundled into a single `dashboard.bundle.js` + `dashboard.bundle.css`, inlined into the library at build time.

**UI pages / sections:**

**Overview tab:**
- Total routes count, unique controllers, unique modules
- External-package routes vs own routes (donut chart)
- Top 5 slowest routes (bar chart, avg response time)
- Top 5 most-called routes (bar chart)
- Error rate overview (% 4xx, % 5xx globally)
- Uptime badge, NestJS version, Node version

**Routes tab:**
- Searchable, filterable table: filter by method (GET/POST/...), by module, by controller, by "external only", by path glob
- Each row: method badge (color-coded), full path, controller name, module name, package badge if external
- Click row → detail panel:
  - Full RouteRecord dump
  - Guards list, interceptors list
  - Params table (index, type, name, TypeScript type)
  - Swagger summary/description if available
  - Stat sparkline (last 100 requests, response time)

**Statistics tab:**
- Per-route table: avg, p50, p95, p99, req/min, error rate, last called
- Timeline chart: requests over time (last 60 min in 1-min buckets)
- Status code distribution (stacked bar or donut)

**Settings tab:**
- Show current active config
- Button to clear stats history

---

## 10. Edge cases & gotchas

**E1 — Versioned routes**
NestJS supports `@Version('1')` on controllers and handlers. Must read `VERSION_METADATA` and prefix the path with `/v1` (or the version URI format configured in the app's `VersioningOptions`). Three versioning types exist: URI, Header, Media Type — detect which is active via `HttpAdapterHost` and format accordingly.

**E2 — Global prefix**
`app.setGlobalPrefix('api')` is set imperatively, not in the module system. The scanner can detect this by querying the underlying Fastify/Express router. For Express: `app.get('_router')`. For Fastify: `app.getHttpServer()`. If detection fails, expose a `globalPrefix` option in `EndpointsConfig` as a fallback.

**E3 — Fastify vs Express**
The scanner itself doesn't depend on the HTTP adapter. But the dashboard controller must serve static files correctly. Use `HttpAdapterHost` to detect the adapter and serve accordingly. Route interception for metrics works the same way via NestJS interceptors.

**E4 — Third-party modules with private/unexported controllers**
`ModulesContainer` gives access to all registered modules. However, some libraries register controllers via `providers` instead of `controllers`. Also scan `providers` for instances whose class is decorated with `@Controller()`. Check via `Reflect.hasMetadata(CONTROLLER_PATH_METADATA, provider.metatype)`.

**E5 — WebSocket gateways**
`@WebSocketGateway()` does not produce HTTP routes. Detect via `Reflect.hasMetadata(GATEWAY_METADATA, ...)` and either skip them or display them separately in the UI as a "WS Gateways" section with their event handlers.

**E6 — GraphQL resolvers**
Similarly, `@Resolver()` from `@nestjs/graphql` does not produce REST routes. Detect and either skip or show separately. The `@Query()`, `@Mutation()`, `@Subscription()` decorators are worth showing in the UI as they're functionally equivalent to REST endpoints.

**E7 — The scanner's own routes**
The `DashboardController` routes (`/_endpoints/*`) must be excluded from the display — do not show internal package routes in the user's endpoint list. Filter by checking if the controller class name is from this package.

**E8 — Route conflicts / same path multiple methods**
Multiple handlers can share a path with different HTTP methods. The `id` must be `hash(method + path)`, not just `hash(path)`. Group them in the UI by path for readability.

**E9 — Dynamic modules re-loaded (hot module replacement)**
In dev mode with HMR, `onApplicationBootstrap` might re-run. The store's `setRoutes` should replace all routes atomically, preserving existing stats for routes whose `id` hasn't changed.

**E10 — `APP_INTERCEPTOR` circular dependency**
Registering `MetricsInterceptor` as `APP_INTERCEPTOR` inside `EndpointsModule` can cause circular dependency if the user's module also provides `APP_INTERCEPTOR`. Register it with a unique token and a custom `APP_INTERCEPTOR`-compatible factory, or use `onModuleInit` to programmatically add it via `ApplicationRef`.

**E11 — Route params in paths**
Express uses `:id`, Fastify uses `:id` too but also supports `{id}` syntax in newer versions. Normalize all to `:param` for display. Ensure the route matching in `MetricsInterceptor` uses `request.route.path` (the template, not the resolved path) to correctly match `/users/:id` to its `RouteRecord`.

**E12 — Path prefix collisions**
If the user already has a controller at `/_endpoints`, warn at startup via `Logger.warn()` rather than silently breaking. Make the dashboard path configurable.

**E13 — Monorepo / microservice setup**
In a NestJS microservice (TCP, MQTT, etc.) there is no `HttpAdapterHost`. Detect this and gracefully disable the HTTP dashboard, but still expose route metadata via a `getRoutes()` method on `EndpointsStore` for programmatic use.

**E14 — Memory usage in high-traffic apps**
The circular buffer caps per-route history. But if the app has 500 routes and `maxRequestHistory` is 1000, that's up to 500,000 stat objects in memory. Each `RequestStat` should be kept tiny (6 numeric fields + 2 short strings). Add a `memoryUsageBytes` estimate to the `/api/meta` endpoint so operators know the overhead.

---

## 11. Build pipeline

The package has two build targets:

**Target 1 — Library (`src/` → `dist/`)** via `tsc` + `tsconfig.build.json`. Outputs CommonJS + ESM dual package. Uses `peerDependencies` for `@nestjs/core`, `@nestjs/common`, `rxjs`, `reflect-metadata`.

**Target 2 — UI (`src/dashboard/ui/` → `dist/ui/`)** via Vite. Outputs `dashboard.bundle.js` + `dashboard.bundle.css`. A post-build script reads these files, base64-encodes them, and writes a `ui-bundle.ts` constant that is imported by `DashboardController`. This means the final NPM package has zero runtime dependency on Vite, Node FS, or any bundler.

**Build order:** UI → encode → library. Run via `npm run build` with a sequential script.

---

## 12. Testing plan

**Unit tests:**
- `RouteScannerService`: mock `ModulesContainer` with fake controllers, assert `RouteRecord[]` shape
- `EndpointsStore`: test circular buffer eviction, stats aggregation math (p95, p99)
- `MetricsInterceptor`: mock `ExecutionContext`, assert `recordRequest` is called with correct data, assert dashboard routes are skipped
- Path normalizer: table-driven tests covering versioning, global prefix, double slashes, trailing slashes

**Integration / e2e tests:**
- Spin up a real NestJS test app with 3-4 controllers
- Import `EndpointsModule.forRoot()`
- Assert `GET /_endpoints/api/routes` returns all expected routes
- Make requests to the test controllers, assert stats appear in `GET /_endpoints/api/stats`
- Test with `trackRequests: false` and assert no stats are recorded
- Test auth: assert `401` without credentials, `200` with correct credentials
- Test `exclude` pattern: assert matched routes don't appear

**External package simulation test:**
- Create a fake "third-party" module in `test/fixtures/` with its own controller
- Import it into the test app, assert its routes appear with `isFromExternalPackage: true`

---

## 13. `package.json` key fields

```json
{
  "name": "nest-endpoints",
  "version": "0.1.0",
  "main": "dist/index.js",
  "module": "dist/index.mjs",
  "types": "dist/index.d.ts",
  "exports": {
    ".": {
      "require": "./dist/index.js",
      "import": "./dist/index.mjs",
      "types": "./dist/index.d.ts"
    }
  },
  "peerDependencies": {
    "@nestjs/common": "^9.0.0 || ^10.0.0",
    "@nestjs/core": "^9.0.0 || ^10.0.0",
    "reflect-metadata": "^0.1.13 || ^0.2.0",
    "rxjs": "^7.0.0"
  },
  "dependencies": {
    "rxjs": "^7.8.0"
  },
  "devDependencies": {
    "@nestjs/testing": "...",
    "vite": "...",
    "react": "...",
    "react-dom": "..."
  }
}
```

---

## 14. Public API (what the user sees)

```typescript
// app.module.ts
import { EndpointsModule } from 'nest-endpoints';

@Module({
  imports: [
    EndpointsModule.forRoot({
      path: '_endpoints',
      trackRequests: true,
      auth: { enabled: true, username: 'admin', password: 'secret' },
      exclude: ['/health', '/metrics'],
    }),
  ],
})
export class AppModule {}
```

That's the entire integration surface. No decorators, no per-controller changes, no guards to wire up.

---

## 15. Implementation order for the agent

1. Scaffold the package with `package.json`, `tsconfig.json`, empty `src/`
2. Implement `endpoints.config.ts` (types + defaults)
3. Implement `EndpointsStore` + `store.types.ts` + `CircularBuffer`
4. Implement `RouteScannerService` (core reflection logic)
5. Implement `MetricsInterceptor`
6. Implement `MetricsService` (aggregation over raw stats)
7. Implement `EndpointsModule.forRoot()` wiring
8. Implement `api.controller.ts` (JSON endpoints)
9. Implement `DashboardController` (static HTML shell, embedded bundle placeholder)
10. Build the React UI (can be done in parallel with 1–9)
11. Wire UI bundle into `DashboardController`
12. Write unit tests
13. Write e2e tests
14. Write `README.md` with full usage docs
15. Publish to NPM with `npm publish --access public`