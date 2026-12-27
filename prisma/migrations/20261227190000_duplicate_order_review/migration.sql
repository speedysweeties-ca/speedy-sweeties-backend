-- Existing orders remain unchanged. No historical match is inferred.
ALTER TABLE "Order"
  ADD COLUMN "submissionFingerprint" TEXT,
  ADD COLUMN "duplicateReviewRequired" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "possibleDuplicateOrderNumber" INTEGER;

CREATE INDEX "Order_submissionFingerprint_orderStatus_createdAt_idx"
  ON "Order"("submissionFingerprint", "orderStatus", "createdAt");
