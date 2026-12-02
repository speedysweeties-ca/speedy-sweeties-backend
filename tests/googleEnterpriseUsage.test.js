const test = require("node:test");
const assert = require("node:assert/strict");
const { prisma } = require("../dist/lib/prisma");
const { env } = require("../dist/config/env");
const { enterpriseBillingMonth, recordEnterpriseHoursAttempt } = require("../dist/services/googleEnterpriseUsage.service");
const replace = (t, target, key, value) => {
  const old = target[key]; target[key] = value; t.after(() => { target[key] = old; });
};
test("Google monthly counters roll over at Pacific midnight, including daylight saving", () => {
  assert.equal(enterpriseBillingMonth(new Date("2026-12-01T07:59:59Z")), "2026-11");
  assert.equal(enterpriseBillingMonth(new Date("2026-12-01T08:00:00Z")), "2026-12");
  assert.equal(enterpriseBillingMonth(new Date("2027-07-01T06:59:59Z")), "2027-06");
  assert.equal(enterpriseBillingMonth(new Date("2027-07-01T07:00:00Z")), "2027-07");
});
test("both callers share an atomic monthly counter and send one warning at 750", async t => {
  const key = "google:place-details-enterprise:attempts:2026-12";
  const counts = new Map([[key, 748]]), warnings = new Map();
  let emails = 0;
  replace(t, env, "RESEND_API_KEY", "synthetic");
  replace(t, env, "UNDISPATCHED_ALERT_FROM", "Test <test@example.invalid>");
  replace(t, env, "UNDISPATCHED_ALERT_EMAIL", "owner@example.invalid");
  replace(t, prisma, "$queryRaw", async (sql, k) => {
    assert.match(sql.join("?"), /ON CONFLICT.*DO UPDATE/s);
    assert.match(sql.join("?"), /RETURNING "value"::integer AS count/);
    const count = (counts.get(k) || 0) + 1;
    counts.set(k, count); return [{ count }];
  });
  replace(t, prisma, "$executeRaw", async (sql, k) => {
    assert.match(sql.join("?"), /INTERVAL '20 hours'/);
    if (warnings.has(k)) return 0;
    warnings.set(k, "pending"); return 1;
  });
  replace(t, prisma.systemSetting, "update", async ({where,data}) => {
    warnings.set(where.key, data.value); return {};
  });
  replace(t, global, "fetch", async (url, init) => {
    assert.equal(url, "https://api.resend.com/emails");
    assert.equal(init.headers["Idempotency-Key"], "google-enterprise-warning/2026-12");
    const body = JSON.parse(init.body);
    assert.deepEqual(body.to, ["owner@example.invalid"]);
    assert.match(body.subject, /750/);
    emails++; return {ok:true,json:async()=>({id:"synthetic-mail"})};
  });
  const now = new Date("2026-12-02T10:00:00Z");
  assert.equal(await recordEnterpriseHoursAttempt(now), 749);
  assert.equal(emails, 0);
  assert.deepEqual((await Promise.all(Array.from({length:5},()=>recordEnterpriseHoursAttempt(now)))).sort((a,b)=>a-b), [750,751,752,753,754]);
  assert.equal(emails, 1);
  assert.equal(warnings.get("google:place-details-enterprise:warning:2026-12"), "sent");
  assert.equal(await recordEnterpriseHoursAttempt(new Date("2027-01-01T08:00:00Z")), 1);
  assert.equal(emails, 1);
});
test("counter storage failure rejects before a provider request", async t => {
  replace(t, prisma, "$queryRaw", async () => { throw new Error("synthetic DB outage"); });
  replace(t, global, "fetch", async () => { assert.fail("no provider calls on storage failure"); });
  await assert.rejects(recordEnterpriseHoursAttempt(new Date("2026-12-02T10:00:00Z")), /synthetic DB outage/);
});
