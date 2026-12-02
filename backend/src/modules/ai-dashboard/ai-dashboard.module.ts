import { Module } from '@nestjs/common';
import { AiDashboardTicketService } from './application/ai-dashboard-ticket.service';
import { AiDashboardController } from './presentation/ai-dashboard.controller';

@Module({
  controllers: [AiDashboardController],
  providers: [AiDashboardTicketService],
})
export class AiDashboardModule {}
