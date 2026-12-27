import { shouldAlert } from "../utils/driverRegistration";
import { logDiagnostic, setDiagnosticOrder } from "../utils/operationalDiagnostics";
import {
  DispatchEventType,
  DispatchSource,
  UserRole,
  OrderStatus,
  OrderPriority
} from "@prisma/client";
import { Request, Response } from "express";
import { sendDriverAssignmentNotification } from "../services/driverAssignmentNotification.service";
import { prisma } from "../lib/prisma";
import { getFirstDispatchAttribution } from "../utils/dispatchAttribution";
import { isDriverFresh } from "../utils/driverFreshness";
import {
  buildOrderTransitionTimestampData,
  evaluateOrderStatusTransition
} from "../services/orderStateTransition.service";
import { recordDispatchEventBestEffort } from "../services/dispatcherPerformanceTracking.service";
import { lockAssignableDriver } from "../utils/staffAccountLock";
import { resolvedDuplicateReviewNotes } from "../services/duplicateOrderReview.service";

type AssignDriverParams = {
  id: string;
};

type AssignDriverBody = {
  driverId: string | null;
  priority?: OrderPriority;
};

const shouldSendDriverPush = (driver: {
  isOnline: boolean;
  driverFcmToken: string | null;
  driverAppState: string | null;
}): boolean => {
  return driver.isOnline && shouldAlert(driver.driverFcmToken, driver.driverAppState);
};

export const assignDriverToOrderController = async (
  req: Request<AssignDriverParams, {}, AssignDriverBody>,
  res: Response
): Promise<void> => {
  const { id } = req.params;
  const { driverId, priority } = req.body;
  const authUser = (req as Request & {
    user?: { userId: string; role: UserRole };
  }).user;

  if (!authUser?.userId) {
    res.status(401).json({ success: false, message: "Unauthorized" });
    return;
  }

  const existingOrder = await prisma.order.findUnique({
    where: { id },
    include: {
      assignedDriver: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true
        }
      }
    }
  });

  setDiagnosticOrder(existingOrder?.orderNumber);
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
      message: "Cannot assign a driver to a delivered or cancelled order"
    });
    return;
  }

  if (driverId === null) {
    const targetStatus =
      existingOrder.orderStatus === OrderStatus.DISPATCHED
        ? OrderStatus.PLACED
        : existingOrder.orderStatus;
    if (targetStatus !== existingOrder.orderStatus) {
      const transition = evaluateOrderStatusTransition({
        actor: "MANUAL_UNASSIGNMENT",
        currentStatus: existingOrder.orderStatus,
        targetStatus
      });
      if ("code" in transition) {
        res.status(409).json({
          success: false,
          code: transition.code,
          message: transition.message
        });
        return;
      }
    }

    const unassignmentUpdate = await prisma.order.updateMany({
      where: { id, orderStatus: existingOrder.orderStatus },
      data: {
        assignedDriverId: null,
        assignedAt: null,
        ...(existingOrder.orderStatus === OrderStatus.DISPATCHED
          ? {
              orderStatus: OrderStatus.PLACED,
              dispatchedAt: null,
              dispatchedByUserId: null,
              dispatchSource: null
            }
          : {}),
        ...(priority ? { priority } : {})
      }
    });

    if (unassignmentUpdate.count === 0) {
      const currentOrder = await prisma.order.findUnique({ where: { id } });
      const isFinalOrder =
        currentOrder?.orderStatus === OrderStatus.DELIVERED ||
        currentOrder?.orderStatus === OrderStatus.CANCELLED;
      res.status(isFinalOrder ? 400 : 409).json({
        success: false,
        message: isFinalOrder
          ? "Cannot assign a driver to a delivered or cancelled order"
          : "Order changed before driver assignment could be completed"
      });
      return;
    }

    logDiagnostic({ event: "MANUAL_ASSIGNMENT", outcome: "committed", reason: "UNASSIGNED" });
    await prisma.orderPickupStop.deleteMany({ where: { orderId: id } });

    if (existingOrder.assignedDriverId) {
      await recordDispatchEventBestEffort({
        orderId: id,
        eventType: DispatchEventType.UNASSIGNED,
        dispatchSource: DispatchSource.MANUAL,
        actorUserId: authUser.userId,
        fromDriverId: existingOrder.assignedDriverId,
        occurredAt: new Date()
      });
    }

    const updatedOrder = await prisma.order.findUniqueOrThrow({
      where: { id },
      include: {
        items: true,
        assignedDriver: {
          select: { id: true, firstName: true, lastName: true, email: true }
        },
        dispatchedBy: {
          select: { firstName: true, lastName: true }
        }
      }
    });

    res.status(200).json({
      success: true,
      message: "Driver unassigned successfully",
      order: updatedOrder
    });
    return;
  }

  const driver = await prisma.user.findFirst({
    where: {
      id: driverId,
      role: UserRole.DRIVER,
      isActive: true,
      isVisibleInDispatch: true
    },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      email: true,
      role: true,
      isActive: true,
      isOnline: true,
      lastSeenAt: true,
      driverFcmToken: true,
      driverAppState: true
    }
  });

  if (!driver) {
    res.status(404).json({
      success: false,
      message: "Active, visible driver not found"
    });
    return;
  }

  const now = new Date();

  if (!driver.isOnline || !isDriverFresh(driver.lastSeenAt, now)) {
    res.status(409).json({
      success: false,
      code: "DRIVER_NOT_ONLINE",
      message: "Driver is offline or has not checked in recently"
    });
    return;
  }

  if (
    existingOrder.assignedDriverId === driver.id &&
    priority === undefined
  ) {
    logDiagnostic({ event: "MANUAL_ASSIGNMENT", outcome: "replayed", reason: "ALREADY_ASSIGNED" });
    const currentOrder = await prisma.order.findUniqueOrThrow({
      where: { id },
      include: {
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
        }
      }
    });

    res.status(200).json({
      success: true,
      message: "Driver assigned successfully",
      order: currentOrder
    });
    return;
  }

  const wasAssignedToDifferentDriver = existingOrder.assignedDriverId !== driver.id;

  const shouldMarkDispatched =
    existingOrder.orderStatus === OrderStatus.PLACED ||
    existingOrder.orderStatus === OrderStatus.DISPATCHED;

  if (
    shouldMarkDispatched &&
    existingOrder.orderStatus !== OrderStatus.DISPATCHED
  ) {
    const transition = evaluateOrderStatusTransition({
      actor: "MANUAL_ASSIGNMENT",
      currentStatus: existingOrder.orderStatus,
      targetStatus: OrderStatus.DISPATCHED
    });
    if ("code" in transition) {
      res.status(409).json({
        success: false,
        code: transition.code,
        message: transition.message
      });
      return;
    }
  }

  const assignmentUpdate = await prisma.$transaction(async tx => {
    // Keep the same order-then-driver lock order used by automatic dispatch.
    const lockedOrders = await tx.$queryRaw<Array<{
      id: string; duplicateReviewRequired: boolean;
      possibleDuplicateOrderNumber: number | null; additionalNotes: string | null;
    }>>`SELECT "id", "duplicateReviewRequired", "possibleDuplicateOrderNumber", "additionalNotes"
        FROM "Order" WHERE "id" = ${id} FOR UPDATE`;
    const heldOrder = lockedOrders[0]?.duplicateReviewRequired ? lockedOrders[0] : null;
    if (!await lockAssignableDriver(tx, driver.id, new Date())) return { count: 0 };
    return tx.order.updateMany({
      where: { id, orderStatus: existingOrder.orderStatus },
      data: {
        assignedDriverId: driver.id,
        ...(heldOrder ? {
          duplicateReviewRequired: false,
          additionalNotes: resolvedDuplicateReviewNotes(heldOrder.additionalNotes, heldOrder.possibleDuplicateOrderNumber)
        } : {}),
        assignedAt: wasAssignedToDifferentDriver ? now : existingOrder.assignedAt ?? now,
        ...(shouldMarkDispatched
          ? {
              orderStatus: OrderStatus.DISPATCHED,
                ...buildOrderTransitionTimestampData(
                  existingOrder,
                  OrderStatus.DISPATCHED,
                  now
                ),
              ...getFirstDispatchAttribution(existingOrder.dispatchedAt, authUser)
            }
          : {}),
        ...(priority ? { priority } : {})
      }
    });
  });

  if (assignmentUpdate.count === 0) {
    const currentOrder = await prisma.order.findUnique({ where: { id } });
    const isFinalOrder =
      currentOrder?.orderStatus === OrderStatus.DELIVERED ||
      currentOrder?.orderStatus === OrderStatus.CANCELLED;
    res.status(isFinalOrder ? 400 : 409).json({
      success: false,
      message: isFinalOrder
        ? "Cannot assign a driver to a delivered or cancelled order"
        : "Order or driver availability changed before assignment. Refresh and try again."
    });
    return;
  }

  logDiagnostic({ event: "MANUAL_ASSIGNMENT", outcome: "committed" });
  if (wasAssignedToDifferentDriver) {
    await prisma.orderPickupStop.deleteMany({ where: { orderId: id } });

    await recordDispatchEventBestEffort({
      orderId: id,
      eventType: existingOrder.assignedDriverId
        ? DispatchEventType.REASSIGNED
        : DispatchEventType.ASSIGNED,
      dispatchSource: DispatchSource.MANUAL,
      actorUserId: authUser.userId,
      fromDriverId: existingOrder.assignedDriverId,
      toDriverId: driver.id,
      occurredAt: now
    });
  }

  const updatedOrder = await prisma.order.findUniqueOrThrow({
    where: { id },
    include: {
      items: true,
      assignedDriver: {
        select: { id: true, firstName: true, lastName: true, email: true }
      },
      dispatchedBy: {
        select: { firstName: true, lastName: true }
      }
    }
  });

  if (
    wasAssignedToDifferentDriver &&
    shouldSendDriverPush(driver) &&
    driver.driverFcmToken
  ) {
    await sendDriverAssignmentNotification({
      orderId: updatedOrder.id,
      assignedAt: now,
      driverId: driver.id,
      token: driver.driverFcmToken,
      orderNumber: updatedOrder.orderNumber,
      customerName: updatedOrder.customerName,
      addressLine1: updatedOrder.addressLine1,
      city: updatedOrder.city
    });
  } else {
    logDiagnostic({ event: "DRIVER_ASSIGNMENT_PUSH", outcome: "skipped", reason: !wasAssignedToDifferentDriver ? "ALREADY_ASSIGNED"
      : !driver.isOnline ? "DRIVER_OFFLINE" : !driver.driverFcmToken ? "NO_TOKEN" : "APP_FOREGROUND" });
  }

  res.status(200).json({
    success: true,
    message: "Driver assigned successfully",
    order: updatedOrder
  });
};
