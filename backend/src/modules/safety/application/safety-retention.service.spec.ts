import type { SafetyConfig } from '../../../config';
import { AppMetrics } from '../../../infrastructure/observability/app-metrics';
import { SecurityLogger } from '../../../infrastructure/security-events/security-logger';
import { MemorySecurityEventSink } from '../../../infrastructure/security-events/testing';
import type { DeviceRepository } from '../../devices/domain/device.repository';
import type {
  IncidentRepository,
  MedicalEventRepository,
} from '../domain/safety.repository';
import { SafetyRetentionService } from './safety-retention.service';

describe('SafetyRetentionService security events', () => {
  function service(counts: {
    events: number;
    locations: number;
    incidents: number;
  }) {
    const sink = new MemorySecurityEventSink();
    const retention = new SafetyRetentionService(
      {
        deleteReceivedBefore: jest.fn().mockResolvedValue(counts.events),
      } as unknown as MedicalEventRepository,
      {
        clearLocationsOpenedBefore: jest
          .fn()
          .mockResolvedValue(counts.locations),
        deleteOpenedBefore: jest.fn().mockResolvedValue(counts.incidents),
      } as unknown as IncidentRepository,
      {
        purgeNonces: jest.fn().mockResolvedValue(9),
      } as unknown as DeviceRepository,
      { eventRetentionDays: 30, incidentRetentionDays: 365 } as SafetyConfig,
      new SecurityLogger(sink, new AppMetrics()),
    );
    return { retention, sink };
  }

  it('reports each kind of purged medical data with its row count', async () => {
    const { retention, sink } = service({
      events: 12,
      locations: 3,
      incidents: 0,
    });
    await retention.purge();
    expect(sink.records.map((r) => [r.event.action, r.actor, r.data])).toEqual([
      [
        'privacy.medical_data_purged',
        { type: 'SYSTEM' },
        { category: 'medical_event', scope: 'system', count: 12 },
      ],
      [
        'privacy.medical_data_purged',
        { type: 'SYSTEM' },
        { category: 'location', scope: 'system', count: 3 },
      ],
    ]);
  });

  it('writes nothing when nothing expired', async () => {
    const { retention, sink } = service({
      events: 0,
      locations: 0,
      incidents: 0,
    });
    await retention.purge();
    expect(sink.lines).toHaveLength(0);
  });
});
