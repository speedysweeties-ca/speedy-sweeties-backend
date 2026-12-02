import { env } from "../config/env";
import { prisma } from "../lib/prisma";

export const ENTERPRISE_WARNING_THRESHOLD = 750;
export const enterpriseBillingMonth = (now: Date): string => {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit"
  }).formatToParts(now);
  return parts.find(p => p.type === "year")!.value + "-" +
    parts.find(p => p.type === "month")!.value;
};

// Count attempts, including timeouts and failures, before the provider call.
// The counter is shared by both hours services and survives restarts.
export async function recordEnterpriseHoursAttempt(now = new Date()): Promise<number> {
  const month = enterpriseBillingMonth(now);
  const key = `google:place-details-enterprise:attempts:${month}`;
  const rows = await prisma.$queryRaw<Array<{ count: number }>>`
    INSERT INTO "SystemSetting" ("key", "value", "createdAt", "updatedAt")
    VALUES (${key}, '1', NOW(), NOW())
    ON CONFLICT ("key") DO UPDATE
    SET "value" = (("SystemSetting"."value")::integer + 1)::text, "updatedAt" = NOW()
    RETURNING "value"::integer AS count`;
  const count = rows[0]?.count;
  if (!Number.isSafeInteger(count) || count < 1) throw new Error("Enterprise usage counter unavailable");
  if (count >= ENTERPRISE_WARNING_THRESHOLD) {
    try { await warnEnterpriseUsage(month); }
    catch { console.error("[Google Enterprise Usage] Monthly warning not confirmed; check email configuration and logs"); }
  }
  return count;
}

async function warnEnterpriseUsage(month: string): Promise<void> {
  if (!env.RESEND_API_KEY.trim() || !env.UNDISPATCHED_ALERT_FROM.trim() ||
      !env.UNDISPATCHED_ALERT_EMAIL.trim()) {
    throw new Error("Existing alert email configuration unavailable");
  }
  const key = `google:place-details-enterprise:warning:${month}`;
  // Retry an unconfirmed delivery with the same provider idempotency key,
  // only inside its 24-hour validity window. No overlapping sends.
  const claimed = await prisma.$executeRaw`
    INSERT INTO "SystemSetting" ("key", "value", "createdAt", "updatedAt")
    VALUES (${key}, 'pending', NOW(), NOW())
    ON CONFLICT ("key") DO UPDATE SET "updatedAt" = NOW()
    WHERE "SystemSetting"."value" = 'pending'
      AND "SystemSetting"."updatedAt" <= NOW() - INTERVAL '5 minutes'
      AND "SystemSetting"."createdAt" > NOW() - INTERVAL '20 hours'`;
  if (!claimed) return;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
        "Idempotency-Key": `google-enterprise-warning/${month}` },
      body: JSON.stringify({
        from: env.UNDISPATCHED_ALERT_FROM, to: [env.UNDISPATCHED_ALERT_EMAIL],
        subject: `Speedy Sweeties: Google Enterprise usage reached 750 — ${month}`,
        text: "The backend has recorded at least 750 Place Details Enterprise request attempts this Google billing month (75% of the 1,000 free requests). Check Google Cloud Billing for account-wide usage; other clients and usage before this counter was deployed are not included. No request was made to Google to obtain this count."
      }), signal: controller.signal
    });
    if (!response.ok) throw new Error("Warning email rejected");
    const body = await response.json() as { id?: string };
    if (!body.id) throw new Error("Warning email acceptance unconfirmed");
    await prisma.systemSetting.update({ where: { key }, data: { value: "sent" } });
    console.info(`[Google Enterprise Usage] Warning accepted for ${month}`);
  } finally { clearTimeout(timer); }
}
