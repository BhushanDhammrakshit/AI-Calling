CREATE TYPE "AudioTestBatchStatus" AS ENUM ('QUEUED', 'RUNNING', 'COMPLETED');

CREATE TABLE "AudioTestBatch" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "createdByUserId" TEXT NOT NULL,
  "status" "AudioTestBatchStatus" NOT NULL DEFAULT 'QUEUED',
  "totalCalls" INTEGER NOT NULL,
  "startedAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "AudioTestBatch_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AudioTestBatch_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "AudioTestCall" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "batchId" TEXT NOT NULL,
  "phoneNumber" TEXT NOT NULL,
  "position" INTEGER NOT NULL,
  "status" "CallStatus" NOT NULL DEFAULT 'QUEUED',
  "providerRequestId" TEXT,
  "providerCallId" TEXT,
  "statusDetail" TEXT,
  "initiatedAt" TIMESTAMP(3),
  "answeredAt" TIMESTAMP(3),
  "endedAt" TIMESTAMP(3),
  "durationSeconds" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "AudioTestCall_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AudioTestCall_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "AudioTestCall_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "AudioTestBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "AudioTestCallEvent" (
  "id" TEXT NOT NULL,
  "audioTestCallId" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "detail" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "AudioTestCallEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AudioTestCallEvent_audioTestCallId_fkey" FOREIGN KEY ("audioTestCallId") REFERENCES "AudioTestCall"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "AudioTestCall_providerCallId_key" ON "AudioTestCall"("providerCallId");
CREATE UNIQUE INDEX "AudioTestCall_batchId_position_key" ON "AudioTestCall"("batchId", "position");
CREATE INDEX "AudioTestBatch_tenantId_createdAt_idx" ON "AudioTestBatch"("tenantId", "createdAt");
CREATE INDEX "AudioTestBatch_tenantId_status_idx" ON "AudioTestBatch"("tenantId", "status");
CREATE INDEX "AudioTestCall_tenantId_createdAt_idx" ON "AudioTestCall"("tenantId", "createdAt");
CREATE INDEX "AudioTestCall_batchId_status_idx" ON "AudioTestCall"("batchId", "status");
CREATE INDEX "AudioTestCallEvent_audioTestCallId_createdAt_idx" ON "AudioTestCallEvent"("audioTestCallId", "createdAt");
