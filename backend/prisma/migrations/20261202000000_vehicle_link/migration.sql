-- Live car state reported by the gateway ECU, commands queued for it,
-- and the timeline shown to the driver.
CREATE TYPE "CarCommandKind" AS ENUM ('EMERGENCY', 'RESET');
CREATE TYPE "CarCommandStatus" AS ENUM ('PENDING', 'DELIVERED', 'EXPIRED');

ALTER TABLE "vehicle_devices" ADD COLUMN "carStatus" JSONB,
ADD COLUMN "carStatusAt" TIMESTAMP(3);

CREATE TABLE "car_commands" (
    "id" UUID NOT NULL,
    "deviceId" UUID NOT NULL,
    "kind" "CarCommandKind" NOT NULL,
    "status" "CarCommandStatus" NOT NULL DEFAULT 'PENDING',
    "cause" VARCHAR(40),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "deliveredAt" TIMESTAMP(3),

    CONSTRAINT "car_commands_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "car_events" (
    "id" UUID NOT NULL,
    "deviceId" UUID NOT NULL,
    "state" VARCHAR(20) NOT NULL,
    "text" VARCHAR(120) NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "car_events_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "car_commands_deviceId_status_idx" ON "car_commands"("deviceId", "status");
CREATE INDEX "car_events_deviceId_occurredAt_idx" ON "car_events"("deviceId", "occurredAt");

ALTER TABLE "car_commands" ADD CONSTRAINT "car_commands_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "vehicle_devices"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "car_events" ADD CONSTRAINT "car_events_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "vehicle_devices"("id") ON DELETE CASCADE ON UPDATE CASCADE;
