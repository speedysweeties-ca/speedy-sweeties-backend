import { logDiagnostic, setDiagnosticOrder } from "../utils/operationalDiagnostics";
import { customerDriverFirstName } from "../utils/customerDriverName";
import { sameCivicAddress } from "../utils/addressAccess";
import { precheckSyntheticOrder, reserveSyntheticOrder, finishSyntheticOrder, assertOrdinaryOrderContact } from "../services/syntheticOrderSafety.service";
import { Request, Response } from "express";
import { rememberOrderAddress } from "../services/customerSavedAddress.service";
import { getVerifiedDeliveryAddress } from "../services/verifiedDeliveryAddress.service";
import { assertPrivacyOrderAllowed } from "../services/privacyGuards.service";
import { createHash, randomBytes } from "crypto";
import {
  Prisma,
  OrderSource,
  OrderStatus,
  OrderPriority,
  PaymentMethod,
  UserRole
} from "@prisma/client";

import { sendDriverAssignmentNotification } from "../services/driverAssignmentNotification.service";
import { normalizePickupTypeOrUnknown } from "../constants/pickupTypes";
import { prisma } from "../lib/prisma";
import { signCustomerLoyaltyToken } from "../utils/jwt";
import { isBusinessConfirmedClosed } from "./business.controller";
import { findDuplicateOrderReview, withDuplicateReviewWarning } from "../services/duplicateOrderReview.service";
import {
  isDriverLocationFresh
} from "../utils/driverFreshness";
import {
  createDeliveryAddressFingerprint,
  DeliveryAddressInput,
  DeliveryAddressValidationError,
  DeliveryLocationData,
  geocodeDeliveryAddress
} from "../services/deliveryGeocoding.service";
import {
  combineOrderNotes,
  persistSubmittedRecurringDriverNotes,
  resolveRecurringDriverNotes
} from "../services/recurringDriverNotes.service";
import {
  getCurrentLoyaltyMonth,
  redeemFreeDeliveryRewardForOrder,
  restoreCancelledOrderLoyalty,
  sendCustomerLoyaltyNotification
} from "../services/loyalty.service";
import { getFirstDispatchAttribution } from "../utils/dispatchAttribution";
import {
  CatalogCreator,
  CUSTOMER_CATALOG_CREATOR,
  getRequestStaffCatalogCreator
} from "../utils/catalogCreator";
import { resolveOrderSourceAttribution } from "../utils/orderSourceAttribution";
import {
  autoDispatchCreatedOrderWithPickupPlan,
  shouldNotifyAutoDispatchedDriver
} from "../services/autoDispatchPickupPlan.service";
import {
  evaluateOrderStatusTransition,
  INITIAL_ORDER_STATUS
} from "../services/orderStateTransition.service";
import {
  CompatiblePaymentMethod,
  normalizePaymentMethod
} from "../utils/paymentMethod";
import { buildCustomerLookupWhere } from "../utils/customerIdentity";
import { isFirstCustomerOrder, isWelcomeFlyerItem, welcomeFlyerItem } from "../services/welcomeFlyer.service";
import { normalizeManualEntryStartedAt } from "../services/dispatcherPerformanceTracking.service";
import {
  getGoogleLiveTrafficEnabled,
  saveGoogleLiveTrafficEnabled
} from "../services/googleLiveTrafficSettings.service";

/* ================= TYPES ================= */

type IdParams = {
  id: string;
};

type TrackingTokenParams = {
  token: string;
};

type UpdateStatusBody = {
  orderStatus: OrderStatus;
  cancellationReason?: string;
};

type UpdatePriorityBody = {
  priority: OrderPriority;
};

type AutoDispatchSettingsBody = {
  enabled: boolean;
};

type GoogleLiveTrafficSettingsBody = {
  enabled: boolean;
};

type CreateOrderItemInput = {
  name: string;
  quantity: number;
  unitPrice?: number;
  totalPrice?: number;
};

type UpdateOrderItemInput = {
  name: string;
  quantity: number;
  unitPrice?: number;
  totalPrice?: number;
  price?: number;
};

type UpdateOrderDetailsBody = {
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  addressLine1: string;
  unitNumber?: string | null;
  buzzCode?: string | null;
  city: string;
  province: string;
  additionalNotes?: string | null;
  paymentMethod: CompatiblePaymentMethod;
  items: UpdateOrderItemInput[];
};

type PickupRoutingSummary = {
  requiredPickupTypes: string[];
  unknownItemCount: number;
};

/* ================= HELPERS ================= */

const orderInclude = {
  items: true,
  assignedDriver: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      email: true
    }
  },
  dispatchedBy: {
    select: {
      firstName: true,
      lastName: true
    }
  },
  pickupStops: {
    orderBy: { sequence: "asc" },
    select: {
      id: true,
      pickupType: true,
      sequence: true,
      plannedForDriverId: true,
      selectionSource: true,
      storeName: true,
      addressLine1: true,
      city: true,
      province: true,
      latitude: true,
      longitude: true,
      etaSeconds: true,
      distanceMeters: true,
      projectedArrivalAt: true,
      hoursSource: true,
      closingDate: true,
      closingTime: true,
      closingBufferMinutes: true
    }
  }
} satisfies Prisma.OrderInclude;

const publicTrackingOrderInclude = {
  digitalReceipt: {
    select: {
      grandTotal: true
    }
  },
  assignedDriver: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      latitude: true,
      longitude: true,
      lastSeenAt: true,
      locationUpdatedAt: true
    }
  }
} satisfies Prisma.OrderInclude;

type PublicTrackingOrder = Prisma.OrderGetPayload<{
  include: typeof publicTrackingOrderInclude;
}>;

const TRACKING_TOKEN_LIFETIME_MS = 48 * 60 * 60 * 1000;

const createTrackingCredential = (): {
  token: string;
  hash: string;
  expiresAt: Date;
} => {
  const token = randomBytes(32).toString("base64url");

  return {
    token,
    hash: createHash("sha256").update(token).digest("hex"),
    expiresAt: new Date(Date.now() + TRACKING_TOKEN_LIFETIME_MS)
  };
};

const normalize = (value: string) => value.trim().toLowerCase();

const normalizePhone = (value: string) => value.replace(/\D/g, "");

const normalizeAddressAccessField = (value: unknown): string | null => {
  if (typeof value !== "string") return null;

  const cleaned = value.trim();
  return cleaned || null;
};

const summarizePickupRouting = (
  pickupTypes: Array<string | null | undefined>
): PickupRoutingSummary => {
  const requiredPickupTypes = new Set<string>();
  let unknownItemCount = 0;

  for (const pickupTypeValue of pickupTypes) {
    const pickupType = normalizePickupTypeOrUnknown(pickupTypeValue);

    if (pickupType === "UNKNOWN") {
      unknownItemCount += 1;
      continue;
    }

    requiredPickupTypes.add(pickupType);
  }

  return {
    requiredPickupTypes: Array.from(requiredPickupTypes).sort((a, b) =>
      a.localeCompare(b)
    ),
    unknownItemCount
  };
};

const logPickupRoutingAdvisory = (
  orderNumber: number,
  pickupRouting: PickupRoutingSummary
): void => {
  const requiredTypesText =
    pickupRouting.requiredPickupTypes.length > 0
      ? pickupRouting.requiredPickupTypes.join(", ")
      : "NONE";

  console.log(
    `[Pickup Routing Advisory] Order #${orderNumber}: required pickup types = ${requiredTypesText}; unknown item(s) = ${pickupRouting.unknownItemCount}.`
  );
};

const getItemPrice = (item: UpdateOrderItemInput): number => {
  return item.unitPrice ?? item.price ?? 0;
};

const expandCreateOrderItems = (
  items: CreateOrderItemInput[]
): CreateOrderItemInput[] => {
  const expandedItems: CreateOrderItemInput[] = [];

  for (const item of items) {
    if (!item.name || typeof item.name !== "string") continue;

    const splitNames = item.name
      .split(",")
      .map((name) => name.trim())
      .filter(Boolean);

    if (splitNames.length === 0) continue;

    for (const name of splitNames) {
      expandedItems.push({
        name,
        quantity: item.quantity || 1,
        unitPrice: item.unitPrice ?? 0,
        totalPrice: item.totalPrice ?? 0
      });
    }
  }

  return expandedItems;
};

const hasAppFcmToken = (fcmToken: string | null | undefined): boolean => {
  return typeof fcmToken === "string" && fcmToken.trim().length > 0;
};

const receiptTotalToNumber = (value: unknown): number | null => {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  const numberValue = Number(value);

  if (Number.isNaN(numberValue) || numberValue <= 0) {
    return null;
  }

  return Number(numberValue.toFixed(2));
};

/* ================= AUTO DISPATCH ================= */

const AUTO_DISPATCH_SETTING_KEY = "autoDispatchEnabled";

const isAutoDispatchHardDisabledByEnv = (): boolean => {
  const value = process.env.AUTO_DISPATCH_ENABLED;

  if (!value) {
    return false;
  }

  return ["false", "0", "off", "no"].includes(value.trim().toLowerCase());
};

const settingValueToBoolean = (value: string | null | undefined): boolean => {
  if (!value) {
    return true;
  }

  return value.trim().toLowerCase() !== "false";
};

const getAutoDispatchEnabledForTransaction = async (
  tx: Prisma.TransactionClient
): Promise<boolean> => {
  if (isAutoDispatchHardDisabledByEnv()) {
    return false;
  }

  const setting = await tx.systemSetting.findUnique({
    where: { key: AUTO_DISPATCH_SETTING_KEY },
    select: { value: true }
  });

  return settingValueToBoolean(setting?.value);
};

const getAutoDispatchEnabled = async (): Promise<boolean> => {
  if (isAutoDispatchHardDisabledByEnv()) {
    return false;
  }

  const setting = await prisma.systemSetting.findUnique({
    where: { key: AUTO_DISPATCH_SETTING_KEY },
    select: { value: true }
  });

  return settingValueToBoolean(setting?.value);
};

const saveAutoDispatchEnabled = async (enabled: boolean): Promise<boolean> => {
  await prisma.systemSetting.upsert({
    where: { key: AUTO_DISPATCH_SETTING_KEY },
    update: { value: enabled ? "true" : "false" },
    create: {
      key: AUTO_DISPATCH_SETTING_KEY,
      value: enabled ? "true" : "false"
    }
  });

  return getAutoDispatchEnabled();
};

/* ================= CONTROLLERS ================= */

export const getAutoDispatchSettingsController = async (
  _req: Request,
  res: Response
): Promise<void> => {
  const enabled = await getAutoDispatchEnabled();

  res.status(200).json({
    success: true,
    routeVersion: "orders-settings-auto-dispatch-v2",
    enabled,
    autoDispatchEnabled: enabled,
    autoDispatch: {
      enabled
    }
  });
};

export const updateAutoDispatchSettingsController = async (
  req: Request<{}, {}, AutoDispatchSettingsBody>,
  res: Response
): Promise<void> => {
  const { enabled } = req.body;

  if (typeof enabled !== "boolean") {
    res.status(400).json({
      success: false,
      message: "enabled must be true or false"
    });
    return;
  }

  const finalEnabled = await saveAutoDispatchEnabled(enabled);

  res.status(200).json({
    success: true,
    routeVersion: "orders-settings-auto-dispatch-v2",
    message: finalEnabled
      ? "Auto-dispatch is now turned on"
      : "Auto-dispatch is now turned off",
    enabled: finalEnabled,
    autoDispatchEnabled: finalEnabled,
    autoDispatch: {
      enabled: finalEnabled
    }
  });
};

export const getGoogleLiveTrafficSettingsController = async (
  _req: Request,
  res: Response
): Promise<void> => {
  const enabled = await getGoogleLiveTrafficEnabled();

  res.status(200).json({
    success: true,
    routeVersion: "orders-settings-google-live-traffic-v1",
    enabled,
    googleLiveTrafficEnabled: enabled,
    routingMode: enabled
      ? "GOOGLE_LIVE_TRAFFIC"
      : "FREE_COORDINATE_ESTIMATE"
  });
};

export const updateGoogleLiveTrafficSettingsController = async (
  req: Request<{}, {}, GoogleLiveTrafficSettingsBody>,
  res: Response
): Promise<void> => {
  const { enabled } = req.body;

  if (typeof enabled !== "boolean") {
    res.status(400).json({
      success: false,
      message: "enabled must be true or false"
    });
    return;
  }

  const finalEnabled = await saveGoogleLiveTrafficEnabled(enabled);

  res.status(200).json({
    success: true,
    routeVersion: "orders-settings-google-live-traffic-v1",
    message: finalEnabled
      ? "Google Live Traffic is now turned on"
      : "Google Live Traffic is now turned off; routing uses free coordinate estimates",
    enabled: finalEnabled,
    googleLiveTrafficEnabled: finalEnabled,
    routingMode: finalEnabled
      ? "GOOGLE_LIVE_TRAFFIC"
      : "FREE_COORDINATE_ESTIMATE"
  });
};

type CreateOrderOptions = {
  syntheticRequired?: boolean;
  bypassBusinessHours: boolean;
  acceptRecurringDriverNotes: boolean;
  catalogCreator: CatalogCreator;
  orderSourceOverride?: OrderSource;
  createdByUserId?: string;
  onOrderCreated?: (tx: Prisma.TransactionClient, orderId: string) => Promise<void>;
};

const normalizeAttributionValue = (
  value: unknown,
  lowercase = false
): string | null => {
  if (typeof value !== "string") return null;
  const cleaned = value.trim();
  if (!cleaned) return null;
  return lowercase ? cleaned.toLowerCase() : cleaned;
};

const sendDeliveryAddressValidationError = (
  error: unknown,
  res: Response
): boolean => {
  if (!(error instanceof DeliveryAddressValidationError)) return false;

  res.status(400).json({
    success: false,
    code: error.code,
    message: error.message
  });
  return true;
};

const createOrder = async (
  req: Request,
  res: Response,
  options: CreateOrderOptions
): Promise<void> => {
  logDiagnostic({ event: "ORDER_CREATE", outcome: "started" });
  if (
    !options.bypassBusinessHours &&
    (await isBusinessConfirmedClosed())
  ) {
    logDiagnostic({ event: "ORDER_CREATE", outcome: "rejected", reason: "BUSINESS_CLOSED" });
    res.status(409).json({
      success: false,
      message: "Ordering is currently unavailable while Speedy Sweeties is closed."
    });
    return;
  }

  const {
    customerName,
    customerPhone,
    customerEmail,
    addressLine1,
    unitNumber,
    buzzCode,
    city,
    province,
    items,
    paymentMethod,
    additionalNotes,
    deliveryInstructions,
    notes,
    dispatcherNotes,
    recurringDriverNotes,
    manualEntryStartedAt,
    fcmToken,
    orderSource,
    utmSource,
    utmMedium,
    utmCampaign,
    utmContent,
    utmTerm,
    referralCode
  } = req.body;

  await precheckSyntheticOrder(prisma, req.body, options.syntheticRequired === true);

  const recurringDriverNotesSubmitted =
    options.acceptRecurringDriverNotes &&
    Object.prototype.hasOwnProperty.call(req.body, "recurringDriverNotes");

  const appFcmToken = hasAppFcmToken(fcmToken) ? String(fcmToken).trim() : null;
  const resolvedOrderSource = resolveOrderSourceAttribution({
    requestedSource: orderSource,
    requestOrigin: req.headers?.origin,
    override: options.orderSourceOverride
  });

  const deliveryAddress: DeliveryAddressInput = {
    addressLine1,
    city,
    province
  };
  let deliveryLocation: DeliveryLocationData;

  try {
    deliveryLocation = resolvedOrderSource === OrderSource.WEBFLOW
      ? await getVerifiedDeliveryAddress(deliveryAddress)
      : await geocodeDeliveryAddress(deliveryAddress);
    if (resolvedOrderSource === OrderSource.WEBFLOW && deliveryLocation.geocodeStatus !== "VERIFIED") {
      res.status(503).json({ success: false, code: "ADDRESS_CHECK_UNAVAILABLE",
        message: "Address checking is temporarily unavailable. Please try again or call 519-826-8097 to order." });
      return;
    }
  } catch (error) {
    if (sendDeliveryAddressValidationError(error, res)) return;
    throw error;
  }

  const normalizedEmail = customerEmail ? normalize(customerEmail) : null;
  const normalizedPhone = normalizePhone(customerPhone);
  const normalizedName = normalize(customerName);
  const normalizedUnitNumber = normalizeAddressAccessField(unitNumber);
  const normalizedBuzzCode = normalizeAddressAccessField(buzzCode);
  const unitNumberSubmitted = Object.prototype.hasOwnProperty.call(
    req.body,
    "unitNumber"
  );
  const buzzCodeSubmitted = Object.prototype.hasOwnProperty.call(
    req.body,
    "buzzCode"
  );
  const civicAddressSnapshot = {
    addressLine1: addressLine1.trim(),
    city: city.trim(),
    province: province.trim()
  };
  const orderAddressSnapshot = {
    ...civicAddressSnapshot,
    unitNumber: normalizedUnitNumber,
    buzzCode: normalizedBuzzCode
  };

  const incomingItems: CreateOrderItemInput[] = Array.isArray(items) ? items : [];
  const requestedItems = expandCreateOrderItems(incomingItems).filter(item => !isWelcomeFlyerItem(item));
  if (requestedItems.length === 0) {
    res.status(400).json({ success: false, message: "Add at least one item to the order. The welcome flyer is added automatically." });
    return;
  }

  const transactionResult = await prisma.$transaction(async (tx) => {
    await assertPrivacyOrderAllowed(tx, normalizedPhone);
    const syntheticPolicy = await reserveSyntheticOrder(tx, req.body, options.syntheticRequired === true);
    if (syntheticPolicy && options.onOrderCreated) {
      throw new Error("Synthetic safety does not permit external integration callbacks.");
    }
    // Staff-entered and protected synthetic orders keep their existing workflow.
    // The shared lock serializes matching/creation across concurrent submissions.
    const duplicateReview = !syntheticPolicy && !options.bypassBusinessHours
      ? await findDuplicateOrderReview(tx, req.body)
      : null;
    // Resolve only after the shared order/privacy lock, so concurrent first orders
    // cannot both create a customer or both receive the welcome flyer.
    const matchedCustomer = syntheticPolicy ? null : await tx.customer.findFirst({
      where: buildCustomerLookupWhere({ normalizedPhone, normalizedEmail }),
      select: { id: true, addressLine1: true, city: true, province: true }
    });
    const keepOmittedAccess = sameCivicAddress(matchedCustomer, civicAddressSnapshot);
    const customerAddressUpdate = {
      ...civicAddressSnapshot,
      ...(unitNumberSubmitted || !keepOmittedAccess ? { unitNumber: normalizedUnitNumber } : {}),
      ...(buzzCodeSubmitted || !keepOmittedAccess ? { buzzCode: normalizedBuzzCode } : {})
    };
    const customerId =
      (syntheticPolicy ? syntheticPolicy.customerId : matchedCustomer?.id) ??
      (await tx.customer.create({
        data: {
          ...(syntheticPolicy ? { smsMarketingOptOut: true, smsMarketingOptOutAt: new Date() } : {}),
          fullName: customerName.trim(),
          normalizedFullName: normalizedName,
          phone: customerPhone.trim(),
          normalizedPhone,
          email: normalizedEmail,
          normalizedEmail,
          ...orderAddressSnapshot,
          loyaltyProgressMonth: getCurrentLoyaltyMonth(),
          dispatcherNotes:
            typeof dispatcherNotes === "string" ? dispatcherNotes.trim() : null
        }
      })).id;

    const loyaltyRedemption = await redeemFreeDeliveryRewardForOrder(
      tx,
      customerId,
      resolvedOrderSource
    );
    const customer = loyaltyRedemption.customer;

    if (!customer) {
      throw new Error("Customer disappeared before loyalty redemption could be completed.");
    }

    const includeWelcomeFlyer = !syntheticPolicy &&
      await isFirstCustomerOrder(tx, customer.id, normalizedPhone);
    const rawItems: CreateOrderItemInput[] = includeWelcomeFlyer
      ? [...requestedItems, welcomeFlyerItem()]
      : requestedItems;

    const recurringDriverNotesPlan = resolveRecurringDriverNotes({
      isManualOrder: options.acceptRecurringDriverNotes,
      submitted: recurringDriverNotesSubmitted,
      submittedValue: recurringDriverNotes,
      storedValue: customer.recurringDriverNotes
    });
    const finalNotes = combineOrderNotes(
      [
        recurringDriverNotesPlan.snapshot,
        additionalNotes,
        deliveryInstructions,
        notes,
        loyaltyRedemption.result.rewardRedeemed
          ? "LOYALTY REWARD: Customer earned free delivery. Subtract $12 from this order and let the customer know delivery is free."
          : null
      ],
      options.acceptRecurringDriverNotes
    );

    const trackingCredential = createTrackingCredential();

    const createdOrder = await tx.order.create({
      data: {
        customerId: customer.id,
        customerName: customerName.trim(),
        phone: customerPhone.trim(),
        email: customerEmail.trim().toLowerCase(),
        ...orderAddressSnapshot,
        itemsText: rawItems.map((i) => `${i.quantity}x ${i.name}`).join(", "),
        additionalNotes: withDuplicateReviewWarning(finalNotes, duplicateReview?.possibleDuplicateOrderNumber),
        submissionFingerprint: duplicateReview?.submissionFingerprint ?? null,
        duplicateReviewRequired: duplicateReview?.possibleDuplicateOrderNumber != null,
        possibleDuplicateOrderNumber: duplicateReview?.possibleDuplicateOrderNumber ?? null,
        paymentMethod: normalizePaymentMethod(paymentMethod),
        orderSource: resolvedOrderSource,
        utmSource: normalizeAttributionValue(utmSource, true),
        utmMedium: normalizeAttributionValue(utmMedium, true),
        utmCampaign: normalizeAttributionValue(utmCampaign),
        utmContent: normalizeAttributionValue(utmContent),
        utmTerm: normalizeAttributionValue(utmTerm),
        referralCode: normalizeAttributionValue(referralCode, true),
        orderStatus: INITIAL_ORDER_STATUS,
        priority: OrderPriority.NORMAL,
        createdByUserId: options.createdByUserId,
        manualEntryStartedAt: options.createdByUserId
          ? normalizeManualEntryStartedAt(manualEntryStartedAt)
          : null,
        fcmToken: syntheticPolicy ? null : appFcmToken,
        trackingTokenHash: trackingCredential.hash,
        trackingTokenExpiresAt: trackingCredential.expiresAt,
        ...deliveryLocation
      }
    });

    if (loyaltyRedemption.result.rewardRedeemed) {
      await tx.orderLoyaltyRedemption.create({
        data: { orderId: createdOrder.id, customerId: customer.id }
      });
    }

    await tx.customer.update({
      where: { id: customer.id },
      data: customerAddressUpdate
    });

    await persistSubmittedRecurringDriverNotes(
      tx,
      customer.id,
      recurringDriverNotesPlan.customerUpdate
    );

    const orderItemPickupTypes: Array<string | null | undefined> = [];

    for (const item of rawItems) {
      if (!item.name) continue;

      const cleanedItemName = item.name.trim();
      const normalizedItemName = normalize(cleanedItemName);

      if (isWelcomeFlyerItem(item)) {
        await tx.orderItem.create({ data: { orderId: createdOrder.id, itemCatalogId: null,
          name: item.name, quantity: 1, price: 0 } });
        continue; // Driver-carried flyer: no catalogue entry or store pickup.
      }

      if (syntheticPolicy) {
        await tx.orderItem.create({ data: { orderId: createdOrder.id, itemCatalogId: null,
          name: cleanedItemName, quantity: item.quantity || 1, price: item.unitPrice ?? 0 } });
        orderItemPickupTypes.push("UNKNOWN");
        continue; // Synthetic items never pollute the shared catalogue.
      }

      let catalogItem = await tx.itemCatalog.findFirst({
        where: { normalizedName: normalizedItemName }
      });

      if (!catalogItem) {
        catalogItem = await tx.itemCatalog.create({
          data: {
            name: cleanedItemName,
            normalizedName: normalizedItemName,
            ...options.catalogCreator
          }
        });
      }

      orderItemPickupTypes.push(catalogItem.pickupType);

      await tx.orderItem.create({
        data: {
          orderId: createdOrder.id,
          itemCatalogId: catalogItem.id,
          name: cleanedItemName,
          quantity: item.quantity || 1,
          price: item.unitPrice ?? 0
        }
      });
    }

    if (syntheticPolicy) {
      await finishSyntheticOrder(tx, syntheticPolicy, customer.id, createdOrder.id);
    }

    const pickupRouting = summarizePickupRouting(orderItemPickupTypes);
    logPickupRoutingAdvisory(createdOrder.orderNumber, pickupRouting);

    const order = await tx.order.findUniqueOrThrow({
      where: { id: createdOrder.id },
      include: orderInclude
    });

    if (options.onOrderCreated) await options.onOrderCreated(tx, createdOrder.id);

    const addressSaved = syntheticPolicy ? true : await rememberOrderAddress(tx, customer.id, orderAddressSnapshot);

    return {
      addressSaved,
      order,
      trackingToken: trackingCredential.token,
      customerId: customer.id,
      loyaltyResult: loyaltyRedemption.result,
      syntheticOrder: syntheticPolicy !== null
    };
  });

  const { order: createdOrder, trackingToken, customerId, loyaltyResult } = transactionResult;
  setDiagnosticOrder(createdOrder.orderNumber);
  logDiagnostic({ event: "ORDER_CREATE", outcome: "committed", orderNumber: createdOrder.orderNumber });
  if (transactionResult.syntheticOrder) logDiagnostic({ event: "AUTO_DISPATCH", outcome: "skipped", reason: "SYNTHETIC_ORDER" });
  const autoDispatchResult = transactionResult.syntheticOrder ? null : await autoDispatchCreatedOrderWithPickupPlan(
    createdOrder.id
  );
  const order = autoDispatchResult?.dispatched
    ? await prisma.order.findUniqueOrThrow({
        where: { id: createdOrder.id },
        include: orderInclude
      })
    : createdOrder;
  const loyaltyAccessToken = signCustomerLoyaltyToken(customerId);
  const {
    trackingTokenHash: _trackingTokenHash,
    trackingTokenExpiresAt: _trackingTokenExpiresAt,
    deliveryLatitude: _deliveryLatitude,
    deliveryLongitude: _deliveryLongitude,
    geocodeStatus: _geocodeStatus,
    geocodedAddress: _geocodedAddress,
    geocodePlaceId: _geocodePlaceId,
    geocodeAddressFingerprint: _geocodeAddressFingerprint,
    submissionFingerprint: _submissionFingerprint,
    duplicateReviewRequired: _duplicateReviewRequired,
    possibleDuplicateOrderNumber: _possibleDuplicateOrderNumber,
    ...orderResponse
  } = order;

  if (autoDispatchResult && shouldNotifyAutoDispatchedDriver(autoDispatchResult) && autoDispatchResult.driverId) {
    await sendDriverAssignmentNotification({
      orderId: order.id,
      driverId: autoDispatchResult.driverId,
      assignedAt: autoDispatchResult.assignedAt,
      token: autoDispatchResult.driverFcmToken,
      orderNumber: autoDispatchResult.orderNumber,
      customerName: autoDispatchResult.customerName,
      addressLine1: autoDispatchResult.addressLine1,
      city: autoDispatchResult.city,
      pickupSummary: autoDispatchResult.pickupSummary
    });
  } else if (autoDispatchResult?.dispatched) {
    logDiagnostic({ event: "DRIVER_ASSIGNMENT_PUSH", outcome: "skipped",
      reason: !autoDispatchResult.driverIsOnline ? "DRIVER_OFFLINE" : !autoDispatchResult.driverFcmToken ? "NO_TOKEN"
        : autoDispatchResult.driverAppState === "FOREGROUND" ? "APP_FOREGROUND" : "NOTIFICATION_INPUT_INCOMPLETE" });
  }

  if (!transactionResult.syntheticOrder) await sendCustomerLoyaltyNotification(order.id, loyaltyResult);

  res.status(201).json({
    success: true,
    message: transactionResult.syntheticOrder
      ? "Synthetic order recorded and cancelled; no purchase or delivery will occur."
      : "Order created successfully",
    order: orderResponse,
    addressBookFull: !transactionResult.addressSaved,
    trackingToken,
    loyaltyAccessToken
  });
};

export const createSyntheticOrderController = async (req: Request, res: Response): Promise<void> => {
  await createOrder(req, res, { syntheticRequired: true, bypassBusinessHours: false,
    acceptRecurringDriverNotes: false, catalogCreator: CUSTOMER_CATALOG_CREATOR });
};

export const createOrderController = async (
  req: Request,
  res: Response
): Promise<void> => {
  await createOrder(req, res, {
    bypassBusinessHours: false,
    acceptRecurringDriverNotes: false,
    catalogCreator: CUSTOMER_CATALOG_CREATOR
  });
};

// Internal gateway entry point. The callback never comes from request data.
export const createChatGPTOrderController = async (
  req: Request,
  res: Response,
  onOrderCreated: (tx: Prisma.TransactionClient, orderId: string) => Promise<void>
): Promise<void> => {
  await createOrder(req, res, {
    bypassBusinessHours: false,
    acceptRecurringDriverNotes: false,
    catalogCreator: CUSTOMER_CATALOG_CREATOR,
    onOrderCreated
  });
};

export const createManualOrderController = async (
  req: Request,
  res: Response
): Promise<void> => {
  const authUser = (req as Request & {
    user?: { userId: string; role: UserRole };
  }).user;

  await createOrder(req, res, {
    bypassBusinessHours: true,
    acceptRecurringDriverNotes: true,
    catalogCreator: getRequestStaffCatalogCreator(req),
    orderSourceOverride: OrderSource.DISPATCHER_MANUAL,
    createdByUserId: authUser?.userId
  });
};

export const getOrderByIdController = async (
  req: Request<IdParams>,
  res: Response
): Promise<void> => {
  const { id } = req.params;

  const order = await prisma.order.findUnique({
    where: { id },
    include: orderInclude
  });

  if (!order) {
    res.status(404).json({
      success: false,
      message: "Order not found"
    });
    return;
  }

  res.status(200).json({
    success: true,
    order
  });
};

export const updateOrderDetailsController = async (
  req: Request<IdParams, {}, UpdateOrderDetailsBody>,
  res: Response
): Promise<void> => {
  const { id } = req.params;

  const {
    customerName,
    customerPhone,
    customerEmail,
    addressLine1,
    unitNumber,
    buzzCode,
    city,
    province,
    additionalNotes,
    paymentMethod,
    items
  } = req.body;

  const existingOrder = await prisma.order.findUnique({
    where: { id },
    include: { items: true }
  });

  if (!existingOrder) {
    res.status(404).json({
      success: false,
      message: "Order not found"
    });
    return;
  }

  if (
    existingOrder.orderStatus === OrderStatus.DELIVERED ||
    existingOrder.orderStatus === OrderStatus.CANCELLED
  ) {
    res.status(400).json({
      success: false,
      message: "Delivered or cancelled orders cannot be edited"
    });
    return;
  }

  const requestedItems = items.filter(item => !isWelcomeFlyerItem(item));
  if (requestedItems.length === 0) {
    res.status(400).json({ success: false, message: "Add at least one item to the order. The welcome flyer is added automatically." });
    return;
  }

  const normalizedEmail = customerEmail ? normalize(customerEmail) : null;
  const normalizedPhone = normalizePhone(customerPhone);
  const normalizedName = normalize(customerName);
  const keepOmittedAccess = sameCivicAddress(existingOrder, { addressLine1, city, province });
  const nextUnitNumber = Object.prototype.hasOwnProperty.call(
    req.body,
    "unitNumber"
  )
    ? normalizeAddressAccessField(unitNumber)
    : keepOmittedAccess ? existingOrder.unitNumber : null;
  const nextBuzzCode = Object.prototype.hasOwnProperty.call(req.body, "buzzCode")
    ? normalizeAddressAccessField(buzzCode)
    : keepOmittedAccess ? existingOrder.buzzCode : null;

  const nextDeliveryAddress: DeliveryAddressInput = {
    addressLine1,
    city,
    province
  };
  const existingAddressFingerprint = createDeliveryAddressFingerprint({
    addressLine1: existingOrder.addressLine1,
    city: existingOrder.city,
    province: existingOrder.province
  });
  const nextAddressFingerprint =
    createDeliveryAddressFingerprint(nextDeliveryAddress);
  const civicAddressChanged =
    existingAddressFingerprint !== nextAddressFingerprint;
  let replacementDeliveryLocation: DeliveryLocationData | null = null;

  if (civicAddressChanged) {
    try {
      replacementDeliveryLocation = await geocodeDeliveryAddress(
        nextDeliveryAddress
      );
    } catch (error) {
      if (sendDeliveryAddressValidationError(error, res)) return;
      throw error;
    }
  }

  const updatedOrder = await prisma.$transaction(async (tx) => {
    await assertPrivacyOrderAllowed(tx, normalizedPhone);
    await assertOrdinaryOrderContact(tx, req.body);
    const lockedOrders = await tx.$queryRaw<Array<{ id: string; orderStatus: OrderStatus; duplicateReviewRequired: boolean; possibleDuplicateOrderNumber: number | null }>>`
      SELECT "id", "orderStatus", "duplicateReviewRequired", "possibleDuplicateOrderNumber"
      FROM "Order" WHERE "id" = ${id} FOR UPDATE
    `;
    if (!lockedOrders.length) return { editRejected: "Order not found" } as const;
    if (lockedOrders[0].orderStatus === OrderStatus.DELIVERED ||
        lockedOrders[0].orderStatus === OrderStatus.CANCELLED) {
      return { editRejected: "Delivered or cancelled orders cannot be edited" } as const;
    }

    let customer = await tx.customer.findFirst({
      where: buildCustomerLookupWhere({ normalizedPhone, normalizedEmail })
    });

    if (!customer) {
      customer = await tx.customer.create({
        data: {
          fullName: customerName.trim(),
          normalizedFullName: normalizedName,
          phone: customerPhone.trim(),
          normalizedPhone,
          email: normalizedEmail,
          normalizedEmail,
          addressLine1: addressLine1.trim(),
          unitNumber: nextUnitNumber,
          buzzCode: nextBuzzCode,
          city: city.trim(),
          province: province.trim(),
          loyaltyProgressMonth: getCurrentLoyaltyMonth()
        }
      });
    } else {
      customer = await tx.customer.update({
        where: { id: customer.id },
        data: {
          fullName: customerName.trim(),
          normalizedFullName: normalizedName,
          phone: customerPhone.trim(),
          normalizedPhone,
          email: normalizedEmail,
          normalizedEmail,
          addressLine1: addressLine1.trim(),
          unitNumber: nextUnitNumber,
          buzzCode: nextBuzzCode,
          city: city.trim(),
          province: province.trim()
        }
      });
    }

    // Preserve the system item through ordinary edits, even if a newer order now
    // exists. Re-evaluate only when the order is moved to another customer.
    const includeWelcomeFlyer = customer.id === existingOrder.customerId
      ? existingOrder.items.some(isWelcomeFlyerItem)
      : await isFirstCustomerOrder(tx, customer.id, normalizedPhone, id);
    const updatedItems: UpdateOrderItemInput[] = [...requestedItems];
    if (includeWelcomeFlyer) updatedItems.push(welcomeFlyerItem());

    // Read after acquiring the same lock used by receipt writes. Preserve the
    // identity of unchanged rows, including on address/notes-only edits.
    // With no row IDs in older dispatcher requests, ambiguous duplicate groups
    // whose count changed must be replaced rather than guessing which survived.
    const existingItems = await tx.orderItem.findMany({
      where: { orderId: id }, orderBy: { id: "asc" }
    });
    const identityKey = (name: string, quantity: number) => JSON.stringify([name, quantity]);
    const existingByKey = new Map<string, typeof existingItems>();
    for (const row of existingItems) {
      const key = identityKey(row.name, row.quantity);
      const group = existingByKey.get(key) ?? [];
      group.push(row);
      existingByKey.set(key, group);
    }
    const incomingCounts = new Map<string, number>();
    for (const item of updatedItems) {
      if (!item.name) continue;
      const key = identityKey(item.name.trim(), isWelcomeFlyerItem(item) ? 1 : item.quantity || 1);
      incomingCounts.set(key, (incomingCounts.get(key) ?? 0) + 1);
    }
    const retainedIds = new Set<string>();
    const persistItem = async (data: { orderId: string; itemCatalogId: string | null; name: string; quantity: number; price: number }) => {
      const key = identityKey(data.name, data.quantity);
      const group = existingByKey.get(key);
      const existingCount = group?.length ?? 0;
      // Match unchanged groups one-to-one; never transfer a price to a changed row.
      const match = group && existingCount === incomingCounts.get(key)
        ? group.find(row => !retainedIds.has(row.id)) : undefined;
      if (match) {
        retainedIds.add(match.id);
        await tx.orderItem.update({ where: { id: match.id }, data: {
          itemCatalogId: data.itemCatalogId, name: data.name, quantity: data.quantity, price: data.price
        } });
      } else {
        await tx.orderItem.create({ data });
      }
    };

    const orderItemPickupTypes: Array<string | null | undefined> = [];

    for (const item of updatedItems) {
      if (!item.name) continue;

      if (isWelcomeFlyerItem(item)) {
        await persistItem({ orderId: id, itemCatalogId: null,
          name: item.name, quantity: 1, price: 0 });
        continue;
      }

      const normalizedItemName = normalize(item.name);

      let catalogItem = await tx.itemCatalog.findFirst({
        where: { normalizedName: normalizedItemName }
      });

      if (!catalogItem) {
        catalogItem = await tx.itemCatalog.create({
          data: {
            name: item.name.trim(),
            normalizedName: normalizedItemName,
            ...getRequestStaffCatalogCreator(req)
          }
        });
      }

      orderItemPickupTypes.push(catalogItem.pickupType);

      await persistItem({
        orderId: id,
        itemCatalogId: catalogItem.id,
        name: item.name.trim(),
        quantity: item.quantity || 1,
        price: getItemPrice(item)
      });
    }
    const removedIds = existingItems.filter(row => !retainedIds.has(row.id)).map(row => row.id);
    if (removedIds.length) {
      await tx.orderItem.deleteMany({ where: { orderId: id, id: { in: removedIds } } });
    }

    const pickupRouting = summarizePickupRouting(orderItemPickupTypes);
    logPickupRoutingAdvisory(existingOrder.orderNumber, pickupRouting);

    await tx.order.update({
      where: { id },
      data: {
        customerId: customer.id,
        customerName: customerName.trim(),
        phone: customerPhone.trim(),
        email: customerEmail.trim().toLowerCase(),
        addressLine1: addressLine1.trim(),
        unitNumber: nextUnitNumber,
        buzzCode: nextBuzzCode,
        city: city.trim(),
        province: province.trim(),
        itemsText: updatedItems.map((i) => `${i.quantity}x ${i.name}`).join(", "),
        additionalNotes: withDuplicateReviewWarning(
          typeof additionalNotes === "string" ? additionalNotes : null,
          lockedOrders[0].duplicateReviewRequired ? lockedOrders[0].possibleDuplicateOrderNumber : null
        ),
        // After a staff edit, the original submission no longer reliably describes
        // the order. Stop future matching against it, without clearing an existing hold.
        submissionFingerprint: null,
        paymentMethod: normalizePaymentMethod(paymentMethod),
        ...(replacementDeliveryLocation ?? {})
      }
    });

    return tx.order.findUniqueOrThrow({
      where: { id },
      include: orderInclude
    });
  });

  if ("editRejected" in updatedOrder) {
    res.status(409).json({ success: false, code: "ORDER_CHANGED", message: updatedOrder.editRejected });
    return;
  }

  res.status(200).json({
    success: true,
    message: "Order updated successfully",
    order: updatedOrder
  });
};

export const updateOrderStatusController = async (
  req: Request<IdParams, {}, UpdateStatusBody>,
  res: Response
): Promise<void> => {
  const { id } = req.params;
  const { orderStatus, cancellationReason } = req.body;
  const authUser = (req as any).user;

  if (
    authUser?.role !== UserRole.ADMIN &&
    authUser?.role !== UserRole.DISPATCHER
  ) {
    res.status(403).json({ success: false, message: "Forbidden" });
    return;
  }

  if (orderStatus !== OrderStatus.CANCELLED) {
    res.status(409).json({
      success: false,
      code: "INVALID_ORDER_TRANSITION",
      message:
        "Operational status changes must be completed through the assigned driver workflow."
    });
    return;
  }

  const existingOrder = await prisma.order.findUnique({
    where: { id },
    select: {
      id: true,
      orderStatus: true,
      assignedDriverId: true,
    }
  });

  if (!existingOrder) {
    res.status(404).json({
      success: false,
      message: "Order not found"
    });
    return;
  }

  if (
    authUser?.role === UserRole.DRIVER &&
    existingOrder.assignedDriverId !== authUser.userId
  ) {
    res.status(403).json({
      success: false,
      message: "Forbidden"
    });
    return;
  }

  const cleanedCancellationReason =
    typeof cancellationReason === "string" && cancellationReason.trim()
      ? cancellationReason.trim()
      : null;
  const transition = evaluateOrderStatusTransition({
    actor: "STAFF_CANCELLATION",
    currentStatus: existingOrder.orderStatus,
    targetStatus: orderStatus
  });
  if ("code" in transition) {
    res.status(409).json({
      success: false,
      code: transition.code,
      message: transition.message
    });
    return;
  }

  const updatedOrder = await prisma.$transaction(async (tx) => {
    const transitionUpdate = await tx.order.updateMany({
      where: {
        id,
        orderStatus: existingOrder.orderStatus
      },
      data: {
        orderStatus: OrderStatus.CANCELLED,
        duplicateReviewRequired: false,
        cancelledAt: new Date(),
        cancelledFromStatus: existingOrder.orderStatus,
        cancellationReason: cleanedCancellationReason
      }
    });

    if (transitionUpdate.count === 0) return null;
    await restoreCancelledOrderLoyalty(tx, id);
    return tx.order.findUniqueOrThrow({ where: { id }, include: orderInclude });
  });

  if (!updatedOrder) {
    res.status(409).json({
      success: false,
      code: "INVALID_ORDER_TRANSITION",
      message: "Order changed before cancellation could be completed."
    });
    return;
  }

  res.status(200).json({
    success: true,
    message: "Order cancelled successfully",
    order: updatedOrder
  });
};

export const updateOrderPriorityController = async (
  req: Request<IdParams, {}, UpdatePriorityBody>,
  res: Response
): Promise<void> => {
  const { id } = req.params;
  const { priority } = req.body;

  if (priority !== OrderPriority.NORMAL && priority !== OrderPriority.HIGH) {
    res.status(400).json({
      success: false,
      message: "Invalid priority"
    });
    return;
  }

  const updatedOrder = await prisma.order.update({
    where: { id },
    data: { priority },
    include: orderInclude
  });

  res.status(200).json({
    success: true,
    message: "Order priority updated successfully",
    order: updatedOrder
  });
};

const sendPublicOrderTrackingResponse = (
  order: PublicTrackingOrder,
  res: Response
): void => {
  const driver = order.assignedDriver;
  const hasFreshLocation =
    order.orderStatus === OrderStatus.OUT_FOR_DELIVERY &&
    driver !== null &&
    isDriverLocationFresh(driver.lastSeenAt, driver.locationUpdatedAt);

  res.status(200).json({
    success: true,
    data: {
      orderId: order.id,
      orderNumber: order.orderNumber,
      orderStatus: order.orderStatus,
      receiptTotal: receiptTotalToNumber(order.digitalReceipt?.grandTotal ?? null),
      driver: driver
        ? {
            name: `${driver.firstName ?? ""} ${driver.lastName ?? ""}`.trim(),
            firstName: customerDriverFirstName(driver.firstName),
            latitude: hasFreshLocation ? driver.latitude ?? null : null,
            longitude: hasFreshLocation ? driver.longitude ?? null : null,
            lastUpdated: hasFreshLocation ? driver.locationUpdatedAt ?? null : null
          }
        : null
    }
  });
};

const sendPublicTrackingNotFound = (res: Response): void => {
  res.status(404).json({
    success: false,
    message: "Order not found"
  });
};

export const getPublicOrderTrackingController = async (
  req: Request<IdParams>,
  res: Response
): Promise<void> => {
  const { id } = req.params;

  try {
    const order = await prisma.order.findUnique({
      where: { id },
      include: publicTrackingOrderInclude
    });

    if (!order || order.privacyErasedAt) {
      sendPublicTrackingNotFound(res);
      return;
    }

    sendPublicOrderTrackingResponse(order, res);
  } catch (error) {
    console.error("Tracking error:", error instanceof Error ? error.name : typeof error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch tracking info"
    });
  }
};

export const getPublicOrderTrackingByTokenController = async (
  req: Request<TrackingTokenParams>,
  res: Response
): Promise<void> => {
  const tokenHash = createHash("sha256")
    .update(req.params.token)
    .digest("hex");

  try {
    const order = await prisma.order.findFirst({
      where: {
        trackingTokenHash: tokenHash,
        trackingTokenExpiresAt: {
          gt: new Date()
        }
      },
      include: publicTrackingOrderInclude
    });

    if (!order || order.privacyErasedAt) {
      sendPublicTrackingNotFound(res);
      return;
    }

    sendPublicOrderTrackingResponse(order, res);
  } catch (error) {
    console.error("Tracking token error:", error instanceof Error ? error.name : typeof error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch tracking info"
    });
  }
};
