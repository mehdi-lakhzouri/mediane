import { AppMetrics } from './app-metrics';
import { memoizeFor } from './memoize-for';

describe('AppMetrics.cachedGauge', () => {
  it('reads at most once per period and keeps values when a read fails', async () => {
    const metrics = new AppMetrics();
    const read = jest
      .fn()
      .mockResolvedValueOnce([{ labels: { status: 'ACTIVE' }, value: 3 }])
      .mockRejectedValueOnce(new Error('database down'));
    const onError = jest.fn();
    metrics.cachedGauge(
      { name: 'test_devices', help: 'test', labelNames: ['status'] },
      read,
      onError,
      0,
    );

    expect(await metrics.registry.metrics()).toContain(
      'test_devices{status="ACTIVE"} 3',
    );
    const second = await metrics.registry.metrics();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(second).toContain('test_devices{status="ACTIVE"} 3');
  });

  it('serves cached values within the period', async () => {
    const metrics = new AppMetrics();
    const read = jest.fn().mockResolvedValue([{ value: 1 }]);
    metrics.cachedGauge({ name: 'test_cached', help: 'test' }, read, jest.fn());

    await metrics.registry.metrics();
    await metrics.registry.metrics();
    expect(read).toHaveBeenCalledTimes(1);
  });
});

describe('memoizeFor', () => {
  it('shares one call between callers, and retries after a failure', async () => {
    const read = jest
      .fn()
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValue(42);
    const memo = memoizeFor(60_000, read);

    await expect(memo()).rejects.toThrow('boom');
    await expect(Promise.all([memo(), memo()])).resolves.toEqual([42, 42]);
    expect(read).toHaveBeenCalledTimes(2);
  });
});

describe('metric labels', () => {
  it('never declares a label that could identify a person or unit', () => {
    const metrics = new AppMetrics();
    const forbidden =
      /^(user|user_?id|email|ip|ip_?address|serial|serial_?number|device_?id|name|phone)$/i;
    const declared = (
      metrics.registry.getMetricsAsArray() as unknown as Array<{
        name: string;
        labelNames?: string[];
      }>
    ).flatMap((metric) => metric.labelNames ?? []);
    expect(declared.filter((label) => forbidden.test(label))).toEqual([]);
  });
});
