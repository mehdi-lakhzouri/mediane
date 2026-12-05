import { ConfigType, registerAs } from '@nestjs/config';
import { NodeEnv, readEnv } from './env.validation';

export const observabilityConfig = registerAs('observability', () => {
  const env = readEnv();
  return {
    // Tests build many applications in one process: no listener there.
    metricsEnabled: env.METRICS_ENABLED && env.NODE_ENV !== NodeEnv.Test,
    metricsHost: env.METRICS_HOST,
    metricsPort: env.METRICS_PORT,
    // Production logs go to stdout only; the container runtime collects them.
    logFile: env.NODE_ENV === NodeEnv.Development ? env.LOG_FILE : undefined,
    // SIEM security event log; collection stays off until it is set.
    securityLogFile: env.SECURITY_LOG_FILE,
  };
});

export type ObservabilityConfig = ConfigType<typeof observabilityConfig>;
