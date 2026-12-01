import { AppMetrics } from '../../../infrastructure/observability/app-metrics';
import { AuditAction } from '../domain/audit-action';
import type { AuditLogRepository } from '../domain/audit-log.repository';
import { AuditService } from './audit.service';

describe('AuditService security metrics', () => {
  let metrics: AppMetrics;
  let service: AuditService;
  let append: jest.Mock;

  beforeEach(() => {
    metrics = new AppMetrics();
    append = jest.fn().mockResolvedValue(undefined);
    service = new AuditService(
      { append } as unknown as AuditLogRepository,
      metrics,
    );
  });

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
});
