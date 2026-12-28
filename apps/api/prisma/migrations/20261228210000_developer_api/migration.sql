CREATE TABLE "ApiKey" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "keyPrefix" TEXT NOT NULL,
  "keyHash" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastUsedAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),

  CONSTRAINT "ApiKey_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ApiKey_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "ApiAudioAsset" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "fileName" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL,
  "sizeBytes" INTEGER NOT NULL,
  "storagePath" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "ApiAudioAsset_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ApiAudioAsset_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

ALTER TABLE "AudioTestBatch"
  ADD COLUMN "apiKeyId" TEXT,
  ADD COLUMN "audioAssetId" TEXT;

CREATE UNIQUE INDEX "ApiKey_keyPrefix_key" ON "ApiKey"("keyPrefix");
CREATE UNIQUE INDEX "ApiKey_keyHash_key" ON "ApiKey"("keyHash");
CREATE INDEX "ApiKey_tenantId_createdAt_idx" ON "ApiKey"("tenantId", "createdAt");
CREATE INDEX "ApiAudioAsset_tenantId_createdAt_idx" ON "ApiAudioAsset"("tenantId", "createdAt");
CREATE INDEX "AudioTestBatch_apiKeyId_createdAt_idx" ON "AudioTestBatch"("apiKeyId", "createdAt");
CREATE INDEX "AudioTestBatch_audioAssetId_idx" ON "AudioTestBatch"("audioAssetId");

ALTER TABLE "AudioTestBatch"
  ADD CONSTRAINT "AudioTestBatch_apiKeyId_fkey" FOREIGN KEY ("apiKeyId") REFERENCES "ApiKey"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "AudioTestBatch_audioAssetId_fkey" FOREIGN KEY ("audioAssetId") REFERENCES "ApiAudioAsset"("id") ON DELETE SET NULL ON UPDATE CASCADE;
