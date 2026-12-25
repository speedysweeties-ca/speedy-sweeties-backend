import { Request, Response } from "express";
import { StatusCodes } from "http-status-codes";
import { readSavedBusinessHours } from "../services/businessHours.service";
import { evaluateBusinessHours } from "../services/businessHoursSchedule";

export type BusinessStatus = {
  success: boolean; source: string; isOpen: boolean; label: string;
  estimatedDelivery: string | null; message: string; nextOpenText: string | null;
  googleStatus?: number; placeId?: string; businessName?: string;
  regularHours?: string[]; currentHours?: string[];
  hoursUpdatedAt?: string; hoursStale?: boolean;
  overrideSource?: "owner"; reopensAt?: string;
};

function getFallbackStatus(): BusinessStatus {
  // Preserve the existing unavailable-hours policy, not a confirmed closure.
  return { success: true, source: "fallback", isOpen: true, label: "Open Now",
    estimatedDelivery: "15–45 minutes", message: "Business status is using fallback settings.", nextOpenText: null };
}

export async function getCurrentBusinessStatus(now = new Date()): Promise<BusinessStatus> {
  // Owner-requested, one-time Christmas closure in America/Toronto (EST).
  // Check before storage/fallback so a refresh or database error cannot reopen orders.
  const closureStart = Date.parse("2026-12-25T00:00:00-05:00");
  const reopensAt = "2026-12-26T10:00:00-05:00";
  if (now.getTime() >= closureStart && now.getTime() < Date.parse(reopensAt)) {
    return {
      success: true,
      // Existing website and released mobile apps recognize this legacy source
      // as authoritative. overrideSource records that this closure is owner-set,
      // not a claim that Google supplied the holiday hours.
      source: "google_places", overrideSource: "owner", reopensAt,
      isOpen: false, label: "Closed Now", estimatedDelivery: null,
      message: "Speedy Sweeties is closed for Christmas.",
      nextOpenText: "Speedy Sweeties will reopen on December 26 at 10:00 AM."
    };
  }
  try {
    const saved = await readSavedBusinessHours();
    const status = saved && evaluateBusinessHours(saved, now);
    if (!status) return getFallbackStatus();
    return {
      success: true,
      // Existing apps/order gate recognize this source; the schedule originates from Google.
      source: "google_places", isOpen: status.isOpen,
      label: status.isOpen ? "Open Now" : "Closed Now",
      estimatedDelivery: status.isOpen ? "15–45 minutes" : null,
      message: status.isOpen ? "Speedy Sweeties is currently open for delivery." : "Speedy Sweeties is currently closed.",
      nextOpenText: status.nextOpenText, placeId: saved.placeId, businessName: saved.businessName,
      regularHours: saved.regularOpeningHours?.weekdayDescriptions ?? [],
      currentHours: saved.currentOpeningHours?.weekdayDescriptions ?? [],
      hoursUpdatedAt: saved.fetchedAt, hoursStale: status.stale
    };
  } catch { return getFallbackStatus(); }
}

export async function isBusinessConfirmedClosed(now = new Date()): Promise<boolean> {
  const status = await getCurrentBusinessStatus(now);
  return status.source === "google_places" && status.isOpen === false;
}

export async function getBusinessStatus(_req: Request, res: Response) {
  res.setHeader("Cache-Control", "no-store");
  return res.status(StatusCodes.OK).json(await getCurrentBusinessStatus());
}
