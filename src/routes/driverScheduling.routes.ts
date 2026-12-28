import { Router, Request } from "express";
import { UserRole } from "@prisma/client";
import { requireAuth } from "../middleware/auth.middleware";
import { requireRole } from "../middleware/role.middleware";
import { asyncHandler } from "../utils/asyncHandler";
import * as schedule from "../services/driverScheduling.service";

const actor = (req: Request) => (req as Request & { user: { userId: string; role: string } }).user;
const admin = requireRole([UserRole.ADMIN]);
const driver = requireRole([UserRole.DRIVER]);
const staff = requireRole([UserRole.ADMIN, UserRole.DISPATCHER]);
const noStore = (_req: Request, res: import("express").Response, next: import("express").NextFunction) => {
  res.set("Cache-Control", "no-store"); next();
};

export const driverScheduleRoutes = Router();
driverScheduleRoutes.use(["/schedule", "/time-off-requests"], noStore, requireAuth, driver);
driverScheduleRoutes.get("/schedule", asyncHandler(async (req, res) => {
  const { startDate, endDate } = schedule.scheduleRangeSchema.parse(req.query);
  res.json(await schedule.readSchedule(actor(req), startDate, endDate));
}));
driverScheduleRoutes.post("/time-off-requests", asyncHandler(async (req, res) => {
  const request = await schedule.requestTimeOff(actor(req).userId, schedule.requestSchema.parse(req.body));
  res.status(201).json({ success: true, request });
}));
driverScheduleRoutes.post("/time-off-requests/:id/withdraw", asyncHandler(async (req, res) => {
  const { version } = schedule.versionSchema.parse(req.body);
  await schedule.cancelRequest(actor(req).userId, String(req.params.id), version);
  res.json({ success: true });
}));

const router = Router();
router.use(noStore, requireAuth, staff);
router.get("/", asyncHandler(async (req, res) => {
  const { startDate, endDate } = schedule.scheduleRangeSchema.parse(req.query);
  res.json(await schedule.readSchedule(actor(req), startDate, endDate));
}));
router.post("/shifts", admin, asyncHandler(async (req, res) => {
  const shift = await schedule.saveShift(actor(req).userId, schedule.shiftSchema.parse(req.body));
  res.status(201).json({ success: true, shift });
}));
router.put("/shifts/:id", admin, asyncHandler(async (req, res) => {
  const shift = await schedule.saveShift(actor(req).userId, schedule.shiftSchema.parse(req.body), String(req.params.id));
  res.json({ success: true, shift });
}));
router.post("/shifts/:id/cancel", admin, asyncHandler(async (req, res) => {
  const { version } = schedule.versionSchema.parse(req.body);
  await schedule.cancelShift(actor(req).userId, String(req.params.id), version);
  res.json({ success: true });
}));
router.post("/requests/:id/decision", admin, asyncHandler(async (req, res) => {
  const request = await schedule.decideTimeOff(actor(req).userId, String(req.params.id), schedule.decisionSchema.parse(req.body));
  res.json({ success: true, request });
}));
router.post("/requests/:id/revoke", admin, asyncHandler(async (req, res) => {
  const { version } = schedule.versionSchema.parse(req.body);
  await schedule.revokeTimeOff(actor(req).userId, String(req.params.id), version);
  res.json({ success: true });
}));
export default router;
