import { Global, Module } from '@nestjs/common';
import { AppMetrics } from './app-metrics';

/**
 * The metrics registry alone, global so any module records into it. The CLI
 * imports only this: a one-off command must not open the /metrics listener
 * (it would collide with the running API's port).
 */
@Global()
@Module({
  providers: [{ provide: AppMetrics, useFactory: () => new AppMetrics() }],
  exports: [AppMetrics],
})
export class MetricsModule {}
