-- Push notification installations (FCM). Additive only: no existing row is
-- read, changed or removed.

-- CreateEnum
CREATE TYPE "PushIdentifierKind" AS ENUM ('REGISTRATION_TOKEN', 'INSTALLATION_ID');

-- CreateEnum
CREATE TYPE "PushPlatform" AS ENUM ('ANDROID');

-- CreateEnum
CREATE TYPE "PushInstallationStatus" AS ENUM ('ACTIVE', 'REVOKED', 'INVALID');

-- CreateEnum
CREATE TYPE "PushRevocationReason" AS ENUM ('SIGNED_OUT', 'REPLACED', 'REASSIGNED', 'PROVIDER_REJECTED', 'SESSION_ENDED');

-- CreateTable
CREATE TABLE "push_installations" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "identifierKind" "PushIdentifierKind" NOT NULL,
    "identifierHash" CHAR(64) NOT NULL,
    "identifierCiphertext" VARCHAR(1024) NOT NULL,
    "platform" "PushPlatform" NOT NULL,
    "appVersion" VARCHAR(32),
    "status" "PushInstallationStatus" NOT NULL DEFAULT 'ACTIVE',
    "revokedAt" TIMESTAMP(3),
    "revokedReason" "PushRevocationReason",
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastDeliveredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "push_installations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "push_installations_identifierHash_key" ON "push_installations"("identifierHash");

-- CreateIndex
CREATE INDEX "push_installations_userId_status_idx" ON "push_installations"("userId", "status");

-- CreateIndex
CREATE INDEX "push_installations_sessionId_status_idx" ON "push_installations"("sessionId", "status");

-- CreateIndex
CREATE INDEX "push_installations_status_updatedAt_idx" ON "push_installations"("status", "updatedAt");

-- AddForeignKey
ALTER TABLE "push_installations" ADD CONSTRAINT "push_installations_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "push_installations" ADD CONSTRAINT "push_installations_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "refresh_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
