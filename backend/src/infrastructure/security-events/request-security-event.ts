import type { Request } from 'express';
import { getRequestId } from '../../common/http/request-context';
import { routeOf } from '../observability/http-metrics.middleware';
import {
  REQUEST_SECURITY_EVENTS,
  type RequestSecurityAction,
  type SecurityEventInput,
  type SecurityOutcome,
} from './security-event';

/** Requests whose security event is already written (no double emission). */
const reported = new WeakSet<Request>();

export function markSecurityEventReported(req: Request): void {
  reported.add(req);
}

export function isSecurityEventReported(req: Request): boolean {
  return reported.has(req);
}

/**
 * A catalogued edge event for `req`: request id, client address, the route
 * template (never the URL, which may carry ids or query values) and the
 * authenticated principal's opaque id, if any. Nothing from the body or the
 * headers is read.
 */
export function requestSecurityEvent(
  req: Request,
  action: RequestSecurityAction,
  extra: Pick<SecurityEventInput, 'reason' | 'device' | 'target' | 'data'> & {
    status?: number;
    /** Edge events are refusals; privacy events may also succeed. */
    outcome?: SecurityOutcome;
  } = {},
): SecurityEventInput {
  const { category, severity } = REQUEST_SECURITY_EVENTS[action];
  const route = routeOf(req);
  const outcome = extra.outcome ?? 'failure';
  return {
    action,
    category,
    // A failed access is never below `low`, whatever the catalog default.
    severity: outcome === 'failure' && severity === 'info' ? 'low' : severity,
    outcome,
    reason: extra.reason,
    target: extra.target,
    data: extra.data,
    requestId: getRequestId(req),
    sourceIp: req.ip,
    actor: actorOf(req),
    device: extra.device,
    http: {
      method: req.method,
      route: route === 'unmatched' ? undefined : route,
      status: extra.status,
    },
  };
}

function actorOf(req: Request): SecurityEventInput['actor'] {
  const user: unknown = (req as { user?: unknown }).user;
  if (user && typeof user === 'object' && 'userId' in user) {
    return { type: 'USER', id: String(user.userId) };
  }
  const device: unknown = (req as { device?: unknown }).device;
  if (device && typeof device === 'object' && 'id' in device) {
    return { type: 'DEVICE', id: String(device.id) };
  }
  return { type: 'ANONYMOUS' };
}
