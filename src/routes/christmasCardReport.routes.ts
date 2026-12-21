import { Router } from "express";
import { UserRole } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireAuth } from "../middleware/auth.middleware";
import { requireRole } from "../middleware/role.middleware";
import { asyncHandler } from "../utils/asyncHandler";
import { christmasCardReport } from "../services/christmasCardReport.service";

const router = Router();
router.use((_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
router.use(requireAuth, requireRole([UserRole.ADMIN, UserRole.DISPATCHER]));
router.get("/report", asyncHandler(async (req, res) => {
  const options = z.object({
    status: z.enum(["ALL", "GIVEN", "NOT_RECORDED"]).default("ALL"),
    search: z.string().trim().max(100).default(""),
    page: z.coerce.number().int().min(1).max(10000).default(1)
  }).strict().parse(req.query);
  const report = await prisma.$transaction(tx => christmasCardReport(tx, options), { isolationLevel: "RepeatableRead" });
  res.json({ success: true, ...report });
}));
export default router;
