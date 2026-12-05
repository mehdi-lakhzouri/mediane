import {
  type ArgumentsHost,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import type { Request } from 'express';
import { AppMetrics } from '../../../infrastructure/observability/app-metrics';
import { markSecurityEventReported } from '../../../infrastructure/security-events/request-security-event';
import { SecurityLogger } from '../../../infrastructure/security-events/security-logger';
import { MemorySecurityEventSink } from '../../../infrastructure/security-events/testing';
import { CsrfValidationError } from '../../../modules/security/presentation/csrf.errors';
import { AllExceptionsFilter } from './all-exceptions.filter';

const USER_ID = '0192a5c4-0000-7000-8000-000000000001';

function call(filter: AllExceptionsFilter, exception: unknown, req: object) {
  const res = {
    headersSent: false,
    setHeader: jest.fn(),
    status: jest.fn().mockReturnThis(),
    json: jest.fn(),
  };
  const host = {
    getType: () => 'http',
    switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }),
  } as unknown as ArgumentsHost;
  filter.catch(exception, host);
  return res;
}

function request(overrides: object = {}) {
  return {
    id: 'req-filter-0001',
    ip: '198.51.100.20',
    method: 'GET',
    baseUrl: '',
    route: { path: '/api/v1/admin/users/:userId' },
    originalUrl: '/api/v1/admin/users/0192a5c4?email=jane@example.com',
    headers: { authorization: 'Bearer secret-token', cookie: 'sid=abc' },
    user: { userId: USER_ID, sessionId: 'sess', role: 'DRIVER' },
    ...overrides,
  };
}

describe('AllExceptionsFilter security events', () => {
  let sink: MemorySecurityEventSink;
  let filter: AllExceptionsFilter;

  beforeEach(() => {
    const metrics = new AppMetrics();
    sink = new MemorySecurityEventSink();
    filter = new AllExceptionsFilter(
      metrics,
      new SecurityLogger(sink, metrics),
    );
  });

  it('reports a 403 with the route template and the principal id only', () => {
    const res = call(filter, new ForbiddenException(), request());
    expect(res.status).toHaveBeenCalledWith(403);
    expect(sink.records).toEqual([
      expect.objectContaining({
        event: expect.objectContaining({
          action: 'http.access_denied',
          category: 'access',
          reason: 'forbidden',
        }),
        request_id: 'req-filter-0001',
        source: { ip: '198.51.100.20' },
        actor: { type: 'USER', id: USER_ID },
        http: {
          method: 'GET',
          route: '/api/v1/admin/users/:userId',
          status: 403,
        },
      }),
    ]);
    for (const leaked of [
      'jane',
      'secret-token',
      'sid=abc',
      'DRIVER',
      'sess',
    ]) {
      expect(sink.lines[0]).not.toContain(leaked);
    }
  });

  it('tells CSRF rejections apart', () => {
    call(filter, new CsrfValidationError(), request({ method: 'POST' }));
    expect(sink.records[0].event).toMatchObject({
      action: 'http.csrf_rejected',
      severity: 'medium',
      reason: 'csrf_validation_failed',
    });
  });

  it('reports a 429 as rate_limited, anonymous when signed out', () => {
    call(filter, new ThrottlerException(), request({ user: undefined }));
    expect(sink.records[0]).toMatchObject({
      event: { action: 'http.rate_limited' },
      actor: { type: 'ANONYMOUS' },
      http: { status: 429 },
    });
  });

  it('does not report again what a guard already reported', () => {
    const req = request();
    markSecurityEventReported(req as unknown as Request);
    call(filter, new ThrottlerException(), req);
    expect(sink.lines).toHaveLength(0);
  });

  it('ignores ordinary errors', () => {
    call(filter, new NotFoundException(), request());
    expect(sink.lines).toHaveLength(0);
  });

  it('leaves unmatched routes out instead of writing the URL', () => {
    call(filter, new ForbiddenException(), request({ route: undefined }));
    expect(sink.records[0].http).toEqual({ method: 'GET', status: 403 });
  });
});
