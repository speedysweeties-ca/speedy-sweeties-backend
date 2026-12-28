import { OrderSource, OrderStatus, Prisma } from "@prisma/client";
import { sendCustomerOrderNotification } from "./customerOrderNotification.service";
import { prisma } from "../lib/prisma";

const LOYALTY_TIME_ZONE = "America/Toronto";
const LOYALTY_DELIVERIES_PER_REWARD = 10;
const LOYALTY_ELIGIBLE_ORDER_SOURCES = new Set<OrderSource>([
  OrderSource.ANDROID_APP,
  OrderSource.IOS_APP
]);

type LoyaltyNotification =
  | "LOYALTY_REWARD_EARNED"
  | "LOYALTY_REWARD_APPLIED"
  | "LOYALTY_PROGRESS_UPDATE"
  | null;

export type LoyaltyMutationResult = {
  customerFound: boolean;
  progressIncreased: boolean;
  rewardEarned: boolean;
  rewardRedeemed: boolean;
  monthReset: boolean;
  completedOrders: number;
  notification: LoyaltyNotification;
  notificationShouldBeAttempted: boolean;
};

type LockedLoyaltyCustomer = {
  id: string;
  recurringDriverNotes: string | null;
  loyaltyCompletedOrders: number;
  loyaltyProgressMonth: string | null;
  loyaltyRewardsEarned: number;
  loyaltyRewardsUsed: number;
  loyaltyRewardBalance: number;
  loyaltyFreeDelivery: boolean;
};

const loyaltyCustomerSelect = {
  id: true,
  recurringDriverNotes: true,
  loyaltyCompletedOrders: true,
  loyaltyProgressMonth: true,
  loyaltyRewardsEarned: true,
  loyaltyRewardsUsed: true,
  loyaltyRewardBalance: true,
  loyaltyFreeDelivery: true
} satisfies Prisma.CustomerSelect;

export const getCurrentLoyaltyMonth = (date: Date = new Date()): string => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: LOYALTY_TIME_ZONE,
    year: "numeric",
    month: "2-digit"
  }).formatToParts(date);

  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;

  if (!year || !month) {
    throw new Error("Unable to determine the current loyalty calendar month.");
  }

  return `${year}-${month}`;
};

const noCustomerResult = (): LoyaltyMutationResult => ({
  customerFound: false,
  progressIncreased: false,
  rewardEarned: false,
  rewardRedeemed: false,
  monthReset: false,
  completedOrders: 0,
  notification: null,
  notificationShouldBeAttempted: false
});

const noMutationResultForCustomer = (
  customer: LockedLoyaltyCustomer
): LoyaltyMutationResult => ({
  ...noCustomerResult(),
  customerFound: true,
  completedOrders: customer.loyaltyCompletedOrders
});

export const isLoyaltyEligibleOrderSource = (
  orderSource: OrderSource | null | undefined
): boolean => {
  return (
    orderSource !== null &&
    orderSource !== undefined &&
    LOYALTY_ELIGIBLE_ORDER_SOURCES.has(orderSource)
  );
};

/**
 * PostgreSQL row locks are transaction-scoped and therefore serialize this customer's
 * loyalty decisions across every Render process, not merely within one Node process.
 */
export const lockCustomerLoyalty = async (
  tx: Prisma.TransactionClient,
  customerId: string
): Promise<LockedLoyaltyCustomer | null> => {
  const lockedRows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id"
    FROM "Customer"
    WHERE "id" = ${customerId}
    FOR UPDATE
  `;

  if (lockedRows.length === 0) return null;

  return tx.customer.findUnique({
    where: { id: customerId },
    select: loyaltyCustomerSelect
  });
};

const resetLoyaltyMonthIfNeeded = async (
  tx: Prisma.TransactionClient,
  customer: LockedLoyaltyCustomer,
  now: Date
): Promise<{ customer: LockedLoyaltyCustomer; monthReset: boolean }> => {
  const currentMonth = getCurrentLoyaltyMonth(now);

  if (customer.loyaltyProgressMonth === currentMonth) {
    return { customer, monthReset: false };
  }

  const updatedCustomer = await tx.customer.update({
    where: { id: customer.id },
    data: {
      loyaltyCompletedOrders: 0,
      loyaltyProgressMonth: currentMonth
    },
    select: loyaltyCustomerSelect
  });

  return { customer: updatedCustomer, monthReset: true };
};

/**
 * Runs inside the caller's order-creation transaction. A reward is removed only if
 * that enclosing transaction commits the order successfully.
 */
export const redeemFreeDeliveryRewardForOrder = async (
  tx: Prisma.TransactionClient,
  customerId: string,
  orderSource: OrderSource,
  now: Date = new Date()
): Promise<{ customer: LockedLoyaltyCustomer | null; result: LoyaltyMutationResult }> => {
  if (!isLoyaltyEligibleOrderSource(orderSource)) {
    const customer = await tx.customer.findUnique({
      where: { id: customerId },
      select: loyaltyCustomerSelect
    });

    return {
      customer,
      result: customer ? noMutationResultForCustomer(customer) : noCustomerResult()
    };
  }

  const lockedCustomer = await lockCustomerLoyalty(tx, customerId);
  if (!lockedCustomer) {
    return { customer: null, result: noCustomerResult() };
  }

  const { customer, monthReset } = await resetLoyaltyMonthIfNeeded(
    tx,
    lockedCustomer,
    now
  );

  if (customer.loyaltyRewardBalance <= 0) {
    return {
      customer,
      result: {
        customerFound: true,
        progressIncreased: false,
        rewardEarned: false,
        rewardRedeemed: false,
        monthReset,
        completedOrders: customer.loyaltyCompletedOrders,
        notification: null,
        notificationShouldBeAttempted: false
      }
    };
  }

  const nextRewardBalance = customer.loyaltyRewardBalance - 1;
  const updatedCustomer = await tx.customer.update({
    where: { id: customer.id },
    data: {
      loyaltyRewardBalance: nextRewardBalance,
      loyaltyRewardsUsed: { increment: 1 },
      loyaltyFreeDelivery: nextRewardBalance > 0
    },
    select: loyaltyCustomerSelect
  });

  return {
    customer: updatedCustomer,
    result: {
      customerFound: true,
      progressIncreased: false,
      rewardEarned: false,
      rewardRedeemed: true,
      monthReset,
      completedOrders: updatedCustomer.loyaltyCompletedOrders,
      notification: "LOYALTY_REWARD_APPLIED",
      notificationShouldBeAttempted: true
    }
  };
};

/**
 * Called in the transaction that changes the order to CANCELLED. That update
 * holds the order row lock (the same lock used by delivery completion). Restore
 * the original customer's reward, even if staff subsequently edited the contact.
 * The customer lock also serializes this credit with new reward redemptions.
 */
export const restoreCancelledOrderLoyalty = async (
  tx: Prisma.TransactionClient,
  orderId: string,
  now: Date = new Date()
): Promise<boolean> => {
  const redemption = await tx.orderLoyaltyRedemption.findUnique({
    where: { orderId },
    include: { order: { select: { orderStatus: true } } }
  });
  if (!redemption || redemption.refundedAt || !redemption.customerId ||
      redemption.order.orderStatus !== OrderStatus.CANCELLED) return false;

  const customer = await lockCustomerLoyalty(tx, redemption.customerId);
  if (!customer) return false; // Privacy deletion must never recreate a customer.

  const claimed = await tx.orderLoyaltyRedemption.updateMany({
    where: { orderId, customerId: customer.id, refundedAt: null },
    data: { refundedAt: now }
  });
  if (claimed.count !== 1) return false;

  await tx.customer.update({
    where: { id: customer.id },
    data: {
      loyaltyRewardBalance: { increment: 1 },
      // Preserve nonnegative counters even if an older manual correction reset it.
      loyaltyRewardsUsed: Math.max(0, customer.loyaltyRewardsUsed - 1),
      loyaltyFreeDelivery: true
    }
  });
  // Restoring an earned reward neither earns delivery progress nor resets a month.
  return true;
};

export const recordDeliveredOrderLoyalty = async (
  customerId: string | null,
  orderSource: OrderSource,
  now: Date = new Date()
): Promise<LoyaltyMutationResult> => prisma.$transaction(tx =>
  recordDeliveredOrderLoyaltyInTransaction(tx, customerId, orderSource, now)
);

export const recordDeliveredOrderLoyaltyInTransaction = async (
  tx: Prisma.TransactionClient,
  customerId: string | null,
  orderSource: OrderSource,
  now: Date = new Date()
): Promise<LoyaltyMutationResult> => {
  if (!customerId || !isLoyaltyEligibleOrderSource(orderSource)) {
    return noCustomerResult();
  }

  const lockedCustomer = await lockCustomerLoyalty(tx, customerId);
  if (!lockedCustomer) return noCustomerResult();

  const { customer, monthReset } = await resetLoyaltyMonthIfNeeded(
    tx,
    lockedCustomer,
    now
  );
  const nextCompletedOrders = customer.loyaltyCompletedOrders + 1;

  if (nextCompletedOrders >= LOYALTY_DELIVERIES_PER_REWARD) {
    const updatedCustomer = await tx.customer.update({
      where: { id: customer.id },
      data: {
        loyaltyCompletedOrders: 0,
        loyaltyProgressMonth: getCurrentLoyaltyMonth(now),
        loyaltyRewardsEarned: { increment: 1 },
        loyaltyRewardBalance: { increment: 1 },
        loyaltyFreeDelivery: true
      },
      select: loyaltyCustomerSelect
    });

    return {
      customerFound: true,
      progressIncreased: true,
      rewardEarned: true,
      rewardRedeemed: false,
      monthReset,
      completedOrders: updatedCustomer.loyaltyCompletedOrders,
      notification: "LOYALTY_REWARD_EARNED",
      notificationShouldBeAttempted: true
    };
  }

  const updatedCustomer = await tx.customer.update({
    where: { id: customer.id },
    data: {
      loyaltyCompletedOrders: nextCompletedOrders,
      loyaltyProgressMonth: getCurrentLoyaltyMonth(now)
    },
    select: loyaltyCustomerSelect
  });

  return {
    customerFound: true,
    progressIncreased: true,
    rewardEarned: false,
    rewardRedeemed: false,
    monthReset,
    completedOrders: updatedCustomer.loyaltyCompletedOrders,
    notification: "LOYALTY_PROGRESS_UPDATE",
    notificationShouldBeAttempted: true
  };
};

export const getCustomerLoyaltySnapshot = async (
  customerId: string,
  now: Date = new Date()
): Promise<LockedLoyaltyCustomer | null> => {
  return prisma.$transaction(async (tx) => {
    const lockedCustomer = await lockCustomerLoyalty(tx, customerId);
    if (!lockedCustomer) return null;

    return (await resetLoyaltyMonthIfNeeded(tx, lockedCustomer, now)).customer;
  });
};

export const sendCustomerLoyaltyNotification = async (orderId: string, result: LoyaltyMutationResult): Promise<void> => {
  if (!result.notificationShouldBeAttempted || !result.notification) return;
  await sendCustomerOrderNotification(orderId, result.notification);
};
