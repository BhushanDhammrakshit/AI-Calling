CREATE TYPE "CallAiTurnSource" AS ENUM ('MODEL', 'PREPARED', 'RULE', 'FALLBACK');

CREATE TABLE "CallAiTurn" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "callId" TEXT NOT NULL,
  "turnNumber" INTEGER NOT NULL,
  "source" "CallAiTurnSource" NOT NULL,
  "dialogueStage" TEXT NOT NULL,
  "customerInput" TEXT,
  "promptContextJson" TEXT,
  "systemPrompt" TEXT,
  "requestMessagesJson" TEXT,
  "modelAttemptsJson" TEXT,
  "structuredResponseJson" TEXT,
  "spokenResponse" TEXT NOT NULL,
  "modelName" TEXT,
  "modelConfigJson" TEXT,
  "generationError" TEXT,
  "fallbackUsed" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "CallAiTurn_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CallAiTurn_callId_fkey" FOREIGN KEY ("callId") REFERENCES "Call"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "CallAiTurn_callId_turnNumber_key" ON "CallAiTurn"("callId", "turnNumber");
CREATE INDEX "CallAiTurn_tenantId_callId_turnNumber_idx" ON "CallAiTurn"("tenantId", "callId", "turnNumber");
