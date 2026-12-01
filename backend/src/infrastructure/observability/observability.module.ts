import { Global, Module } from '@nestjs/common';
import { AppMetrics } from './app-metrics';
import { MetricsServer } from './metrics.server';

/** Global: any module records its business metrics through AppMetrics. */
@Global()
@Module({
  providers: [
    { provide: AppMetrics, useFactory: () => new AppMetrics() },
    MetricsServer,
  ],
  exports: [AppMetrics],
})
export class ObservabilityModule {}
