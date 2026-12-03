import { Injectable } from '@nestjs/common';
import {
  type RateLimitPolicy,
  RateLimitPolicies,
} from '../../security/presentation/rate-limit.policies';
import { DeviceCredential } from '../domain/device';

interface Window {
  count: number;
  resetAt: number;
  blockedUntil: number;
}

/**
 * Fixed-window counters in memory, bounded in size. Like the global
 * throttler, it assumes a single API instance.
 */
export class WindowCounter {
  private readonly windows = new Map<string, Window>();

  constructor(
    private readonly policy: RateLimitPolicy,
    private readonly maxKeys = 50_000,
  ) {}

  /** Seconds left while `key` is blocked, 0 otherwise. Counts nothing. */
  blockedFor(key: string, now: number): number {
    const window = this.windows.get(key);
    return window && window.blockedUntil > now
      ? secondsUntil(window.blockedUntil, now)
      : 0;
  }

  /** Counts one hit. Returns the seconds to wait when over the limit, else 0. */
  hit(key: string, now: number): number {
    const blocked = this.blockedFor(key, now);
    if (blocked) return blocked;

    let window = this.windows.get(key);
    if (!window || window.resetAt <= now) {
      this.makeRoom(now);
      window = {
        count: 0,
        resetAt: now + this.policy.ttlSeconds * 1000,
        blockedUntil: 0,
      };
      this.windows.set(key, window);
    }
    window.count += 1;
    if (window.count <= this.policy.limit) return 0;
    if (this.policy.blockSeconds) {
      window.blockedUntil = now + this.policy.blockSeconds * 1000;
      return secondsUntil(window.blockedUntil, now);
    }
    return secondsUntil(window.resetAt, now);
  }

  /** Drops finished windows, then the oldest ones, so memory stays bounded. */
  private makeRoom(now: number): void {
    if (this.windows.size < this.maxKeys) return;
    for (const [key, window] of this.windows) {
      if (window.resetAt <= now && window.blockedUntil <= now) {
        this.windows.delete(key);
      }
    }
    for (const key of this.windows.keys()) {
      if (this.windows.size < this.maxKeys) break;
      this.windows.delete(key);
    }
  }
}

function secondsUntil(at: number, now: number): number {
  return Math.max(1, Math.ceil((at - now) / 1000));
}

/**
 * Device-side limits the per-IP throttler cannot express:
 * - each unit and each car has its own quota, so devices sharing an address
 *   never starve each other;
 * - an address that keeps failing signatures is shut out for a while, which
 *   bounds secret guessing and the database lookups it costs.
 */
@Injectable()
export class DeviceRateLimiter {
  private readonly failures = new WindowCounter(
    RateLimitPolicies.DEVICE_AUTH_FAILURES,
  );
  private readonly quotas = {
    [DeviceCredential.UNIT]: new WindowCounter(RateLimitPolicies.DEVICE_UNIT),
    [DeviceCredential.CAR]: new WindowCounter(RateLimitPolicies.DEVICE_CAR),
  };

  /** Seconds the address must wait after too many failures, else 0. */
  lockedOutFor(ip: string, now = Date.now()): number {
    return this.failures.blockedFor(ip, now);
  }

  recordFailure(ip: string, now = Date.now()): void {
    this.failures.hit(ip, now);
  }

  /** Counts one request of an authenticated device; seconds to wait, else 0. */
  consume(
    deviceId: string,
    credential: DeviceCredential,
    now = Date.now(),
  ): number {
    return this.quotas[credential].hit(deviceId, now);
  }
}
