CREATE TYPE "CallOutcome" AS ENUM (
  'PROMISE_TO_PAY',
  'PAYMENT_DISPUTED',
  'CALLBACK_REQUESTED',
  'INFORMATION_PROVIDED',
  'NO_RESPONSE',
  'OPTED_OUT',
  'PROVIDER_FAILED',
  'OTHER'
);

ALTER TABLE "Call"
  ADD COLUMN "outcomeType" "CallOutcome",
  ADD COLUMN "outcomeAt" TIMESTAMP(3),
  ADD COLUMN "outcomeProcessedAt" TIMESTAMP(3),
  ADD COLUMN "transcript" TEXT,
  ADD COLUMN "summary" TEXT;

CREATE UNIQUE INDEX "FollowUp_callId_key" ON "FollowUp"("callId");
CREATE UNIQUE INDEX "PaymentCommitment_callId_key" ON "PaymentCommitment"("callId");
