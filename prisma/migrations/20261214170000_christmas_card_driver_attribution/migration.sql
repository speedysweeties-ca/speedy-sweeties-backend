ALTER TABLE "ChristmasCardDecision"
  ADD COLUMN "recordedByDriverId" TEXT,
  ADD COLUMN "recordedByDriverName" TEXT,
  ADD COLUMN "attributionSource" TEXT;

-- Earlier decisions could only be submitted by the assigned driver. Preserve
-- their provenance separately from new authenticated confirmations.
UPDATE "ChristmasCardDecision" d
SET "recordedByDriverId" = o."assignedDriverId",
    "recordedByDriverName" = NULLIF(TRIM(CONCAT_WS(' ', u."firstName", u."lastName")), ''),
    "attributionSource" = 'ORDER_ASSIGNMENT'
FROM "Order" o JOIN "User" u ON u.id = o."assignedDriverId"
WHERE d."orderId" = o.id;
