import type { Prisma } from "@prisma/client";

export const CHRISTMAS_CARD_YEAR = 2026;
// Midnight America/Toronto (EST) at both boundaries.
export const CHRISTMAS_CARD_START = Date.parse("2026-12-01T05:00:00Z");
export const CHRISTMAS_CARD_END = Date.parse("2027-01-01T05:00:00Z");
// Owner ended driver reminders after Christmas Day; keep the full reporting window above.
export const CHRISTMAS_CARD_REMINDERS_END = Date.parse("2026-12-26T05:00:00Z");
export function christmasCampaignActive(driverId: string, now: Date): boolean {
  // The driver-authenticated controller checks role; each lookup checks assignment.
  // Card decisions are shared across all drivers for the customer/campaign.
  return driverId.trim().length > 0 &&
    now.getTime() >= CHRISTMAS_CARD_START && now.getTime() < CHRISTMAS_CARD_REMINDERS_END;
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
  const driver = await tx.user.findUnique({
    where: { id: driverId }, select: { firstName: true, lastName: true }
  });
  const driverName = [driver?.firstName, driver?.lastName].filter(Boolean).join(" ").trim() || null;
  await tx.christmasCardDecision.create({
    data: { orderId, customerId: order.customerId, year: CHRISTMAS_CARD_YEAR, given, decidedAt: now,
      recordedByDriverId: driverId, recordedByDriverName: driverName, attributionSource: "AUTHENTICATED_DRIVER" }
  });
  return result(given ? "GIVEN" : "DECLINED");
}
