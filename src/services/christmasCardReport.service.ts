import type { Prisma } from "@prisma/client";
import { CHRISTMAS_CARD_YEAR, CHRISTMAS_CARD_START, CHRISTMAS_CARD_END } from "./christmasCard.service";
import { SYNTHETIC_CANCELLATION_REASON } from "./syntheticOrderSafety.service";

export type CardReportFilter = "ALL" | "GIVEN" | "NOT_RECORDED";
const phoneKey = (value: string | null | undefined) => {
  const digits = (value ?? "").replace(/\D/g, "");
  const national = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  return /^\d{10}$/.test(national) ? national : null;
};
type Card = {
  givenAt: Date; driverId: string | null; driverName: string | null;
  attributionSource: string | null; orderNumber: number;
};
export type CardReportRow = {
  key: string; customerName: string; phone: string; address: string;
  orderCount: number; deliveredCount: number; cancelledCount: number;
  lastOrderedAt: Date; card: Card | null;
};

/** Called inside a repeatable-read transaction so totals and card status agree.
 * Bounded to the single 2026 campaign. No background job or copied customer table.
 */
export async function christmasCardReport(tx: Prisma.TransactionClient,
  options: { status: CardReportFilter; search: string; page: number }, now = new Date()) {
  const through = new Date(Math.min(now.getTime(), CHRISTMAS_CARD_END));
  const orders = await tx.order.findMany({
    where: {
      createdAt: { gte: new Date(CHRISTMAS_CARD_START), lt: through }, privacyErasedAt: null,
      OR: [{ cancellationReason: null }, { cancellationReason: { not: SYNTHETIC_CANCELLATION_REASON } }]
    },
    select: {
      id: true, customerId: true, customerName: true, phone: true, addressLine1: true,
      unitNumber: true, city: true, createdAt: true, orderStatus: true,
      customer: { select: { normalizedPhone: true } }
    }, orderBy: [{ createdAt: "desc" }, { id: "asc" }]
  });
  const decisions = await tx.christmasCardDecision.findMany({
    where: { year: CHRISTMAS_CARD_YEAR, given: true, order: { privacyErasedAt: null } },
    select: {
      customerId: true, decidedAt: true, recordedByDriverId: true, recordedByDriverName: true,
      attributionSource: true, customer: { select: { normalizedPhone: true } },
      order: { select: { orderNumber: true, assignedDriverId: true, assignedDriver: { select: { firstName: true, lastName: true } } } }
    }, orderBy: [{ decidedAt: "asc" }, { orderId: "asc" }]
  });
  const byCustomer = new Map<string, Card>();
  const byPhone = new Map<string, Card>();
  for (const decision of decisions) {
    // A previous API instance can still save a legacy decision during rollout.
    // Read its historical assignment rather than inventing an authenticated actor.
    const historical = !decision.attributionSource;
    const assigned = decision.order.assignedDriver;
    const historicalName = [assigned?.firstName, assigned?.lastName].filter(Boolean).join(" ").trim() || null;
    const card: Card = { givenAt: decision.decidedAt, driverId: decision.recordedByDriverId ?? (historical ? decision.order.assignedDriverId : null),
      driverName: historical ? historicalName : decision.recordedByDriverName,
      attributionSource: historical && decision.order.assignedDriverId ? "ORDER_ASSIGNMENT" : decision.attributionSource,
      orderNumber: decision.order.orderNumber };
    if (!byCustomer.has(decision.customerId)) byCustomer.set(decision.customerId, card);
    const phone = phoneKey(decision.customer.normalizedPhone);
    if (phone && !byPhone.has(phone)) byPhone.set(phone, card);
  }
  const grouped = new Map<string, CardReportRow>();
  for (const order of orders) {
    const phone = phoneKey(order.customer?.normalizedPhone) ?? phoneKey(order.phone);
    const key = phone ? `phone:${phone}` : order.customerId ? `customer:${order.customerId}` : `order:${order.id}`;
    const card = (order.customerId ? byCustomer.get(order.customerId) : undefined) ?? (phone ? byPhone.get(phone) : undefined) ?? null;
    let row = grouped.get(key);
    if (!row) {
      row = { key, customerName: order.customerName, phone: order.phone,
        address: [order.addressLine1, order.unitNumber ? `Unit ${order.unitNumber}` : null, order.city].filter(Boolean).join(", "),
        orderCount: 0, deliveredCount: 0, cancelledCount: 0, lastOrderedAt: order.createdAt, card };
      grouped.set(key, row);
    }
    if (card && (!row.card || card.givenAt < row.card.givenAt)) row.card = card;
    row.orderCount++;
    if (order.orderStatus === "DELIVERED") row.deliveredCount++;
    if (order.orderStatus === "CANCELLED") row.cancelledCount++;
  }
  const all = [...grouped.values()];
  const received = all.filter(row => row.card).length;
  const search = options.search.toLocaleLowerCase("en-CA");
  const digits = options.search.replace(/\D/g, "");
  const rows = all.filter(row =>
    (options.status === "ALL" || (options.status === "GIVEN" ? !!row.card : !row.card)) &&
    (!search || [row.customerName, row.phone, row.address, row.card?.driverName ?? ""].some(value => value.toLocaleLowerCase("en-CA").includes(search)) ||
      (digits.length >= 3 && row.phone.replace(/\D/g, "").includes(digits)))
  ).sort((a, b) => a.customerName.localeCompare(b.customerName, "en-CA") || a.key.localeCompare(b.key));
  const pageSize = 50;
  return { year: CHRISTMAS_CARD_YEAR, start: new Date(CHRISTMAS_CARD_START), through,
    summary: { customers: all.length, received, notRecorded: all.length - received },
    total: rows.length, page: options.page, pageSize,
    customers: rows.slice((options.page - 1) * pageSize, options.page * pageSize) };
}
