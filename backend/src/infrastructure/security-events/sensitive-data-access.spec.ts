import type { CallHandler, ExecutionContext } from '@nestjs/common';
import { NotFoundException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { firstValueFrom, of, throwError } from 'rxjs';
import { AppError, ErrorKind } from '../../common/errors';
import { AppMetrics } from '../observability/app-metrics';
import { isSecurityEventReported } from './request-security-event';
import { SecurityLogger } from './security-logger';
import {
  SensitiveDataAccess,
  SensitiveDataAccessInterceptor,
  type SensitiveDataAccessOptions,
} from './sensitive-data-access';
import { MemorySecurityEventSink } from './testing';

const USER_ID = '0192a5c4-0000-7000-8000-000000000001';
const INCIDENT_ID = '0192a5c4-0000-7000-8000-0000000000c1';

class IncidentNotFound extends AppError {
  readonly kind = ErrorKind.NOT_FOUND;
  constructor() {
    super('INCIDENT_NOT_FOUND', 'Incident not found.');
  }
}

function handlerWith(options?: SensitiveDataAccessOptions) {
  const handler = () => undefined;
  if (options)
    SensitiveDataAccess(options)(handler, 'h', {
      value: handler,
    });
  return handler;
}

function setup(options?: SensitiveDataAccessOptions, enabled = true) {
  const metrics = new AppMetrics();
  const sink = new MemorySecurityEventSink();
  const interceptor = new SensitiveDataAccessInterceptor(
    new Reflector(),
    new SecurityLogger(enabled ? sink : null, metrics),
  );
  const req = {
    id: 'req-privacy-0001',
    ip: '192.0.2.44',
    method: 'GET',
    baseUrl: '',
    route: { path: '/api/v1/safety/incidents/:incidentId' },
    params: { incidentId: INCIDENT_ID },
    query: { search: 'jane@example.com' },
    headers: { authorization: 'Bearer abc.def' },
    user: { userId: USER_ID },
  };
  const handler = handlerWith(options);
  const context = {
    getType: () => 'http',
    getHandler: () => handler,
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;
  const run = (result: CallHandler['handle']) =>
    firstValueFrom(interceptor.intercept(context, { handle: result }));
  return { sink, req, run };
}

const READ_INCIDENT: SensitiveDataAccessOptions = {
  action: 'privacy.medical_data_read',
  category: 'incident',
  scope: 'self',
  target: { param: 'incidentId', type: 'INCIDENT' },
};

describe('SensitiveDataAccessInterceptor', () => {
  it('writes a successful read after the handler returned, with the record id', async () => {
    const { sink, run } = setup(READ_INCIDENT);
    await run(() =>
      of({ id: INCIDENT_ID, latitude: 36.8, vitals: { hr: 182 } }),
    );
    expect(sink.records).toEqual([
      expect.objectContaining({
        event: {
          action: 'privacy.medical_data_read',
          category: 'privacy',
          outcome: 'success',
          severity: 'info',
        },
        actor: { type: 'USER', id: USER_ID },
        target: { type: 'INCIDENT', id: INCIDENT_ID },
        data: { category: 'incident', scope: 'self' },
        http: { method: 'GET', route: '/api/v1/safety/incidents/:incidentId' },
      }),
    ]);
    for (const leaked of ['36.8', '182', 'jane', 'Bearer', 'vitals']) {
      expect(sink.lines[0]).not.toContain(leaked);
    }
  });

  it('counts the rows of a list, never their content', async () => {
    const { sink, run } = setup({
      action: 'privacy.medical_data_read',
      category: 'medical_event',
      scope: 'admin',
    });
    await run(() => of({ data: [{ a: 1 }, { a: 2 }, { a: 3 }], meta: {} }));
    expect(sink.records[0].data).toEqual({
      category: 'medical_event',
      scope: 'admin',
      count: 3,
    });
  });

  it('writes a failed attempt (404 on a foreign id) and marks the request', async () => {
    const { sink, req, run } = setup(READ_INCIDENT);
    await expect(
      run(() => throwError(() => new IncidentNotFound())),
    ).rejects.toThrow();
    expect(sink.records[0]).toMatchObject({
      event: {
        action: 'privacy.medical_data_read',
        outcome: 'failure',
        severity: 'low',
        reason: 'incident_not_found',
      },
      http: { status: 404 },
    });
    expect(isSecurityEventReported(req as unknown as Request)).toBe(true);
  });

  it('maps framework errors to their generic code', async () => {
    const { sink, run } = setup(READ_INCIDENT);
    await expect(
      run(() => throwError(() => new NotFoundException())),
    ).rejects.toThrow();
    expect(sink.records[0].event.reason).toBe('not_found');
  });

  it('ignores routes without the decorator', async () => {
    const { sink, run } = setup();
    await run(() => of([1, 2]));
    expect(sink.lines).toHaveLength(0);
  });

  it('does nothing while the security log is disabled', async () => {
    const { sink, run } = setup(READ_INCIDENT, false);
    await run(() => of([1]));
    expect(sink.lines).toHaveLength(0);
  });
});
