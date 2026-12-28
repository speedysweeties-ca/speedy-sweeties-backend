-- Only new redemptions have reliable per-order attribution. Do not infer a
-- historical redemption from editable notes or an estimated delivery charge.
CREATE TABLE "OrderLoyaltyRedemption" (
    "orderId" TEXT NOT NULL,
    "customerId" TEXT,
    "redeemedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "refundedAt" TIMESTAMP(3),
    CONSTRAINT "OrderLoyaltyRedemption_pkey" PRIMARY KEY ("orderId")
);

CREATE INDEX "OrderLoyaltyRedemption_customerId_idx" ON "OrderLoyaltyRedemption"("customerId");
ALTER TABLE "OrderLoyaltyRedemption" ADD CONSTRAINT "OrderLoyaltyRedemption_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OrderLoyaltyRedemption" ADD CONSTRAINT "OrderLoyaltyRedemption_customerId_fkey"
  FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;
