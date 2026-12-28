import { Prisma, TimeOffStatus } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { ApiError } from "../utils/ApiError";
import { addCalendarDays, formatTorontoDateKey, torontoDateStartUtc } from "./growthDashboard.service";

export const schedulingTimeZone = "America/Toronto";
const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  try { torontoDateStartUtc(value); return true; } catch { return false; }
}, "Choose a valid calendar date.");
const note = z.string().trim().max(500).default("");
export const scheduleRangeSchema = z.object({ startDate: dateKey, endDate: dateKey }).strict();
export const shiftSchema = z.object({
  driverId: z.string().uuid(), startLocal: z.string(), endLocal: z.string(), note,
  version: z.number().int().nonnegative().optional()
}).strict();
export const requestSchema = z.object({
  startDate: dateKey, endDate: dateKey, note, requestId: z.string().uuid()
}).strict();
export const decisionSchema = z.object({
  status: z.enum(["APPROVED", "DECLINED"]), version: z.number().int().nonnegative(),
  reviewNote: note
}).strict();
export const versionSchema = z.object({ version: z.number().int().nonnegative() }).strict();

// A wall-clock time must map to exactly one Toronto instant. DST gaps and repeated
// times require a different time instead of silently shifting a driver's shift.
export function torontoLocalInstant(value: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) {
    throw new ApiError(400, "Choose a valid date and time.");
  }
  dateKey.parse(value.slice(0, 10));
  const clock = value.slice(11);
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(clock)) throw new ApiError(400, "Choose a valid time.");
  const format = new Intl.DateTimeFormat("en-CA", {
    timeZone: schedulingTimeZone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  });
  const matches = [4, 5].map(offset => new Date(Date.parse(value + ":00Z") + offset * 3_600_000)).filter(date => {
    const parts = format.formatToParts(date);
    const part = (type: string) => parts.find(p => p.type === type)?.value;
    return `${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}` === value;
  });
  if (matches.length !== 1) throw new ApiError(400, "That time is skipped or repeated by the daylight-saving change. Choose another time.");
  return matches[0];
}

export function calendarRange(startDate: string, endDate: string, maximumDays = 62) {
  dateKey.parse(startDate); dateKey.parse(endDate);
  if (startDate > endDate || endDate >= addCalendarDays(startDate, maximumDays)) {
    throw new ApiError(400, `Choose an ordered date range of at most ${maximumDays} days.`);
  }
  return { startsAt: torontoDateStartUtc(startDate), endsAt: torontoDateStartUtc(addCalendarDays(endDate, 1)) };
}

const driverSelect = { id: true, firstName: true, lastName: true, isActive: true } as const;
const shiftSelect = { id: true, driverId: true, startsAt: true, endsAt: true, note: true, version: true } as const;
const requestSelect = {
  id: true, driverId: true, startDate: true, endDate: true, status: true,
  note: true, reviewNote: true, version: true, createdAt: true, reviewedAt: true
} as const;
const datesForWire = <T extends { startDate: Date; endDate: Date }>(row: T) => ({
  ...row, startDate: row.startDate.toISOString().slice(0, 10), endDate: row.endDate.toISOString().slice(0, 10)
});

export async function readSchedule(actor: { userId: string; role: string }, startDate: string, endDate: string) {
  const range = calendarRange(startDate, endDate);
  const own = actor.role === "DRIVER";
  const driverFilter = own ? { driverId: actor.userId } : {};
  const dateFilter = { startDate: { lte: new Date(endDate) }, endDate: { gte: new Date(startDate) } };
  const requestsWhere: Prisma.DriverTimeOffRequestWhereInput = own
    ? driverFilter
    : actor.role === "ADMIN" ? { OR: [{ status: "PENDING" }, dateFilter] }
      : { status: "APPROVED", ...dateFilter };
  // Repeatable read keeps the approved absence and the shift calendar consistent.
  return prisma.$transaction(async tx => {
    const drivers = own ? [] : await tx.user.findMany({ where: { role: "DRIVER" }, select: driverSelect, orderBy: [{ firstName: "asc" }, { id: "asc" }] });
    const shifts = await tx.driverShift.findMany({
      where: { ...driverFilter, cancelledAt: null, startsAt: { lt: range.endsAt }, endsAt: { gt: range.startsAt } },
      select: shiftSelect, orderBy: [{ startsAt: "asc" }, { id: "asc" }]
    });
    const rows = await tx.driverTimeOffRequest.findMany({
      where: requestsWhere, select: requestSelect, orderBy: [{ createdAt: "desc" }, { id: "asc" }]
    });
    const requests = rows.map(row => {
      const wire = datesForWire(row);
      if (actor.role !== "DISPATCHER") return wire;
      return { id: wire.id, driverId: wire.driverId, startDate: wire.startDate, endDate: wire.endDate, status: wire.status };
    });
    return { success: true, timeZone: schedulingTimeZone, startDate, endDate, canManage: actor.role === "ADMIN", drivers, shifts, requests };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}

async function locked<T>(driverId: string, action: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${driverId} FOR UPDATE`;
    const driver = await tx.user.findUnique({ where: { id: driverId }, select: { role: true, isActive: true } });
    if (!driver || driver.role !== "DRIVER") throw new ApiError(404, "Driver not found.");
    return action(tx);
  });
}
const stale = () => new ApiError(409, "This entry changed. Refresh the schedule before trying again.");

export async function saveShift(actorId: string, input: z.infer<typeof shiftSchema>, id?: string) {
  const startsAt = torontoLocalInstant(input.startLocal), endsAt = torontoLocalInstant(input.endLocal);
  if (endsAt <= startsAt || endsAt.getTime() - startsAt.getTime() > 24 * 3_600_000) {
    throw new ApiError(400, "A shift must end after it starts and last no more than 24 hours.");
  }
  if (endsAt <= new Date()) throw new ApiError(400, "Choose an upcoming shift.");
  return locked(input.driverId, async tx => {
    const driver = await tx.user.findUnique({ where: { id: input.driverId }, select: { isActive: true } });
    if (!driver?.isActive) throw new ApiError(409, "Reactivate this driver before scheduling a shift.");
    if (id) {
      const current = await tx.driverShift.findUnique({ where: { id } });
      if (!current || current.driverId !== input.driverId || current.cancelledAt || current.version !== input.version) throw stale();
    }
    const overlap = await tx.driverShift.findFirst({ where: {
      driverId: input.driverId, cancelledAt: null, ...(id ? { id: { not: id } } : {}),
      startsAt: { lt: endsAt }, endsAt: { gt: startsAt }
    } });
    if (overlap) throw new ApiError(409, "This driver already has an overlapping shift.");
    const absences = await tx.driverTimeOffRequest.findMany({ where: { driverId: input.driverId, status: "APPROVED" } });
    if (absences.some(absence => {
      const range = calendarRange(absence.startDate.toISOString().slice(0, 10), absence.endDate.toISOString().slice(0, 10), 366);
      return startsAt < range.endsAt && endsAt > range.startsAt;
    })) throw new ApiError(409, "This shift overlaps approved time off.");
    const data = { startsAt, endsAt, note: input.note, updatedById: actorId };
    return id ? tx.driverShift.update({ where: { id }, data: { ...data, version: { increment: 1 } }, select: shiftSelect })
      : tx.driverShift.create({ data: { ...data, driverId: input.driverId, createdById: actorId }, select: shiftSelect });
  });
}

export async function cancelShift(actorId: string, id: string, version: number) {
  const row = await prisma.driverShift.findUnique({ where: { id }, select: { driverId: true } });
  if (!row) throw new ApiError(404, "Shift not found.");
  return locked(row.driverId, async tx => {
    const result = await tx.driverShift.updateMany({ where: { id, version, cancelledAt: null }, data: {
      cancelledAt: new Date(), updatedById: actorId, version: { increment: 1 }
    } });
    if (result.count !== 1) throw stale();
  });
}

export async function requestTimeOff(driverId: string, input: z.infer<typeof requestSchema>) {
  calendarRange(input.startDate, input.endDate, 366);
  if (input.startDate < formatTorontoDateKey(new Date())) throw new ApiError(400, "Time off must start today or later.");
  return locked(driverId, async tx => {
    const existing = await tx.driverTimeOffRequest.findUnique({ where: { driverId_requestId: { driverId, requestId: input.requestId } } });
    if (existing) {
      if (existing.startDate.toISOString().slice(0, 10) !== input.startDate || existing.endDate.toISOString().slice(0, 10) !== input.endDate || existing.note !== input.note) {
        throw new ApiError(409, "This request was already submitted with different details. Refresh before starting a new request.");
      }
      return datesForWire(existing);
    }
    const overlap = await tx.driverTimeOffRequest.findFirst({ where: {
      driverId, status: { in: ["PENDING", "APPROVED"] },
      startDate: { lte: new Date(input.endDate) }, endDate: { gte: new Date(input.startDate) }
    } });
    if (overlap) throw new ApiError(409, "You already have a pending or approved request covering these dates.");
    return datesForWire(await tx.driverTimeOffRequest.create({ data: {
      driverId, requestId: input.requestId, startDate: new Date(input.startDate), endDate: new Date(input.endDate), note: input.note
    } }));
  });
}

export async function decideTimeOff(actorId: string, id: string, input: z.infer<typeof decisionSchema>) {
  const row = await prisma.driverTimeOffRequest.findUnique({ where: { id }, select: { driverId: true } });
  if (!row) throw new ApiError(404, "Request not found.");
  return locked(row.driverId, async tx => {
    const request = await tx.driverTimeOffRequest.findUnique({ where: { id } });
    if (!request || request.status !== "PENDING" || request.version !== input.version) throw stale();
    if (input.status === "APPROVED") {
      const range = calendarRange(request.startDate.toISOString().slice(0, 10), request.endDate.toISOString().slice(0, 10), 366);
      const conflicts = await tx.driverShift.findMany({ where: {
        driverId: row.driverId, cancelledAt: null, startsAt: { lt: range.endsAt }, endsAt: { gt: range.startsAt }
      }, select: shiftSelect });
      if (conflicts.length) throw new ApiError(409, "Move or cancel this driver's overlapping shifts before approving time off.", { conflicts });
    }
    return datesForWire(await tx.driverTimeOffRequest.update({ where: { id }, data: {
      status: input.status as TimeOffStatus, reviewNote: input.reviewNote, reviewedById: actorId,
      reviewedAt: new Date(), version: { increment: 1 }
    }, select: requestSelect }));
  });
}

export async function cancelRequest(driverId: string, id: string, version: number) {
  return locked(driverId, async tx => {
    const result = await tx.driverTimeOffRequest.updateMany({
      where: { id, driverId, version, status: "PENDING" }, data: { status: "CANCELLED", version: { increment: 1 } }
    });
    if (result.count !== 1) throw new ApiError(409, "Only your own pending requests can be withdrawn. Refresh to see the current status.");
  });
}

export async function revokeTimeOff(actorId: string, id: string, version: number) {
  const row = await prisma.driverTimeOffRequest.findUnique({ where: { id }, select: { driverId: true } });
  if (!row) throw new ApiError(404, "Request not found.");
  return locked(row.driverId, async tx => {
    const result = await tx.driverTimeOffRequest.updateMany({ where: { id, version, status: "APPROVED" }, data: {
      status: "CANCELLED", reviewedById: actorId, reviewedAt: new Date(),
      reviewNote: "Approval revoked by the administrator. Contact Robert about your schedule.", version: { increment: 1 }
    } });
    if (result.count !== 1) throw stale();
  });
}
