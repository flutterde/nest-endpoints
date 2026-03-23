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
  errorRate: number;
  requestsPerMinute: number;
  lastCalledAt?: Date;
  statusCodeDistribution: Record<number, number>;
}
