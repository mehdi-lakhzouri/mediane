import { Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  ApiEnvelopeResponse,
  ApiErrorResponses,
} from '../../../common/http/swagger/api-envelope.decorators';
import { ApiCsrf } from '../../../common/http/swagger/api-security.decorators';
import { Public } from '../../auth/presentation/decorators/auth.decorators';
import {
  RateLimit,
  RateLimitPolicies,
} from '../../security/presentation/rate-limit.policies';
import {
  type AiDashboardTicket,
  AiDashboardTicketService,
} from '../application/ai-dashboard-ticket.service';
import { AiDashboardTicketResponse } from './dto/ai-dashboard.dto';

/** The AI live demo (web page /dashboard/ai) is public: no session needed. */
@ApiTags('ai dashboard')
@ApiErrorResponses(HttpStatus.NOT_FOUND, HttpStatus.TOO_MANY_REQUESTS)
@Controller('ai-dashboard')
export class AiDashboardController {
  constructor(private readonly tickets: AiDashboardTicketService) {}

  /** POST + CSRF: a cross-site page cannot mint tickets with a visitor's browser. */
  @Public()
  @Post('ticket')
  @HttpCode(HttpStatus.OK)
  @RateLimit(RateLimitPolicies.AI_DASHBOARD_TICKET)
  @ApiCsrf()
  @ApiOperation({
    summary: 'Issue a 60-second ticket to open the AI live stream',
  })
  @ApiEnvelopeResponse(AiDashboardTicketResponse)
  issue(): AiDashboardTicket {
    return this.tickets.issue();
  }
}
