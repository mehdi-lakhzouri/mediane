import { Injectable } from '@nestjs/common';
import {
  collectDefaultMetrics,
  Counter,
  Gauge,
  type GaugeConfiguration,
  Histogram,
  Registry,
} from 'prom-client';

/**
 * Every metric the API exposes, in one place, so names and labels stay
 * consistent with the Prometheus rules and Grafana dashboards
 * (observability/). Labels are bounded enumerations only: never a user id,
 * e-mail, IP address, serial number or anything medical about a person.
 */

export type RequestChannel = 'web' | 'mobile' | 'device' | 'internal';
export type LoginOutcome = 'success' | 'failure';

/** Why a signed device request was refused. Never sent to the caller. */
export type DeviceAuthFailureReason =
  | 'malformed'
  | 'stale_timestamp'
  | 'unknown_device'
  | 'secret_unreadable'
  | 'invalid_signature'
  | 'nonce_replayed'
  | 'insecure_transport';

const LATENCY_BUCKETS = [
  0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10,
];
/** Escalation-to-delivery delay: seconds to minutes. */
const DELIVERY_DELAY_BUCKETS = [0.5, 1, 2, 5, 10, 20, 30, 60, 120, 300, 600];

@Injectable()
export class AppMetrics {
  readonly registry: Registry;

  // HTTP
  readonly httpRequests: Counter<'method' | 'route' | 'status' | 'channel'>;
  readonly httpDuration: Histogram<'method' | 'route' | 'channel'>;
  readonly httpErrors: Counter<'status' | 'route' | 'channel'>;

  // Authentication and authorization
  readonly loginAttempts: Counter<'outcome' | 'reason' | 'channel'>;
  readonly mfaFailures: Counter<'purpose'>;
  readonly refreshTokenReuse: Counter;
  readonly deviceAuthFailures: Counter<'reason'>;
  readonly accessDenied: Counter<'code'>;

  // Security event log (SIEM)
  readonly securityEventsWritten: Counter<'category' | 'outcome'>;
  readonly securityEventsDropped: Counter<'reason'>;
  readonly securityLogEnabled: Gauge;

  // Medical events and incidents
  readonly medicalEventsReceived: Counter<'type' | 'source' | 'mode'>;
  readonly medicalEventsDuplicate: Counter<'source'>;
  readonly medicalEventsRejected: Counter<'reason' | 'source'>;
  readonly incidentsOpened: Counter<'type' | 'severity'>;

  // Emergency notifications
  readonly emergencyNotifications: Counter<
    'kind' | 'recipient' | 'channel' | 'status'
  >;
  readonly emergencySendDuration: Histogram<'channel'>;
  readonly emergencyAlertDelay: Histogram<'kind'>;
  readonly emergencyDispatch: Counter<'kind' | 'outcome'>;

  // Push notifications (FCM). `accepted` = taken by FCM, not displayed.
  readonly pushEnabled: Gauge;
  readonly pushAttempts: Counter<'priority'>;
  readonly pushResults: Counter<'outcome' | 'priority'>;
  readonly pushProviderErrors: Counter<'code'>;
  readonly pushProviderDuration: Histogram<'outcome'>;
  readonly pushDispatchDropped: Counter<'reason'>;

  constructor(registry: Registry = new Registry()) {
    this.registry = registry;
    collectDefaultMetrics({ register: registry });
    const registers = [registry];

    this.httpRequests = new Counter({
      name: 'mediane_http_requests_total',
      help: 'HTTP requests handled, by route template and status code.',
      labelNames: ['method', 'route', 'status', 'channel'],
      registers,
    });
    this.httpDuration = new Histogram({
      name: 'mediane_http_request_duration_seconds',
      help: 'Time from receiving a request to finishing its response.',
      labelNames: ['method', 'route', 'channel'],
      buckets: LATENCY_BUCKETS,
      registers,
    });
    this.httpErrors = new Counter({
      name: 'mediane_http_errors_total',
      help: 'Responses with 401, 403, 429 or any 5xx status.',
      labelNames: ['status', 'route', 'channel'],
      registers,
    });

    this.loginAttempts = new Counter({
      name: 'mediane_auth_login_attempts_total',
      help: 'Sign-in attempts by outcome and failure reason.',
      labelNames: ['outcome', 'reason', 'channel'],
      registers,
    });
    this.mfaFailures = new Counter({
      name: 'mediane_auth_mfa_failures_total',
      help: 'Second-factor codes rejected.',
      labelNames: ['purpose'],
      registers,
    });
    this.refreshTokenReuse = new Counter({
      name: 'mediane_auth_refresh_token_reuse_total',
      help: 'Rotated refresh tokens presented again (session revoked).',
      registers,
    });
    this.deviceAuthFailures = new Counter({
      name: 'mediane_device_auth_failures_total',
      help: 'Signed cabin-unit requests refused, by internal reason.',
      labelNames: ['reason'],
      registers,
    });
    this.accessDenied = new Counter({
      name: 'mediane_access_denied_total',
      help: 'Requests refused with 403, by error code.',
      labelNames: ['code'],
      registers,
    });

    this.securityEventsWritten = new Counter({
      name: 'mediane_security_events_written_total',
      help: 'Security events appended to the SIEM log, by category.',
      labelNames: ['category', 'outcome'],
      registers,
    });
    this.securityLogEnabled = new Gauge({
      name: 'mediane_security_log_enabled',
      help: '1 when SECURITY_LOG_FILE is set and security events are written.',
      registers,
    });
    this.securityEventsDropped = new Counter({
      name: 'mediane_security_events_dropped_total',
      help: 'Security events that could not be written (alert on any increase).',
      labelNames: ['reason'],
      registers,
    });
    // Exported at 0 from the start: increase() cannot see the first drop of
    // a series that appears directly at 1, and SecurityEventsDropped would
    // stay silent on the event that matters most.
    for (const reason of ['write_failed', 'invalid_event']) {
      this.securityEventsDropped.inc({ reason }, 0);
    }

    this.medicalEventsReceived = new Counter({
      name: 'mediane_medical_events_received_total',
      help: 'Medical events and SOS presses stored.',
      labelNames: ['type', 'source', 'mode'],
      registers,
    });
    this.medicalEventsDuplicate = new Counter({
      name: 'mediane_medical_events_duplicate_total',
      help: 'Events received again with an already known id (no-op).',
      labelNames: ['source'],
      registers,
    });
    this.medicalEventsRejected = new Counter({
      name: 'mediane_medical_events_rejected_total',
      help: 'Events refused before being stored, by error code.',
      labelNames: ['reason', 'source'],
      registers,
    });
    this.incidentsOpened = new Counter({
      name: 'mediane_incidents_opened_total',
      help: 'Incidents opened by an event.',
      labelNames: ['type', 'severity'],
      registers,
    });

    this.emergencyNotifications = new Counter({
      name: 'mediane_emergency_notifications_total',
      help: 'Emergency alert and all-clear delivery attempts.',
      labelNames: ['kind', 'recipient', 'channel', 'status'],
      registers,
    });
    this.emergencySendDuration = new Histogram({
      name: 'mediane_emergency_notification_send_duration_seconds',
      help: 'Time one channel took to accept one notification.',
      labelNames: ['channel'],
      buckets: LATENCY_BUCKETS,
      registers,
    });
    this.emergencyAlertDelay = new Histogram({
      name: 'mediane_emergency_alert_delay_seconds',
      help: 'From escalation (or resolution) to every recipient being attempted.',
      labelNames: ['kind'],
      buckets: DELIVERY_DELAY_BUCKETS,
      registers,
    });
    this.emergencyDispatch = new Counter({
      name: 'mediane_emergency_dispatch_total',
      help: 'Outbox dispatches; a failed one is retried after its lease expires.',
      labelNames: ['kind', 'outcome'],
      registers,
    });

    this.pushEnabled = new Gauge({
      name: 'mediane_push_enabled',
      help: '1 when push notifications (FCM) are switched on.',
      registers,
    });
    this.pushAttempts = new Counter({
      name: 'mediane_push_attempts_total',
      help: 'Push send attempts, one per installation and try (retries included).',
      labelNames: ['priority'],
      registers,
    });
    this.pushResults = new Counter({
      name: 'mediane_push_results_total',
      help: 'Final result per installation: accepted by FCM (not proof of display), invalid_identifier, transient (retries exhausted), failed.',
      labelNames: ['outcome', 'priority'],
      registers,
    });
    this.pushProviderErrors = new Counter({
      name: 'mediane_push_provider_errors_total',
      help: 'FCM error codes per installation and try (messaging/... codes only).',
      labelNames: ['code'],
      registers,
    });
    this.pushProviderDuration = new Histogram({
      name: 'mediane_push_provider_request_duration_seconds',
      help: 'Time FCM took to answer one batch request.',
      labelNames: ['outcome'],
      buckets: LATENCY_BUCKETS,
      registers,
    });
    this.pushDispatchDropped = new Counter({
      name: 'mediane_push_dispatch_dropped_total',
      help: 'Push work dropped before reaching FCM (queue full, unreadable identifier, lookup failure).',
      labelNames: ['reason'],
      registers,
    });
  }

  /**
   * A gauge computed when Prometheus scrapes (database counts). The value is
   * cached for `ttlMs` so frequent scrapes cost at most one query each period,
   * and a failing query keeps the previous values instead of failing the scrape.
   */
  cachedGauge<T extends string>(
    config: Omit<GaugeConfiguration<T>, 'collect' | 'registers'>,
    read: () => Promise<
      Array<{ labels?: Partial<Record<T, string>>; value: number }>
    >,
    onError: (error: unknown) => void,
    ttlMs = 15_000,
  ): Gauge<T> {
    let fetchedAt = 0;
    let pending: Promise<void> | null = null;
    const gauge: Gauge<T> = new Gauge<T>({
      ...config,
      registers: [this.registry],
      collect: async () => {
        if (Date.now() - fetchedAt < ttlMs) return;
        pending ??= read()
          .then((samples) => {
            gauge.reset();
            for (const sample of samples) {
              if (sample.labels) gauge.set(sample.labels, sample.value);
              else gauge.set(sample.value);
            }
            fetchedAt = Date.now();
          })
          .catch(onError)
          .finally(() => {
            pending = null;
          });
        await pending;
      },
    });
    return gauge;
  }
}
