-- Car link hardening: retention indexes and database-level invariants.

-- Retention purges by age across every car (see CarRetentionJob).
CREATE INDEX "car_events_occurredAt_idx" ON "car_events"("occurredAt");
CREATE INDEX "car_commands_createdAt_idx" ON "car_commands"("createdAt");

-- At most one command waits for a car: a new one replaces it (CarService),
-- so two pending commands would mean the car could collect a stale one
-- (not expressible in Prisma).
CREATE UNIQUE INDEX "car_commands_one_pending_per_device"
    ON "car_commands" ("deviceId")
    WHERE "status" = 'PENDING';

-- Only a delivered command has a delivery time, and every delivered one has it.
ALTER TABLE "car_commands"
    ADD CONSTRAINT "car_commands_delivery_check"
        CHECK (("status" = 'DELIVERED') = ("deliveredAt" IS NOT NULL));
