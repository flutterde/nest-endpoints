export interface EndpointsAuthConfig {
  enabled: boolean;
  username: string;
  password: string;
}

export interface EndpointsUiConfig {
  enabled?: boolean;
  theme?: 'light' | 'dark' | 'auto';
}

export interface EndpointsConfig {
  path?: string;
  auth?: Partial<EndpointsAuthConfig>;
  exclude?: string[];
  trackRequests?: boolean;
  maxRequestHistory?: number;
  globalPrefix?: string;
  ui?: EndpointsUiConfig;
}

export interface ResolvedEndpointsConfig {
  path: string;
  auth: EndpointsAuthConfig;
  exclude: string[];
  trackRequests: boolean;
  maxRequestHistory: number;
  globalPrefix?: string;
  ui: Required<EndpointsUiConfig>;
}

export const DEFAULT_CONFIG: ResolvedEndpointsConfig = {
  path: '_endpoints',
  auth: { enabled: false, username: '', password: '' },
  exclude: [],
  trackRequests: true,
  maxRequestHistory: 1000,
  ui: { enabled: true, theme: 'auto' }
};

export function resolveEndpointsConfig(
  config: EndpointsConfig = {},
): ResolvedEndpointsConfig {
  const cleanedPath = cleanSegment(config.path);
  const cleanedGlobalPrefix = cleanSegment(config.globalPrefix);

  return {
    path: cleanedPath || DEFAULT_CONFIG.path,
    auth: {
      enabled: config.auth?.enabled ?? DEFAULT_CONFIG.auth.enabled,
      username: config.auth?.username ?? DEFAULT_CONFIG.auth.username,
      password: config.auth?.password ?? DEFAULT_CONFIG.auth.password
    },
    exclude: [...(config.exclude ?? DEFAULT_CONFIG.exclude)],
    trackRequests: config.trackRequests ?? DEFAULT_CONFIG.trackRequests,
    maxRequestHistory: Math.max(
      1,
      config.maxRequestHistory ?? DEFAULT_CONFIG.maxRequestHistory,
    ),
    globalPrefix: cleanedGlobalPrefix || undefined,
    ui: {
      enabled: config.ui?.enabled ?? DEFAULT_CONFIG.ui.enabled,
      theme: config.ui?.theme ?? DEFAULT_CONFIG.ui.theme
    }
  };
}

function cleanSegment(segment?: string): string {
  return (segment ?? '').replace(/^\/+|\/+$/g, '');
}
