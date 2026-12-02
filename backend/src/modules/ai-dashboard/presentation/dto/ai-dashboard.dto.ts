import { ApiProperty } from '@nestjs/swagger';

export class AiDashboardTicketResponse {
  @ApiProperty({
    description:
      'Single-use ticket for the AI live stream: send it as the first WebSocket message, {"cmd":"auth","ticket":...}',
  })
  ticket!: string;

  @ApiProperty({ format: 'date-time' })
  expiresAt!: string;
}
