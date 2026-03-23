import { useEffect, useState } from 'react';

type RouteRecord = {
  id: string;
  method: string;
  path: string;
  controllerClass: string;
  moduleName: string;
  packageName?: string;
  isFromExternalPackage: boolean;
};

type AggregatedStat = {
  routeId: string;
  totalRequests: number;
  avgDurationMs: number;
  p95Ms: number;
  errorRate: number;
};

type MetaResponse = {
  nodeVersion?: string;
  uptimeSeconds?: number;
  overview?: {
    totalRoutes?: number;
    uniqueControllers?: number;
    uniqueModules?: number;
    externalRoutes?: number;
    ownRoutes?: number;
  };
};

declare global {
  interface Window {
    __NEST_ENDPOINTS_CONFIG__?: {
      basePath?: string;
    };
  }
}

const METHOD_COLORS: Record<string, string> = {
  GET: '#0ea5e9',
  POST: '#16a34a',
  PUT: '#f59e0b',
  PATCH: '#ea580c',
  DELETE: '#dc2626',
  HEAD: '#6366f1',
  OPTIONS: '#8b5cf6',
  ALL: '#64748b'
};

export function App() {
  const basePath = window.__NEST_ENDPOINTS_CONFIG__?.basePath ?? '/_endpoints';
  const [routes, setRoutes] = useState<RouteRecord[]>([]);
  const [stats, setStats] = useState<AggregatedStat[]>([]);
  const [meta, setMeta] = useState<MetaResponse | null>(null);
  const [filter, setFilter] = useState('');
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);

  useEffect(() => {
    void Promise.all([
      fetchJson<RouteRecord[]>(`${basePath}/api/routes`),
      fetchJson<AggregatedStat[]>(`${basePath}/api/stats`),
      fetchJson<MetaResponse>(`${basePath}/api/meta`)
    ]).then(([routeData, statData, metaData]) => {
      setRoutes(routeData);
      setStats(statData);
      setMeta(metaData);
    });
  }, [basePath]);

  const filteredRoutes = routes.filter((route) => {
    const haystack = [route.method, route.path, route.controllerClass, route.moduleName]
      .join(' ')
      .toLowerCase();

    return haystack.includes(filter.toLowerCase());
  });
  const selectedRoute = routes.find((route) => route.id === selectedRouteId);
  const selectedStat = stats.find((stat) => stat.routeId === selectedRouteId);

  return (
    <main className="page">
      <section className="hero">
        <div>
          <span className="eyebrow">Nest Endpoints</span>
          <h1>Runtime endpoint mapping that ships with telemetry.</h1>
          <p>
            Route discovery, package ownership, and live request stats in one
            embedded dashboard.
          </p>
        </div>
        <div className="heroCard">
          <span className="label">Node</span>
          <strong>{meta?.nodeVersion ?? 'unknown'}</strong>
          <span className="muted">
            Uptime {Math.round((meta?.uptimeSeconds ?? 0) / 60)} minutes
          </span>
        </div>
      </section>

      <section className="statGrid">
        <StatCard label="Routes" value={meta?.overview?.totalRoutes ?? routes.length} />
        <StatCard label="Controllers" value={meta?.overview?.uniqueControllers ?? 0} />
        <StatCard label="Modules" value={meta?.overview?.uniqueModules ?? 0} />
        <StatCard label="External" value={meta?.overview?.externalRoutes ?? 0} />
      </section>

      <section className="panel">
        <div className="panelHeader">
          <div>
            <h2>Routes</h2>
            <p>Search by path, method, controller, or module.</p>
          </div>
          <input
            aria-label="Search routes"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            placeholder="Search routes..."
          />
        </div>

        <div className="tableWrap">
          <table>
            <thead>
              <tr>
                <th>Method</th>
                <th>Path</th>
                <th>Controller</th>
                <th>Module</th>
                <th>Avg ms</th>
                <th>Calls</th>
              </tr>
            </thead>
            <tbody>
              {filteredRoutes.map((route) => {
                const stat = stats.find((entry) => entry.routeId === route.id);

                return (
                  <tr
                    key={route.id}
                    onClick={() => setSelectedRouteId(route.id)}
                    className={selectedRouteId === route.id ? 'isSelected' : undefined}
                  >
                    <td>
                      <span
                        className="methodBadge"
                        style={{
                          background:
                            METHOD_COLORS[route.method.toUpperCase()] ?? '#475569'
                        }}
                      >
                        {route.method}
                      </span>
                    </td>
                    <td>{route.path}</td>
                    <td>{route.controllerClass}</td>
                    <td>{route.moduleName}</td>
                    <td>{stat?.avgDurationMs.toFixed(1) ?? '0.0'}</td>
                    <td>{stat?.totalRequests ?? 0}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="detailGrid">
        <article className="panel">
          <h2>Selected route</h2>
          <pre>{selectedRoute ? JSON.stringify(selectedRoute, null, 2) : 'Select a route.'}</pre>
        </article>
        <article className="panel">
          <h2>Selected stats</h2>
          <pre>{selectedStat ? JSON.stringify(selectedStat, null, 2) : 'No stats yet.'}</pre>
        </article>
      </section>
    </main>
  );
}

function StatCard({ label, value }: { label: string; value: number }) {
  return (
    <article className="card">
      <span className="label">{label}</span>
      <strong>{value}</strong>
    </article>
  );
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`Failed to fetch ${url}: ${response.status}`);
  }

  return (await response.json()) as T;
}
