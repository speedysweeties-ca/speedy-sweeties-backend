import type { Prisma } from "@prisma/client";
import { createOrderSubmissionFingerprint } from "../middleware/orderDuplicateGuard";

/** Called under the existing order/privacy transaction lock before order creation.
 * Matching is deliberately conservative: reuse the existing normalized submission
 * comparison, including customer, address, items, payment and notes. No time-based
 * rejection is added; only a still-active matching order creates a review hold.
 */
export async function findDuplicateOrderReview(
  tx: Prisma.TransactionClient,
  body: unknown
): Promise<{ submissionFingerprint: string; possibleDuplicateOrderNumber: number | null }> {
  const submissionFingerprint = createOrderSubmissionFingerprint(body);
  const matches = await tx.$queryRaw<Array<{ orderNumber: number }>>`
    SELECT "orderNumber" FROM "Order"
    WHERE "submissionFingerprint" = ${submissionFingerprint}
      AND "privacyErasedAt" IS NULL
      AND "orderStatus" IN ('PLACED', 'DISPATCHED', 'ACCEPTED', 'OUT_FOR_DELIVERY')
    ORDER BY "createdAt" ASC, "orderNumber" ASC
    LIMIT 1
  `;
  const number = matches[0]?.orderNumber;
  return {
    submissionFingerprint,
    possibleDuplicateOrderNumber:
      Number.isSafeInteger(number) && number > 0 ? number : null
  };
}

export const duplicateReviewWarning = (orderNumber: number): string =>
  `POSSIBLE DUPLICATE of order #${orderNumber} — held for dispatcher review. Confirm with the customer, then assign or cancel this order.`;

export function withDuplicateReviewWarning(notes: string | null | undefined, orderNumber: number | null | undefined): string | null {
  const text = notes?.trim() || "";
  if (!orderNumber) return text || null;
  const warning = duplicateReviewWarning(orderNumber);
  // Keep the warning first even if an edit contains an old copy further down.
  const remainder = text.split(warning).join("").trim();
  return remainder ? `${warning}\n${remainder}` : warning;
}

export function resolvedDuplicateReviewNotes(notes: string | null | undefined, orderNumber: number | null | undefined): string | null {
  if (!orderNumber) return notes?.trim() || null;
  const remainder = (notes || "").split(duplicateReviewWarning(orderNumber)).join("").trim();
  const resolved = `DUPLICATE REVIEW: dispatcher assigned this order after reviewing the possible match with order #${orderNumber}.`;
  return remainder ? `${resolved}\n${remainder}` : resolved;
}
