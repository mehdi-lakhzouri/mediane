import type { NextFunction, Request, Response } from 'express';
import { API_BASE_PATH } from '../../config/api.constants';
import type { AppMetrics, RequestChannel } from './app-metrics';

const DEVICE_PREFIX = `${API_BASE_PATH}/device`;
const MOBILE_PREFIXES = [
  `${API_BASE_PATH}/mobile`,
  `${API_BASE_PATH}/auth/mobile`,
];
const TRACKED_ERRORS = new Set([401, 403, 429]);

/**
 * Who is calling, from the request shape alone: signed cabin units use
 * /device routes, the driver app uses Bearer tokens (or its own sign-in
 * routes), and the web console uses cookies.
 */
export function channelOf(req: Request): RequestChannel {
  const path = req.path;
  if (path === DEVICE_PREFIX || path.startsWith(`${DEVICE_PREFIX}/`)) {
    return 'device';
  }
  if (
    MOBILE_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`)) ||
    req.headers.authorization?.startsWith('Bearer ')
  ) {
    return 'mobile';
  }
  return path.startsWith(API_BASE_PATH) ? 'web' : 'internal';
}

/**
 * The route template (`/api/v1/admin/devices/:id`), never the concrete URL:
 * ids in paths would create one time series per resource. Requests that
 * matched no route are grouped together.
 */
export function routeOf(req: Request): string {
  const route: unknown = req.route;
  if (route && typeof route === 'object' && 'path' in route) {
    const { path } = route;
    // Catch-all routes (`/api{/*splat}`) answer requests nothing else matched.
    if (typeof path === 'string' && !path.includes('*')) {
      return `${req.baseUrl}${path}`;
    }
  }
  return 'unmatched';
}

export function httpMetricsMiddleware(metrics: AppMetrics) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const startedAt = process.hrtime.bigint();
    res.once('finish', () => {
      const seconds = Number(process.hrtime.bigint() - startedAt) / 1e9;
      const route = routeOf(req);
      const channel = channelOf(req);
      const status = res.statusCode;
      metrics.httpRequests.inc({
        method: req.method,
        route,
        status: String(status),
        channel,
      });
      metrics.httpDuration.observe(
        { method: req.method, route, channel },
        seconds,
      );
      if (TRACKED_ERRORS.has(status) || status >= 500) {
        metrics.httpErrors.inc({ status: String(status), route, channel });
      }
    });
    next();
  };
}
