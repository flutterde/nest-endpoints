const METHOD_COLORS: Record<string, string> = {
  GET: '#0ea5e9',
  POST: '#22c55e',
  PUT: '#f59e0b',
  PATCH: '#f97316',
  DELETE: '#ef4444',
  OPTIONS: '#8b5cf6',
  HEAD: '#6366f1',
  ALL: '#64748b'
};

export function getMethodColor(method: string): string {
  return METHOD_COLORS[method.toUpperCase()] ?? '#475569';
}
