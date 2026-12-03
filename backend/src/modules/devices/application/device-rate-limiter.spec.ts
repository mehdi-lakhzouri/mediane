import { DeviceCredential } from '../domain/device';
import { DeviceRateLimiter, WindowCounter } from './device-rate-limiter';

const T0 = 1_790_000_000_000;

describe('WindowCounter', () => {
  it('allows the limit, then answers with the time left in the window', () => {
    const counter = new WindowCounter({ limit: 3, ttlSeconds: 60 });
    expect([1, 2, 3].map(() => counter.hit('a', T0))).toEqual([0, 0, 0]);
    expect(counter.hit('a', T0 + 15_000)).toBe(45);
    expect(counter.hit('a', T0 + 60_000)).toBe(0); // new window
  });

  it('keeps an offender blocked past its window', () => {
    const counter = new WindowCounter({
      limit: 1,
      ttlSeconds: 10,
      blockSeconds: 300,
    });
    counter.hit('ip', T0);
    expect(counter.hit('ip', T0)).toBe(300);
    expect(counter.blockedFor('ip', T0 + 20_000)).toBe(280);
    expect(counter.hit('ip', T0 + 20_000)).toBe(280);
    expect(counter.blockedFor('ip', T0 + 300_000)).toBe(0);
    expect(counter.hit('ip', T0 + 300_000)).toBe(0);
  });

  it('counts each key on its own', () => {
    const counter = new WindowCounter({ limit: 1, ttlSeconds: 60 });
    expect(counter.hit('a', T0)).toBe(0);
    expect(counter.hit('b', T0)).toBe(0);
    expect(counter.hit('a', T0)).toBeGreaterThan(0);
  });

  it('stays bounded under a flood of new keys', () => {
    const counter = new WindowCounter({ limit: 1, ttlSeconds: 60 }, 100);
    for (let i = 0; i < 1000; i++) counter.hit(`k${i}`, T0);
    const size = (counter as unknown as { windows: Map<string, unknown> })
      .windows.size;
    expect(size).toBeLessThanOrEqual(100);
  });
});

describe('DeviceRateLimiter', () => {
  it('shuts out an address after 20 failed signatures, for 15 minutes', () => {
    const limiter = new DeviceRateLimiter();
    for (let i = 0; i < 20; i++) limiter.recordFailure('203.0.113.9', T0);
    expect(limiter.lockedOutFor('203.0.113.9', T0)).toBe(0);
    limiter.recordFailure('203.0.113.9', T0);
    expect(limiter.lockedOutFor('203.0.113.9', T0)).toBe(900);
    expect(limiter.lockedOutFor('198.51.100.1', T0)).toBe(0);
  });

  it('gives every car its own quota of 120 reports a minute', () => {
    const limiter = new DeviceRateLimiter();
    for (let i = 0; i < 120; i++) {
      expect(limiter.consume('car-1', DeviceCredential.CAR, T0)).toBe(0);
    }
    expect(limiter.consume('car-1', DeviceCredential.CAR, T0)).toBe(60);
    // Another car behind the same hotspot is not affected.
    expect(limiter.consume('car-2', DeviceCredential.CAR, T0)).toBe(0);
    // Nor is the cabin unit of the same box, which signs with another key.
    expect(limiter.consume('car-1', DeviceCredential.UNIT, T0)).toBe(0);
  });
});
