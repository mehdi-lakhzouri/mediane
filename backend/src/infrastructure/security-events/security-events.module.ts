import { Global, Module } from '@nestjs/common';
import { observabilityConfig, type ObservabilityConfig } from '../../config';
import { AppMetrics } from '../observability/app-metrics';
import { SecurityLogFile } from './security-log-file';
import { SecurityLogger } from './security-logger';

/**
 * The SIEM security event log, global so audit, guards and filters can write
 * to it. Off (a no-op logger) while SECURITY_LOG_FILE is unset.
 */
@Global()
@Module({
  providers: [
    {
      provide: SecurityLogger,
      inject: [observabilityConfig.KEY, AppMetrics],
      useFactory: (config: ObservabilityConfig, metrics: AppMetrics) =>
        new SecurityLogger(
          config.securityLogFile
            ? new SecurityLogFile(config.securityLogFile)
            : null,
          metrics,
        ),
    },
  ],
  exports: [SecurityLogger],
})
export class SecurityEventsModule {}
