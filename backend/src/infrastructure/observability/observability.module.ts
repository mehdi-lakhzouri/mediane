import { Module } from '@nestjs/common';
import { MetricsModule } from './metrics.module';
import { MetricsServer } from './metrics.server';

/** The API's observability: the metrics registry plus its /metrics listener. */
@Module({
  imports: [MetricsModule],
  providers: [MetricsServer],
})
export class ObservabilityModule {}
