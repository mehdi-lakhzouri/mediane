import {
  normalizeReason,
  REQUEST_SECURITY_EVENTS,
  type SecurityEventInput,
  toSecurityEventRecord,
} from './security-event';

const NOW = new Date('2026-12-03T10:00:00.000Z');
const ID = '0192a5c4-0000-7000-8000-000000000001';

const base: SecurityEventInput = {
  action: 'iot.auth_failed',
  category: 'iot',
  severity: 'medium',
  outcome: 'failure',
};

describe('toSecurityEventRecord', () => {
  it('writes the versioned envelope', () => {
    expect(toSecurityEventRecord(base, NOW)).toEqual({
      schema: 'mediane.security/1',
      '@timestamp': '2026-12-03T10:00:00.000Z',
      service: 'mediane-api',
      event: {
        action: 'iot.auth_failed',
        category: 'iot',
        outcome: 'failure',
        severity: 'medium',
      },
    });
  });

  it('keeps every whitelisted field when valid', () => {
    const record = toSecurityEventRecord(
      {
        ...base,
        reason: 'INVALID_SIGNATURE',
        requestId: 'a1b2c3d4-req',
        sourceIp: '::ffff:192.0.2.10',
        actor: { type: 'USER', id: ID.toUpperCase() },
        target: { type: 'DEVICE', id: ID },
        device: { id: ID, credential: 'CAR' },
        http: {
          method: 'post',
          route: '/api/v1/device/car/status',
          status: 401,
        },
        channel: 'MOBILE',
      },
      NOW,
    );
    expect(record).toMatchObject({
      event: { reason: 'invalid_signature' },
      request_id: 'a1b2c3d4-req',
      source: { ip: '192.0.2.10' },
      actor: { type: 'USER', id: ID },
      target: { type: 'DEVICE', id: ID },
      device: { id: ID, credential: 'CAR' },
      http: { method: 'POST', route: '/api/v1/device/car/status', status: 401 },
      channel: 'mobile',
    });
  });

  it('never copies a field that is not on the whitelist', () => {
    const input = {
      ...base,
      payload: { heartRate: 180 },
      signature: 'deadbeef',
      nonce: 'n-123',
      token: 'eyJhbGciOi',
      email: 'driver@example.com',
      latitude: 36.8,
      actor: { type: 'USER', id: ID, email: 'driver@example.com' },
      http: { route: '/x', headers: { authorization: 'Bearer abc' } },
    } as unknown as SecurityEventInput;
    const line = JSON.stringify(toSecurityEventRecord(input, NOW));
    for (const forbidden of [
      'heartRate',
      'deadbeef',
      'n-123',
      'eyJhbGciOi',
      'example.com',
      '36.8',
      'Bearer',
      'payload',
      'signature',
      'nonce',
      'token',
      'email',
      'latitude',
      'headers',
    ]) {
      expect(line).not.toContain(forbidden);
    }
  });

  it('drops identifiers that are not opaque UUIDs', () => {
    const record = toSecurityEventRecord(
      {
        ...base,
        actor: { type: 'USER', id: 'driver@example.com' },
        target: { type: 'USER', id: 'Jane Doe' },
        device: { id: 'CG-UNIT-0042' },
      },
      NOW,
    );
    expect(record.actor).toEqual({ type: 'USER' });
    expect(record.target).toBeUndefined();
    expect(record.device).toBeUndefined();
  });

  it('refuses concrete URLs, query strings and unknown values', () => {
    const record = toSecurityEventRecord(
      {
        ...base,
        action: 'Drop table; --' as never,
        category: 'IoT!',
        severity: 'urgent' as never,
        outcome: 'maybe' as never,
        requestId: 'x'.repeat(65),
        sourceIp: 'not-an-ip',
        actor: { type: 'ROOT' as never, id: ID },
        http: {
          method: 'TRACE',
          route: '/api/v1/devices?serial=CG-UNIT-1&email=a@b.c',
          status: 9999,
        },
        channel: 'sms',
      },
      NOW,
    );
    expect(record).toEqual({
      schema: 'mediane.security/1',
      '@timestamp': NOW.toISOString(),
      service: 'mediane-api',
      event: {
        action: 'unknown.invalid_action',
        category: 'unknown',
        outcome: 'success',
        severity: 'info',
      },
    });
  });

  it('cannot be used to inject a second log line', () => {
    const line = JSON.stringify(
      toSecurityEventRecord(
        {
          ...base,
          reason: 'x\n{"event":{"action":"security.forged"}}',
          requestId: 'a\nb',
        },
        NOW,
      ),
    );
    expect(line).not.toContain('\n');
    expect(line).not.toContain('forged');
  });

  it('catalogues every edge event with a valid category and severity', () => {
    for (const [action, { category }] of Object.entries(
      REQUEST_SECURITY_EVENTS,
    )) {
      const record = toSecurityEventRecord(
        { ...base, action: action as never, category },
        NOW,
      );
      expect(record.event.action).toBe(action);
      expect(record.event.category).toBe(category);
    }
  });
});

describe('normalizeReason', () => {
  it.each([
    ['INVALID_PASSWORD', 'invalid_password'],
    ['nonce_replayed', 'nonce_replayed'],
    ['someone@example.com', 'unspecified'],
    ['Wrong password for Jane', 'unspecified'],
    [42, 'unspecified'],
    [undefined, undefined],
    [null, undefined],
  ])('%p → %p', (input, expected) => {
    expect(normalizeReason(input)).toBe(expected);
  });
});
