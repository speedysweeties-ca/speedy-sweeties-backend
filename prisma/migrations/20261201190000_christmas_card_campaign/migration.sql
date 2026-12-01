-- Seasonal decisions only. No existing customer/order data is changed.
CREATE TABLE "ChristmasCardDecision" (
    "orderId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "given" BOOLEAN NOT NULL,
    "decidedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ChristmasCardDecision_pkey" PRIMARY KEY ("orderId")
);
CREATE INDEX "ChristmasCardDecision_customerId_year_given_idx" ON "ChristmasCardDecision"("customerId", "year", "given");
CREATE UNIQUE INDEX "ChristmasCardDecision_one_given_per_customer_year" ON "ChristmasCardDecision"("customerId", "year") WHERE "given" = true;
ALTER TABLE "ChristmasCardDecision" ADD CONSTRAINT "ChristmasCardDecision_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ChristmasCardDecision" ADD CONSTRAINT "ChristmasCardDecision_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
