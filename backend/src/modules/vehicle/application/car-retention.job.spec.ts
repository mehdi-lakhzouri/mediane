import type { AppConfig, SafetyConfig } from '../../../config';
import type { CarRepository } from '../domain/car.repository';
import { CarRetentionJob } from './car-retention.job';

describe('CarRetentionJob', () => {
  const now = new Date(Date.UTC(2026, 11, 3, 12));
  const cars = {
    deleteEventsBefore: jest.fn(() => Promise.resolve(4)),
    deleteSettledCommandsBefore: jest.fn(() => Promise.resolve(2)),
  };
  const job = new CarRetentionJob(
    cars as unknown as CarRepository,
    { isTest: true } as AppConfig,
    { eventRetentionDays: 90 } as SafetyConfig,
  );

  it('keeps the car history no longer than the medical events', async () => {
    await expect(job.purge(now)).resolves.toEqual({ events: 4, commands: 2 });
    const cutoff = new Date(Date.UTC(2026, 8, 4, 12));
    expect(cars.deleteEventsBefore).toHaveBeenCalledWith(cutoff);
    expect(cars.deleteSettledCommandsBefore).toHaveBeenCalledWith(cutoff);
  });

  it('never throws out of the timer', async () => {
    cars.deleteEventsBefore.mockRejectedValueOnce(new Error('db down'));
    await expect(job.purge(now)).resolves.toEqual({ events: 0, commands: 0 });
  });
});
