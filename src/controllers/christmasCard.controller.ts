import { Request, Response } from "express";
import { prisma } from "../lib/prisma";
import { christmasCampaignActive, christmasCardForOrder } from "../services/christmasCard.service";

export async function christmasCardController(req: Request<{ id: string }>, res: Response): Promise<void> {
  res.set("Cache-Control", "no-store");
  const user = (req as Request & { user?: { userId: string; role: string } }).user;
  if (!user?.userId || user.role !== "DRIVER") {
    res.status(403).json({ success: false, message: "Forbidden" });
    return;
  }
  const writing = req.method === "POST";
  if (!christmasCampaignActive(user.userId, new Date())) {
    res.status(writing ? 403 : 200).json({ success: !writing, status: "INACTIVE" });
    return;
  }
  if (writing && (typeof req.body?.given !== "boolean" || Object.keys(req.body).length !== 1)) {
    res.status(400).json({ success: false, message: "Expected a boolean given value." });
    return;
  }
  const outcome = await prisma.$transaction(tx =>
    christmasCardForOrder(tx, user.userId, req.params.id, writing ? req.body.given : undefined)
  );
  res.status(outcome.httpStatus).json({ success: outcome.httpStatus === 200, status: outcome.status });
}
