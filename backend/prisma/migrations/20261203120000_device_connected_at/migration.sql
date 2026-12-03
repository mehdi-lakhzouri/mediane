-- First signed car status since the current assignment: the driver connected
-- the car (see CarService.report). Cleared when the assignment changes.
ALTER TABLE "vehicle_devices" ADD COLUMN "connectedAt" TIMESTAMP(3);

-- Units already reporting for their current driver count as connected.
UPDATE "vehicle_devices"
SET "connectedAt" = "carStatusAt"
WHERE "pairedUserId" IS NOT NULL
  AND "carStatusAt" IS NOT NULL
  AND "carStatusAt" >= "pairedAt";
