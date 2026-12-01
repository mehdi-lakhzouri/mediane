import { EventEmitter } from 'node:events';
import type { Request, Response } from 'express';
import { AppMetrics } from './app-metrics';
import {
  channelOf,
  httpMetricsMiddleware,
  routeOf,
} from './http-metrics.middleware';

function request(
  path: string,
  extra: Partial<Request> & { authorization?: string } = {},
): Request {
  const { authorization, ...rest } = extra;
  return {
    path,
    method: 'GET',
    baseUrl: '',
    headers: authorization ? { authorization } : {},
    ...rest,
  } as unknown as Request;
}

describe('channelOf', () => {
  it.each([
    ['/api/v1/device/events', undefined, 'device'],
    ['/api/v1/device/ai/events', undefined, 'device'],
    ['/api/v1/auth/mobile/login', undefined, 'mobile'],
    ['/api/v1/mobile/bootstrap', undefined, 'mobile'],
    ['/api/v1/profile', 'Bearer abc', 'mobile'],
    ['/api/v1/profile', undefined, 'web'],
    ['/api/v1/devices-and-more', undefined, 'web'],
    ['/favicon.ico', undefined, 'internal'],
  ])('%s (auth: %s) is %s', (path, authorization, channel) => {
    expect(channelOf(request(path, { authorization }))).toBe(channel);
  });
});

describe('routeOf', () => {
  it('uses the route template, never the concrete path', () => {
    const req = request('/api/v1/admin/devices/0192', {
      route: { path: '/api/v1/admin/devices/:id' },
    } as Partial<Request>);
    expect(routeOf(req)).toBe('/api/v1/admin/devices/:id');
  });

  it('groups requests that matched no route', () => {
    expect(routeOf(request('/api/v1/../../etc/passwd'))).toBe('unmatched');
    const fallback = request('/api/v1/nope', {
      route: { path: '/api{/*splat}' },
    } as Partial<Request>);
    expect(routeOf(fallback)).toBe('unmatched');
  });
});

describe('httpMetricsMiddleware', () => {
  it('counts the request, its duration and tracked errors on finish', async () => {
    const metrics = new AppMetrics();
    const res = Object.assign(new EventEmitter(), {
      statusCode: 429,
    }) as unknown as Response;
    const req = request('/api/v1/auth/login', {
      method: 'POST',
      route: { path: '/api/v1/auth/login' },
    } as Partial<Request>);
    const next = jest.fn();

    httpMetricsMiddleware(metrics)(req, res, next);
    expect(next).toHaveBeenCalled();
    (res as unknown as EventEmitter).emit('finish');

    const requests = await metrics.httpRequests.get();
    expect(requests.values).toEqual([
      {
        value: 1,
        labels: {
          method: 'POST',
          route: '/api/v1/auth/login',
          status: '429',
          channel: 'web',
        },
      },
    ]);
    const errors = await metrics.httpErrors.get();
    expect(errors.values[0]).toMatchObject({
      value: 1,
      labels: { status: '429' },
    });
  });
});
