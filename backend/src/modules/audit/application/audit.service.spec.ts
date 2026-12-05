import type { UnitOfWork } from '../../../common/application/unit-of-work';
import { AppMetrics } from '../../../infrastructure/observability/app-metrics';
import { SecurityLogger } from '../../../infrastructure/security-events/security-logger';
import { MemorySecurityEventSink } from '../../../infrastructure/security-events/testing';
import { AuditAction } from '../domain/audit-action';
import type { AuditLogRepository } from '../domain/audit-log.repository';
import { AuditService } from './audit.service';

describe('AuditService security metrics', () => {
  let metrics: AppMetrics;
  let service: AuditService;
  let append: jest.Mock;
  let sink: MemorySecurityEventSink;
  /** Callbacks waiting for the (fake) transaction to commit. */
  let pending: Array<() => void>;

  beforeEach(() => {
    metrics = new AppMetrics();
    append = jest.fn().mockResolvedValue(undefined);
    sink = new MemorySecurityEventSink();
    pending = [];
    const unitOfWork = {
      afterCommit: (callback: () => void) => pending.push(callback),
    } as unknown as UnitOfWork;
    service = new AuditService(
      { append } as unknown as AuditLogRepository,
      metrics,
      unitOfWork,
      new SecurityLogger(sink, metrics),
    );
  });

  const commit = () => pending.splice(0).forEach((callback) => callback());

  it('counts sign-ins by outcome, reason and channel', async () => {
    await service.record({
      action: AuditAction.LOGIN_SUCCEEDED,
      actor: { type: 'USER', userId: 'u1' },
      metadata: { sessionId: 's1', channel: 'MOBILE' },
    });
    await service.record({
      action: AuditAction.LOGIN_FAILED,
      outcome: 'FAILURE',
      actor: { type: 'USER', userId: null },
      metadata: { reason: 'INVALID_PASSWORD' },
    });

    const { values } = await metrics.loginAttempts.get();
    expect(values).toEqual(
      expect.arrayContaining([
        {
          value: 1,
          labels: { outcome: 'success', reason: 'none', channel: 'mobile' },
        },
        {
          value: 1,
          labels: {
            outcome: 'failure',
            reason: 'invalid_password',
            channel: 'unknown',
          },
        },
      ]),
    );
  });

  it('counts MFA failures and refresh-token reuse', async () => {
    await service.record({
      action: AuditAction.MFA_VERIFICATION_FAILED,
      outcome: 'FAILURE',
      actor: { type: 'USER', userId: 'u1' },
      metadata: { purpose: 'LOGIN' },
    });
    await service.record({
      action: AuditAction.REFRESH_TOKEN_REUSE_DETECTED,
      outcome: 'FAILURE',
      actor: { type: 'SYSTEM' },
      metadata: { userId: 'u1' },
    });

    expect((await metrics.mfaFailures.get()).values).toEqual([
      { value: 1, labels: { purpose: 'login' } },
    ]);
    expect((await metrics.refreshTokenReuse.get()).values[0].value).toBe(1);
  });

  it('never turns free-form metadata into a label', async () => {
    await service.record({
      action: AuditAction.LOGIN_FAILED,
      outcome: 'FAILURE',
      actor: { type: 'USER', userId: null },
      metadata: { reason: 'someone@example.com' },
    });
    const { values } = await metrics.loginAttempts.get();
    expect(values[0].labels.reason).toBe('unknown');
  });

  it('does not count an event whose audit row could not be written', async () => {
    append.mockRejectedValueOnce(new Error('database down'));
    await expect(
      service.record({
        action: AuditAction.REFRESH_TOKEN_REUSE_DETECTED,
        actor: { type: 'SYSTEM' },
      }),
    ).rejects.toThrow('database down');
    expect((await metrics.refreshTokenReuse.get()).values[0].value).toBe(0);
  });

  describe('security log', () => {
    const USER_ID = '0192a5c4-0000-7000-8000-000000000001';

    it('writes a failure at once, even if the transaction then rolls back', async () => {
      await service.record({
        action: AuditAction.LOGIN_FAILED,
        outcome: 'FAILURE',
        actor: { type: 'USER', userId: USER_ID },
        client: {
          requestId: 'req-12345678',
          ipAddress: '::ffff:203.0.113.7',
          userAgent: 'Mozilla/5.0',
        },
        metadata: { reason: 'INVALID_PASSWORD', channel: 'WEB' },
      });
      pending.splice(0); // Rollback: nothing pending to drop.
      expect(sink.records).toEqual([
        {
          schema: 'mediane.security/1',
          '@timestamp': expect.any(String),
          service: 'mediane-api',
          event: {
            action: 'security.login_failed',
            category: 'security',
            outcome: 'failure',
            severity: 'low',
            reason: 'invalid_password',
          },
          request_id: 'req-12345678',
          source: { ip: '203.0.113.7' },
          actor: { type: 'USER', id: USER_ID },
          channel: 'web',
        },
      ]);
    });

    it('writes a success only once the transaction commits', async () => {
      await service.record({
        action: AuditAction.MFA_ENABLED,
        actor: { type: 'USER', userId: USER_ID },
      });
      expect(sink.lines).toHaveLength(0);
      commit();
      expect(sink.records[0].event).toMatchObject({
        action: 'security.mfa_enabled',
        outcome: 'success',
      });
    });

    it('writes a failure even when the audit row cannot be written', async () => {
      append.mockRejectedValueOnce(new Error('database down'));
      await expect(
        service.record({
          action: AuditAction.MFA_VERIFICATION_FAILED,
          outcome: 'FAILURE',
          actor: { type: 'USER', userId: USER_ID },
        }),
      ).rejects.toThrow('database down');
      expect(sink.records[0].event).toMatchObject({
        action: 'security.mfa_verification_failed',
        outcome: 'failure',
      });
    });

    it('writes nothing for a rolled-back transaction', async () => {
      await service.record({
        action: AuditAction.DEVICE_REVOKED,
        actor: { type: 'USER', userId: USER_ID },
      });
      pending.splice(0); // Rollback: the callbacks are dropped.
      expect(sink.lines).toHaveLength(0);
    });

    it('writes no success when the audit row itself failed', async () => {
      append.mockRejectedValueOnce(new Error('database down'));
      await expect(
        service.record({
          action: AuditAction.MFA_DISABLED,
          actor: { type: 'USER', userId: USER_ID },
        }),
      ).rejects.toThrow('database down');
      commit();
      expect(sink.lines).toHaveLength(0);
    });

    it('keeps names, e-mails, serials and medical metadata out of the line', async () => {
      await service.record({
        action: AuditAction.INCIDENT_OPENED,
        actor: { type: 'SYSTEM' },
        target: { type: 'INCIDENT', id: USER_ID },
        client: {
          requestId: 'req-12345678',
          ipAddress: '198.51.100.4',
          userAgent: 'CabinGuard/1.2.0 (driver: Jane Doe)',
        },
        metadata: {
          email: 'jane.doe@example.com',
          serialNumber: 'CG-UNIT-0042',
          heartRate: 182,
          location: { lat: 36.8065, lng: 10.1815 },
          reason: 'Patient jane.doe@example.com collapsed',
        },
      });
      commit();
      const [line] = sink.lines;
      for (const secret of [
        'jane',
        'Jane',
        'example.com',
        'CG-UNIT',
        '182',
        '36.8',
        '10.18',
        'Mozilla',
        'CabinGuard/',
        'collapsed',
      ]) {
        expect(line).not.toContain(secret);
      }
      expect(sink.records[0].event.reason).toBe('unspecified');
    });

    it('does not touch the unit of work while the log is disabled', async () => {
      const afterCommit = jest.fn();
      const disabled = new AuditService(
        { append } as unknown as AuditLogRepository,
        metrics,
        { afterCommit } as unknown as UnitOfWork,
        new SecurityLogger(null, metrics),
      );
      await disabled.record({
        action: AuditAction.LOGIN_SUCCEEDED,
        actor: { type: 'USER', userId: USER_ID },
      });
      expect(afterCommit).not.toHaveBeenCalled();
      expect(append).toHaveBeenCalledTimes(1);
    });
  });
});
