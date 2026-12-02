-- Additive; historical receipts have no known per-line prices.
ALTER TABLE "DigitalReceipt" ADD COLUMN "itemPrices" JSONB;
