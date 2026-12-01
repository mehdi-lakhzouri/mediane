import { Module } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import {
  appConfig,
  type AppConfig,
  observabilityConfig,
  type ObservabilityConfig,
} from '../../config';
import { buildPinoParams } from './pino-options';

@Module({
  imports: [
    LoggerModule.forRootAsync({
      inject: [appConfig.KEY, observabilityConfig.KEY],
      useFactory: (app: AppConfig, observability: ObservabilityConfig) =>
        buildPinoParams(app, observability.logFile),
    }),
  ],
})
export class LoggingModule {}
