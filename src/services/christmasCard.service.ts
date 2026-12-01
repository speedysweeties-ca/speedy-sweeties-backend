import type { Prisma } from "@prisma/client";

// Existing verified account used by auto-dispatch; never trust a display name.
export const CHRISTMAS_CARD_DRIVER_ID = "e400eba6-841c-4f89-918b-2426af11e76e";
export const CHRISTMAS_CARD_YEAR = 2026;
// Midnight America/Toronto (EST) at both boundaries.
export const CHRISTMAS_CARD_START = Date.parse("2026-12-01T05:00:00Z");
export const CHRISTMAS_CARD_END = Date.parse("2027-01-01T05:00:00Z");
export function christmasCampaignActive(driverId: string, now: Date): boolean {
  return driverId === CHRISTMAS_CARD_DRIVER_ID &&
    now.getTime() >= CHRISTMAS_CARD_START && now.getTime() < CHRISTMAS_CARD_END;
}

export type CardStatus = "INACTIVE" | "UNAVAILABLE" | "REMIND" | "CONFIRM" | "GIVEN" | "DECLINED";
type Result = { status: CardStatus; httpStatus: number };
const result = (status: CardStatus, httpStatus = 200): Result => ({ status, httpStatus });

/** A separate optional operation: never blocks or changes delivery completion.
 * The privacy lock is shared with customer creation, updates and deletion.
 * Serializing confirmations under it also prevents simultaneous duplicate
 * confirmations across legacy profiles with the same normalized phone.
 */
export async function christmasCardForOrder(
  tx: Prisma.TransactionClient, driverId: string, orderId: string,
  given?: boolean, clock: () => Date = () => new Date()
): Promise<Result> {
  if (!christmasCampaignActive(driverId, clock())) return result("INACTIVE", given === undefined ? 200 : 403);
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(2601022)`;
  if (given !== undefined) {
    await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE`;
  }
  // Recheck time after waiting on locks.
  const now = clock();
  if (!christmasCampaignActive(driverId, now)) return result("INACTIVE", given === undefined ? 200 : 403);
  const order = await tx.order.findFirst({
    where: { id: orderId, assignedDriverId: driverId },
    select: {
      id: true, customerId: true, orderStatus: true, deliveredAt: true, privacyErasedAt: true,
      customer: { select: { normalizedPhone: true } }
    }
  });
  if (!order) return result("UNAVAILABLE", 404);
  const phone = order.customer?.normalizedPhone;
  if (!order.customerId || !phone || !/^\d{10,11}$/.test(phone) || order.privacyErasedAt ||
      order.orderStatus === "CANCELLED") return result("UNAVAILABLE", given === undefined ? 200 : 409);
  const completed = order.orderStatus === "DELIVERED";
  if (completed && (!order.deliveredAt || !christmasCampaignActive(driverId, order.deliveredAt))) {
    return result("UNAVAILABLE", given === undefined ? 200 : 409);
  }
  if (given !== undefined && !completed) return result("UNAVAILABLE", 409);
  const prior = await tx.christmasCardDecision.findFirst({
    where: {
      year: CHRISTMAS_CARD_YEAR, given: true,
      OR: [{ customerId: order.customerId }, { customer: { normalizedPhone: phone } }]
    }, select: { orderId: true }
  });
  if (prior) return result("GIVEN");
  const decision = await tx.christmasCardDecision.findUnique({
    where: { orderId }, select: { given: true }
  });
  if (decision) return result(decision.given ? "GIVEN" : "DECLINED");
  if (given === undefined) return result(completed ? "CONFIRM" : "REMIND");
  await tx.christmasCardDecision.create({
    data: { orderId, customerId: order.customerId, year: CHRISTMAS_CARD_YEAR, given, decidedAt: now }
  });
  return result(given ? "GIVEN" : "DECLINED");
}
