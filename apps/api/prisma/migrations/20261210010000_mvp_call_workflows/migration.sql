CREATE TYPE "CampaignStatus" AS ENUM ('DRAFT', 'RUNNING', 'PAUSED', 'COMPLETED', 'CANCELLED');
CREATE TYPE "CallStatus" AS ENUM ('QUEUED', 'INITIATED', 'RINGING', 'IN_PROGRESS', 'COMPLETED', 'FAILED', 'BUSY', 'NO_ANSWER', 'CANCELLED');
CREATE TYPE "FollowUpStatus" AS ENUM ('PENDING', 'COMPLETED', 'CANCELLED');
CREATE TYPE "CommitmentStatus" AS ENUM ('PENDING', 'PAID', 'MISSED', 'CANCELLED');

ALTER TABLE "Customer"
  ADD COLUMN "consentRecordedAt" TIMESTAMP(3),
  ADD COLUMN "consentSource" TEXT,
  ADD COLUMN "optedOutAt" TIMESTAMP(3);

ALTER TABLE "Tenant"
  ADD COLUMN "businessType" TEXT NOT NULL DEFAULT 'Other',
  ADD COLUMN "country" TEXT NOT NULL DEFAULT 'India',
  ADD COLUMN "preferredLanguage" TEXT NOT NULL DEFAULT 'English';

CREATE TABLE "Campaign" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "script" TEXT NOT NULL,
  "language" TEXT NOT NULL,
  "status" "CampaignStatus" NOT NULL DEFAULT 'DRAFT',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Campaign_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Call" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "campaignId" TEXT,
  "providerCallId" TEXT,
  "status" "CallStatus" NOT NULL DEFAULT 'QUEUED',
  "outcome" TEXT,
  "attempt" INTEGER NOT NULL DEFAULT 1,
  "initiatedAt" TIMESTAMP(3),
  "startedAt" TIMESTAMP(3),
  "endedAt" TIMESTAMP(3),
  "durationSeconds" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Call_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FollowUp" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "callId" TEXT,
  "dueAt" TIMESTAMP(3) NOT NULL,
  "note" TEXT,
  "status" "FollowUpStatus" NOT NULL DEFAULT 'PENDING',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FollowUp_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PaymentCommitment" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "callId" TEXT,
  "amount" DECIMAL(14,2) NOT NULL,
  "promisedAt" TIMESTAMP(3) NOT NULL,
  "status" "CommitmentStatus" NOT NULL DEFAULT 'PENDING',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PaymentCommitment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "TeamInvitation" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "roleId" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "mobileNumber" TEXT,
  "tokenHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "acceptedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TeamInvitation_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Call_providerCallId_key" ON "Call"("providerCallId");
CREATE INDEX "Campaign_tenantId_status_idx" ON "Campaign"("tenantId", "status");
CREATE INDEX "Call_tenantId_createdAt_idx" ON "Call"("tenantId", "createdAt");
CREATE INDEX "Call_tenantId_status_idx" ON "Call"("tenantId", "status");
CREATE INDEX "Call_tenantId_customerId_idx" ON "Call"("tenantId", "customerId");
CREATE INDEX "FollowUp_tenantId_dueAt_status_idx" ON "FollowUp"("tenantId", "dueAt", "status");
CREATE INDEX "FollowUp_tenantId_customerId_idx" ON "FollowUp"("tenantId", "customerId");
CREATE INDEX "PaymentCommitment_tenantId_promisedAt_status_idx" ON "PaymentCommitment"("tenantId", "promisedAt", "status");
CREATE INDEX "PaymentCommitment_tenantId_customerId_idx" ON "PaymentCommitment"("tenantId", "customerId");
CREATE UNIQUE INDEX "TeamInvitation_tenantId_email_key" ON "TeamInvitation"("tenantId", "email");
CREATE UNIQUE INDEX "TeamInvitation_tokenHash_key" ON "TeamInvitation"("tokenHash");
CREATE INDEX "TeamInvitation_tenantId_expiresAt_idx" ON "TeamInvitation"("tenantId", "expiresAt");

ALTER TABLE "Campaign" ADD CONSTRAINT "Campaign_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Call" ADD CONSTRAINT "Call_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Call" ADD CONSTRAINT "Call_customerId_fkey"
  FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Call" ADD CONSTRAINT "Call_campaignId_fkey"
  FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "FollowUp" ADD CONSTRAINT "FollowUp_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FollowUp" ADD CONSTRAINT "FollowUp_customerId_fkey"
  FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FollowUp" ADD CONSTRAINT "FollowUp_callId_fkey"
  FOREIGN KEY ("callId") REFERENCES "Call"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "PaymentCommitment" ADD CONSTRAINT "PaymentCommitment_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PaymentCommitment" ADD CONSTRAINT "PaymentCommitment_customerId_fkey"
  FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PaymentCommitment" ADD CONSTRAINT "PaymentCommitment_callId_fkey"
  FOREIGN KEY ("callId") REFERENCES "Call"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "TeamInvitation" ADD CONSTRAINT "TeamInvitation_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TeamInvitation" ADD CONSTRAINT "TeamInvitation_roleId_fkey"
  FOREIGN KEY ("roleId") REFERENCES "Role"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
