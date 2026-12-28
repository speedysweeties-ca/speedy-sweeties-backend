import { claimSyntheticEmail, assertNotSyntheticIntake, lockedPolicy } from "./syntheticOrderSafety.service";
import { assertSyntheticLoyaltyCredentialActive } from "./syntheticCredentialRevocation.service";
import { createHash, createHmac, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { Prisma, PrismaClient, Customer } from "@prisma/client";
import { z } from "zod";
import { verifyCustomerLoyaltyToken } from "../utils/jwt";
import type { VerificationChannel, VerificationDelivery } from "./privacyDelivery.service";
import { canonical, PrivacyRecoveryJournal, RecoveryError } from "./privacyRecoveryJournal";
import { recoveryState, type RecoveryState } from "./privacyRecoveryState";
import { scopedRecoveryEvidence } from "./privacyRecoveryEvidence";
import { INTAKE_POLICY, INTAKE_PURPOSE, INTAKE_GRANT_MS, intakeIssueSchema, signIntakeGrant, readIntakeGrant, type IntakeClaims, type IntakeActor } from "./privacyIntakeGrant";

export class PrivacyError extends Error {
  constructor(public status: number, public code: string) { super(code); }
}
export const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const secureEqual = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const phoneDigits = (value: string) => value.replace(/\D/g, "");
const normalizedEmail = (value: string | null | undefined) => value?.trim().toLowerCase() || "";
const e164Phone = (value: string) => {
  const digits = phoneDigits(value);
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  throw new PrivacyError(409, "MANUAL_REVIEW_REQUIRED");
};
const maskDestination = (channel: VerificationChannel, value: string) => {
  if (channel === "EMAIL") {
    const [local, domain] = value.split("@");
    return `${local?.slice(0, 1) || "*"}***@${domain || "***"}`;
  }
  return `••• ••• ${phoneDigits(value).slice(-4)}`;
};
const closed = ["DELIVERED", "CANCELLED"];
const cancellable = ["SUBMITTED", "REVIEWING", "HOLD"];
const DAY_MS = 24 * 60 * 60 * 1000;
export const ADOPTED_RETENTION_POLICY = "SS-RETENTION-2026-10-23";
export const ADOPTED_COMPLETION_TIMEFRAME = "Normally within 30 calendar days after verification; an ownership conflict or legal hold may require longer.";
export const ADOPTED_FISCAL_YEAR_END_MM_DD = "12-31";
export const ADOPTED_REQUEST_AUDIT_REVIEW_MONTHS = 24;
export const ADOPTED_ANTI_REACTIVATION_REVIEW_MONTHS = 24;
export const externalSystems = ["phones_and_synced_contacts", "messages_and_email", "staff_notes_and_exports", "logs_and_providers", "backups_and_restore"] as const;
export const retainedFinancialFields = ["recordIds", "orderNumber", "createdAt", "updatedAt", "paymentMethod", "orderStatus", "itemDescription", "quantity", "price", "receiptNumber", "itemTotal", "deliveryCharge", "taxOrFees", "grandTotal", "receiptChargeEvidence"] as const;
const future = z.string().datetime().refine(v => new Date(v).getTime() > Date.now(), "A future date is required");
const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const addCalendarMonths = (value: Date, months: number) => {
  const result = new Date(value);
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(day, lastDay));
  return result;
};
const receiptChargeEvidence = (notes: string | null) => {
  if (!notes) return undefined;
  const amount = (label: string) => notes.match(new RegExp(`${label}:\\s*\\$?([0-9]+(?:\\.[0-9]{1,2})?)`, "i"))?.[1];
  const count = notes.match(/Extra stops:\s*([0-9]+)/i)?.[1];
  const evidence = {
    ...(count ? { extraStops: Number(count) } : {}),
    ...(amount("Extra stop charge") ? { extraStopCharge: amount("Extra stop charge") } : {}),
    ...(amount("Distance surcharge") ? { distanceSurcharge: amount("Distance surcharge") } : {})
  };
  return Object.keys(evidence).length ? evidence : undefined;
};
export const retentionDecisionSchema = z.object({
  policyReference: z.string().trim().min(8).max(200),
  justification: z.string().trim().min(12).max(600),
  taxYearEnd: dateOnly,
  financialRetainUntil: future,
  personalFields: z.array(z.string()).length(0),
  financialFields: z.array(z.enum(retainedFinancialFields)).refine(v =>
    v.length === retainedFinancialFields.length && new Set(v).size === retainedFinancialFields.length),
  unlinkedRecordsReviewed: z.literal(true),
  confirmed: z.literal(true)
}).strict();
export type RetentionDecision = z.infer<typeof retentionDecisionSchema>;
export type ChallengeCredential = { trackingToken?: string; loyaltyToken?: string; accessToken?: string; intakeGrant?: string; destination?: string };
type Tx = Prisma.TransactionClient;
export async function privacyLock(tx: Tx) {
  // Shared with all order creation/update paths: no profile resurrection race.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(2601022)`;
}

export class PrivacyDeletionService {
  constructor(readonly db: PrismaClient, private key: string, private delivery: VerificationDelivery,
    private canFulfill: (decision?: RetentionDecision) => boolean = () => false,
    private completionTimeframe = "", private fiscalYearEndMonthDay = "", readonly recovery?: PrivacyRecoveryJournal) {
    if (key.length < 16) throw new Error("Privacy digest key is not configured");
    if (!completionTimeframe.trim() || completionTimeframe.length > 200) throw new Error("Privacy completion timeframe is not configured");
  }
  private async transition<T>(id: string, event: string, work: (tx: Tx) => Promise<T>): Promise<T> {
    if (!this.recovery) throw new PrivacyError(503, "PRIVACY_RECOVERY_STORE_REQUIRED");
    let intent: Awaited<ReturnType<PrivacyRecoveryJournal["intent"]>> | undefined;
    try {
      const result = await this.atomic(async tx => {
        const history = await this.recovery!.ready();
        const previous = history.cases.get(id) as RecoveryState | undefined;
        const before = await recoveryState(tx, id, s => this.hash(s), c => this.fingerprint(c), previous?.scope);
        if (before && (!previous || canonical(before.request) !== canonical(previous.request) || canonical(before.tasks) !== canonical(previous.tasks)))
          throw new RecoveryError("RECOVERY_UNRECORDED_DECISION");
        const beforeEvidenceDigest = before ? await scopedRecoveryEvidence(tx, this.recovery!, id, before.scope)
          : this.recovery!.evidenceDigest({ requestAbsent: id });
        const result = await work(tx);
        const actualId = (result as any)?.id || id;
        const state = await recoveryState(tx, actualId, s => this.hash(s), c => this.fingerprint(c), before?.scope || previous?.scope);
        if (!state) throw new RecoveryError("RECOVERY_STATE_REQUIRED");
        // All DB writes are still uncommitted. An independent durable intent must
        // be acknowledged before DB commit; a crash on either side remains open.
        intent = await this.recovery!.intent(history.head, event, state, {
          beforeEvidenceDigest, afterEvidenceDigest: await scopedRecoveryEvidence(tx, this.recovery!, actualId, state.scope)
        });
        return result;
      });
      await this.recovery.committed(intent!);
      return result;
    } catch (error) {
      if (error instanceof PrivacyError) throw error;
      // Never auto-abort an intent: the DB commit outcome may be uncertain.
      throw new PrivacyError(503, error instanceof RecoveryError ? error.code : "PRIVACY_RECOVERY_UNAVAILABLE");
    }
  }
  async assertRecoveryReady() {
    if (!this.recovery) throw new PrivacyError(503, "PRIVACY_RECOVERY_STORE_REQUIRED");
    try { await this.recovery.ready(); }
    catch (error) { throw new PrivacyError(503, error instanceof RecoveryError ? error.code : "PRIVACY_RECOVERY_UNAVAILABLE"); }
  }
  private validateFinancialExpiry(orders: { createdAt: Date }[], decision: RetentionDecision) {
    if (!/^\d{2}-\d{2}$/.test(this.fiscalYearEndMonthDay)) throw new PrivacyError(503, "FISCAL_YEAR_END_REQUIRED");
    const taxYearEnd = new Date(`${decision.taxYearEnd}T23:59:59.999Z`);
    if (Number.isNaN(taxYearEnd.getTime()) || decision.taxYearEnd.slice(5) !== this.fiscalYearEndMonthDay) {
      throw new PrivacyError(400, "INVALID_TAX_YEAR_END");
    }
    const latest = orders.reduce((value, order) => order.createdAt > value ? order.createdAt : value, new Date(0));
    const previousYearEnd = new Date(taxYearEnd);
    previousYearEnd.setUTCFullYear(previousYearEnd.getUTCFullYear() - 1);
    if (latest > taxYearEnd || latest <= previousYearEnd) throw new PrivacyError(400, "INVALID_TAX_YEAR_END");
    const minimum = new Date(taxYearEnd);
    minimum.setUTCFullYear(minimum.getUTCFullYear() + 6);
    if (new Date(decision.financialRetainUntil) < minimum) throw new PrivacyError(400, "FINANCIAL_RETENTION_TOO_SHORT");
  }
  hash(value: string) { return createHmac("sha256", this.key).update(`privacy-v1:${value}`).digest("hex"); }
  fingerprint(c: Customer) { return this.hash(JSON.stringify([c.id, c.normalizedPhone, c.normalizedEmail, c.privacyVerifiedEmail, c.privacyVerifiedEmailAt])); }
  async atomic<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try { return await this.db.$transaction(async tx => { await privacyLock(tx); return work(tx); }, { timeout: 15000 }); }
      catch (e) { if (attempt >= 2 || !(e instanceof Prisma.PrismaClientKnownRequestError) || e.code !== "P2034") throw e; }
    }
  }
  private destinationHash(channel: VerificationChannel, destination: string) {
    return this.hash(`destination:${channel}:${destination.toLowerCase()}`);
  }
  private async contactFor(tx: Tx, customer: Customer, sourceOrder: { phone: string; email: string }, expected?: string) {
    const email = normalizedEmail(customer.normalizedEmail);
    const emailEligible = !!email && normalizedEmail(sourceOrder.email) === email &&
      await tx.customer.count({ where: { normalizedEmail: email } }) === 1;
    const phone = phoneDigits(customer.normalizedPhone);
    const phoneEligible = !!phone && phoneDigits(sourceOrder.phone) === phone &&
      await tx.customer.count({ where: { normalizedPhone: phone } }) === 1;
    if ((!expected || expected === "EMAIL") && emailEligible) {
      return { channel: "EMAIL" as const, destination: email };
    }
    if ((!expected || expected === "PHONE") && phoneEligible) {
      return { channel: "PHONE" as const, destination: e164Phone(phone) };
    }
    throw new PrivacyError(409, "MANUAL_REVIEW_REQUIRED");
  }
  private intakeClaims(grant: string) {
    const claims = readIntakeGrant(grant, value => this.hash(value));
    if (!claims) throw new PrivacyError(401, "INTAKE_UNAVAILABLE");
    return claims;
  }
  private async intakeApprover(tx: Tx, actor: IntakeActor) {
    const allowed = (process.env.PRIVACY_ADMIN_USER_IDS || "").split(",").filter(Boolean);
    const user = await tx.user.findUnique({ where: { id: actor.userId } });
    // This adopted exception is Robert-only. A changed multi-admin configuration
    // must not silently extend personal-recognition authority to another person.
    if (allowed.length !== 1 || allowed[0] !== actor.userId || !user || user.role !== "ADMIN" ||
        !user.isActive || user.passwordChangeRequired || user.forceLogoutAt || user.authVersion !== actor.authVersion)
      throw new PrivacyError(403, "PRIVACY_ADMIN_REQUIRED");
    return user;
  }
  private async intakeScope(tx: Tx, subjectId: string, sourceOrderId: string) {
    const p = await this.candidateScope(tx, subjectId, sourceOrderId);
    const c = p.customer, o = p.sourceOrder;
    const identities = await tx.customer.count({ where: { OR: [
      { normalizedPhone: c.normalizedPhone }, ...(c.normalizedEmail ? [{ normalizedEmail: c.normalizedEmail }] : [])
    ] } });
    if (identities !== 1 || p.unlinkedOrderIds.length || p.conflictingLinkedOrderIds.length ||
        o.customerName.trim().toLowerCase() !== c.normalizedFullName || phoneDigits(o.phone) !== c.normalizedPhone ||
        normalizedEmail(o.email) !== normalizedEmail(c.normalizedEmail))
      throw new PrivacyError(409, "INTAKE_OWNERSHIP_REVIEW_REQUIRED");
    return p;
  }
  private async intakeHistoricalEmail(tx: Tx, p: Awaited<ReturnType<PrivacyDeletionService["candidateScope"]>>,
    priorId: string, receivedAt: string) {
    const old = await tx.privacyChallenge.findUnique({ where: { id: priorId } });
    const contact = await this.contactFor(tx, p.customer, p.sourceOrder, "EMAIL");
    if (!old || !["DELETE", "ENROLL_DELETE"].includes(old.purpose) || old.channel !== "EMAIL" || !old.verifiedAt ||
        old.verifiedAt >= new Date(receivedAt) || old.subjectId !== p.customer.id || old.sourceOrderId !== p.sourceOrder.id ||
        old.contactFingerprint !== this.fingerprint(p.customer) ||
        old.destinationHash !== this.destinationHash("EMAIL", contact.destination))
      throw new PrivacyError(409, "INTAKE_OWNERSHIP_REVIEW_REQUIRED");
    return contact.destination;
  }
  async previewIntake(subjectId: string, sourceOrderId: string, actor: IntakeActor) {
    await this.assertRecoveryReady();
    return this.atomic(async tx => {
      await this.intakeApprover(tx, actor);
      const p = await this.intakeScope(tx, subjectId, sourceOrderId);
      return { subjectId, sourceOrderId, scopeHash: p.hash, orderCount: p.orders.length, activeOrders: p.activeOrders,
        policyReference: INTAKE_POLICY, message: "Preview only. Finding records does not establish ownership or send a code." };
    });
  }
  async issueIntake(raw: unknown, actor: IntakeActor) {
    const parsed = intakeIssueSchema.safeParse(raw);
    if (!parsed.success) throw new PrivacyError(400, "INTAKE_EVIDENCE_REQUIRED");
    const input = parsed.data;
    if (new Date(input.receivedAt).getTime() > Date.now()) throw new PrivacyError(400, "INTAKE_EVIDENCE_REQUIRED");
    await this.assertRecoveryReady();
    return this.atomic(async tx => {
      await this.intakeApprover(tx, actor);
      await assertNotSyntheticIntake(tx, input.subjectId);
      const p = await this.intakeScope(tx, input.subjectId, input.sourceOrderId);
      if (p.hash !== input.scopeHash) throw new PrivacyError(409, "STALE_PREVIEW");
      const destination = normalizedEmail(input.destination);
      if (input.evidence.method === "HISTORICAL_VERIFIED_EMAIL" && destination !==
          await this.intakeHistoricalEmail(tx, p, input.evidence.priorChallengeId, input.receivedAt))
        throw new PrivacyError(409, "INTAKE_OWNERSHIP_REVIEW_REQUIRED");
      await this.intakeDestination(tx, p.customer.id, destination);
      const destinationHash = this.destinationHash("EMAIL", destination), requesterHash = this.hash(`intake-admin:${actor.userId}`);
      if (await tx.privacyChallenge.count({ where: { createdAt: { gte: new Date(Date.now() - 3600000) },
        OR: [{ phoneHash: destinationHash }, { requesterHash }] } }) >= 5) throw new PrivacyError(429, "TRY_LATER");
      const id = randomUUID(), now = Date.now();
      const claims: IntakeClaims = { v: 1, policy: INTAKE_POLICY, id, actorId: actor.userId, authVersion: actor.authVersion,
        scopeHash: p.hash, destinationHash, fingerprint: this.fingerprint(p.customer),
        reviewHash: this.hash(`intake-review-v1:${canonical({ ...input, privateReviewReference:
          this.hash(`intake-private-reference:${input.privateReviewReference}`), destination: destinationHash })}`),
        receivedAt: input.receivedAt, method: input.evidence.method,
        ...(input.evidence.method === "HISTORICAL_VERIFIED_EMAIL" ? { priorChallengeId: input.evidence.priorChallengeId } : {}),
        issuedAt: now, expiresAt: now + INTAKE_GRANT_MS };
      await tx.privacyChallenge.updateMany({ where: { subjectId: p.customer.id, purpose: INTAKE_PURPOSE, consumedAt: null },
        data: { consumedAt: new Date(), codeHash: "superseded" } });
      await tx.privacyChallenge.create({ data: { id, subjectId: p.customer.id, sourceOrderId: p.sourceOrder.id,
        purpose: INTAKE_PURPOSE, channel: "EMAIL", destinationHash, phoneHash: destinationHash, requesterHash,
        contactFingerprint: claims.fingerprint, completionTimeframe: this.completionTimeframe.trim(),
        codeHash: "unissued", delivery: "INTAKE_READY", expiresAt: new Date(claims.expiresAt) } });
      return { intakeGrant: signIntakeGrant(claims, value => this.hash(value)), expiresAt: new Date(claims.expiresAt).toISOString(),
        maskedDestination: maskDestination("EMAIL", destination),
        message: "Private one-use recovery reference. No email was sent and no deletion request was submitted." };
    });
  }
  private async intakeDestination(tx: Tx, subjectId: string, destination: string) {
    if (!z.string().email().max(254).safeParse(destination).success ||
        await tx.customer.count({ where: { normalizedEmail: destination, id: { not: subjectId } } }))
      throw new PrivacyError(401, "INTAKE_UNAVAILABLE");
  }
  private async intakeBound(tx: Tx, grant: string, sent: boolean, destination?: string) {
    const claims = this.intakeClaims(grant);
    await this.intakeApprover(tx, { userId: claims.actorId, authVersion: claims.authVersion });
    const c = await tx.privacyChallenge.findUnique({ where: { id: claims.id } });
    if (!c || c.purpose !== INTAKE_PURPOSE || !c.subjectId || !c.sourceOrderId || c.channel !== "EMAIL" || c.accessId ||
        c.consumedAt || c.expiresAt <= new Date() || c.contactFingerprint !== claims.fingerprint ||
        c.destinationHash !== claims.destinationHash || (sent && c.delivery !== "SENT"))
      throw new PrivacyError(401, "INTAKE_UNAVAILABLE");
    const p = await this.intakeScope(tx, c.subjectId, c.sourceOrderId);
    if (p.hash !== claims.scopeHash || this.fingerprint(p.customer) !== claims.fingerprint)
      throw new PrivacyError(409, "STALE_PREVIEW");
    if (claims.method === "HISTORICAL_VERIFIED_EMAIL" && this.destinationHash("EMAIL",
      await this.intakeHistoricalEmail(tx, p, claims.priorChallengeId!, claims.receivedAt)) !== claims.destinationHash)
      throw new PrivacyError(401, "INTAKE_UNAVAILABLE");
    if (destination !== undefined) {
      const email = normalizedEmail(destination);
      if (this.destinationHash("EMAIL", email) !== claims.destinationHash) throw new PrivacyError(401, "INTAKE_UNAVAILABLE");
      await this.intakeDestination(tx, p.customer.id, email);
    }
    return { claims, c, ...p };
  }
  private intakeProof(claims: IntakeClaims) { return this.hash(`intake-proof-v1:${canonical(claims)}`); }
  private async redeemIntake(grant: string, rawDestination: string, requester: string) {
    await this.assertRecoveryReady();
    const destination = normalizedEmail(rawDestination), code = String(randomInt(10000000, 100000000));
    const id = await this.atomic(async tx => {
      const { c } = await this.intakeBound(tx, grant, false, destination);
      await claimSyntheticEmail(tx, c.subjectId!, "EMAIL", destination);
      if (c.delivery !== "INTAKE_READY") throw new PrivacyError(409, "INTAKE_ALREADY_REDEEMED");
      const requesterHash = this.hash(`ip:${requester}`);
      if (await tx.privacyChallenge.count({ where: { id: { not: c.id }, createdAt: { gte: new Date(Date.now() - 3600000) },
        OR: [{ phoneHash: c.phoneHash }, { requesterHash }] } }) >= 5) throw new PrivacyError(429, "TRY_LATER");
      await tx.privacyChallenge.update({ where: { id: c.id }, data: { delivery: "PENDING", requesterHash,
        codeHash: this.hash(`${c.id}:${code}`), expiresAt: new Date(Date.now() + 10 * 60000) } });
      return c.id;
    });
    // Reservation commits before the only external call. No retry can send twice.
    try {
      const started = await this.delivery.start({ channel: "EMAIL", to: destination, code, id });
      await this.atomic(async tx => {
        const { c } = await this.intakeBound(tx, grant, false, destination);
        if (c.delivery !== "PENDING") throw new PrivacyError(409, "INTAKE_ALREADY_REDEEMED");
        await tx.privacyChallenge.update({ where: { id }, data: { delivery: "SENT", providerReference: started.reference } });
      });
    } catch {
      // Leave the reservation unusable even if provider/DB outcome is uncertain.
      throw new PrivacyError(503, "VERIFICATION_DELIVERY_UNAVAILABLE");
    }
    return { challengeId: id, channel: "EMAIL", maskedDestination: maskDestination("EMAIL", destination),
      completionTimeframe: this.completionTimeframe.trim(), message: "A code was sent. Confirming the code alone does not submit deletion." };
  }
  private async verifyIntake(id: string, code: string, grant: string, destination?: string) {
    await this.assertRecoveryReady();
    const prepared = await this.atomic(async tx => {
      const p = await this.intakeBound(tx, grant, true, destination);
      if (p.c.id !== id || p.c.attempts >= 5) return null;
      await tx.privacyChallenge.update({ where: { id }, data: { attempts: { increment: 1 } } });
      return p;
    });
    if (!prepared || !secureEqual(prepared.c.codeHash, this.hash(`${id}:${code}`)))
      throw new PrivacyError(400, "INVALID_OR_EXPIRED_CODE");
    await this.atomic(async tx => {
      const p = await this.intakeBound(tx, grant, true, destination);
      if (p.c.id !== id || p.c.attempts > 5) throw new PrivacyError(400, "INVALID_OR_EXPIRED_CODE");
      await tx.privacyChallenge.update({ where: { id }, data: { verifiedAt: new Date() } });
    });
    return { proof: this.intakeProof(prepared.claims) };
  }

  private async bootstrap(tx: Tx, credential: ChallengeCredential) {
    const supplied = [credential.trackingToken, credential.loyaltyToken, credential.accessToken].filter(Boolean);
    if (supplied.length !== 1) throw new PrivacyError(400, "INVALID_REQUEST");
    // Revocation uses the same privacy->policy locks. A request waiting behind it
    // must resolve the tracking hash/loyalty cutoff again before any email claim.
    await lockedPolicy(tx);
    if (credential.accessToken) {
      const access = await tx.privacyAccessCredential.findUnique({ where: { tokenHash: digest(credential.accessToken) } });
      if (!access || access.revokedAt) throw new PrivacyError(401, "VERIFICATION_REQUIRED");
      const customer = await tx.customer.findUnique({ where: { id: access.customerId } });
      const sourceOrder = await tx.order.findUnique({ where: { id: access.sourceOrderId } });
      if (!customer || !sourceOrder || sourceOrder.customerId !== customer.id || sourceOrder.privacyErasedAt) {
        throw new PrivacyError(401, "VERIFICATION_REQUIRED");
      }
      const contact = await this.contactFor(tx, customer, sourceOrder, access.channel);
      if (this.destinationHash(contact.channel, contact.destination) !== access.destinationHash) {
        throw new PrivacyError(401, "VERIFICATION_REQUIRED");
      }
      await tx.privacyAccessCredential.update({ where: { id: access.id }, data: { lastUsedAt: new Date() } });
      return { customer, sourceOrder, contact, accessId: access.id, purpose: "DELETE" };
    }
    if (credential.trackingToken) {
      const sourceOrder = await tx.order.findUnique({ where: { trackingTokenHash: digest(credential.trackingToken) } });
      if (!sourceOrder || !sourceOrder.customerId || sourceOrder.privacyErasedAt ||
          !sourceOrder.trackingTokenExpiresAt || sourceOrder.trackingTokenExpiresAt <= new Date()) {
        throw new PrivacyError(401, "VERIFICATION_REQUIRED");
      }
      const customer = await tx.customer.findUnique({ where: { id: sourceOrder.customerId } });
      if (!customer) throw new PrivacyError(401, "VERIFICATION_REQUIRED");
      return { customer, sourceOrder, contact: await this.contactFor(tx, customer, sourceOrder), accessId: null, purpose: "ENROLL_DELETE" };
    }
    try {
      const payload = verifyCustomerLoyaltyToken(credential.loyaltyToken!);
      await assertSyntheticLoyaltyCredentialActive(tx, payload);
      const customer = await tx.customer.findUnique({ where: { id: payload.sub } });
      const sourceOrder = customer && await tx.order.findFirst({
        where: { customerId: customer.id, privacyErasedAt: null }, orderBy: [{ createdAt: "desc" }, { id: "desc" }]
      });
      if (!customer || !sourceOrder) throw new Error("unavailable");
      return { customer, sourceOrder, contact: await this.contactFor(tx, customer, sourceOrder), accessId: null, purpose: "ENROLL_DELETE" };
    } catch (error) {
      if (error instanceof PrivacyError) throw error;
      throw new PrivacyError(401, "VERIFICATION_REQUIRED");
    }
  }
  async challenge(credential: ChallengeCredential, requester: string) {
    if (credential.intakeGrant) {
      if (credential.accessToken || credential.trackingToken || credential.loyaltyToken) throw new PrivacyError(400, "INVALID_REQUEST");
      return this.redeemIntake(credential.intakeGrant, credential.destination || "", requester);
    }
    if (credential.destination) throw new PrivacyError(400, "INVALID_REQUEST");
    await this.assertRecoveryReady();
    const id = randomUUID(), code = String(randomInt(10000000, 100000000));
    const requesterHash = this.hash(`ip:${requester}`);
    const target = await this.atomic(async tx => {
      const resolved = await this.bootstrap(tx, credential);
      const contactHash = this.destinationHash(resolved.contact.channel, resolved.contact.destination);
      const since = new Date(Date.now() - 3600000);
      const attempts = await tx.privacyChallenge.count({ where: { createdAt: { gte: since }, OR: [{ phoneHash: contactHash }, { requesterHash }] } });
      if (attempts >= 5) throw new PrivacyError(429, "TRY_LATER");
      await claimSyntheticEmail(tx, resolved.customer.id, resolved.contact.channel, resolved.contact.destination);
      await tx.privacyChallenge.create({ data: {
        id, subjectId: resolved.customer.id, sourceOrderId: resolved.sourceOrder.id,
        accessId: resolved.accessId, purpose: resolved.purpose, channel: resolved.contact.channel,
        destinationHash: contactHash, completionTimeframe: this.completionTimeframe.trim(),
        contactFingerprint: this.fingerprint(resolved.customer), phoneHash: contactHash, requesterHash,
        codeHash: this.hash(`${id}:${code}`), expiresAt: new Date(Date.now() + 10 * 60000)
      } });
      return { ...resolved.contact, contactHash, subjectId: resolved.customer.id };
    });
    try {
      const started = await this.delivery.start({ channel: target.channel, to: target.destination, code, id });
      await this.atomic(async tx => {
        const current = await tx.privacyChallenge.findUnique({ where: { id } });
        if (!current || current.consumedAt) throw new PrivacyError(503, "VERIFICATION_DELIVERY_UNAVAILABLE");
        // Twilio Verify checks an active code by destination. Keep only the newest
        // challenge usable so a resend cannot accidentally validate an older app
        // challenge for the same customer and destination.
        await tx.privacyChallenge.updateMany({ where: {
          subjectId: target.subjectId, id: { not: id }, consumedAt: null
        }, data: { consumedAt: new Date(), codeHash: "superseded" } });
        await tx.privacyChallenge.update({ where: { id }, data: {
          delivery: "SENT", providerReference: started.reference
        } });
      });
    } catch {
      // The caller already supplied an authenticated customer/order credential, so
      // an unavailable transport can be reported without exposing a public contact.
      throw new PrivacyError(503, "VERIFICATION_DELIVERY_UNAVAILABLE");
    }
    return { challengeId: id, channel: target.channel, maskedDestination: maskDestination(target.channel, target.destination),
      completionTimeframe: this.completionTimeframe.trim(),
      message: `A verification code was sent to ${maskDestination(target.channel, target.destination)}. No account has been deleted.` };
  }
  async verify(id: string, code: string, accessToken?: string, intakeGrant?: string, intakeDestination?: string) {
    if (intakeGrant) {
      if (accessToken) throw new PrivacyError(400, "INVALID_REQUEST");
      if (!intakeDestination) throw new PrivacyError(400, "INVALID_REQUEST");
      return this.verifyIntake(id, code, intakeGrant, intakeDestination);
    }
    await this.assertRecoveryReady();
    const prepared = await this.atomic(async tx => {
      const c = await tx.privacyChallenge.findUnique({ where: { id } });
      if (!c || c.purpose === INTAKE_PURPOSE || c.expiresAt <= new Date() || c.consumedAt || c.attempts >= 5 || c.delivery !== "SENT" ||
          !c.subjectId || !c.sourceOrderId || !c.channel || !c.destinationHash) return null;
      // Commit failed attempts, rather than throwing and rolling back the attempt counter.
      await tx.privacyChallenge.update({ where: { id }, data: { attempts: { increment: 1 } } });
      const customer = await tx.customer.findUnique({ where: { id: c.subjectId } });
      const sourceOrder = await tx.order.findUnique({ where: { id: c.sourceOrderId } });
      if (!customer || !sourceOrder || sourceOrder.customerId !== customer.id || sourceOrder.privacyErasedAt ||
          this.fingerprint(customer) !== c.contactFingerprint) return null;
      const contact = await this.contactFor(tx, customer, sourceOrder, c.channel);
      if (this.destinationHash(contact.channel, contact.destination) !== c.destinationHash) return null;
      if (c.accessId) {
        if (!accessToken) return null;
        const access = await tx.privacyAccessCredential.findUnique({ where: { tokenHash: digest(accessToken) } });
        if (!access || access.id !== c.accessId || access.customerId !== customer.id || access.revokedAt) return null;
      } else if (!accessToken || !/^[a-f0-9]{64}$/.test(accessToken)) return null;
      return { c, customer, contact };
    });
    if (!prepared) throw new PrivacyError(400, "INVALID_OR_EXPIRED_CODE");
    const approved = prepared.c.channel === "EMAIL"
      ? secureEqual(prepared.c.codeHash, this.hash(`${id}:${code}`))
      : await this.delivery.check({ channel: "PHONE", to: prepared.contact.destination, code, reference: prepared.c.providerReference || undefined });
    if (!approved) throw new PrivacyError(400, "INVALID_OR_EXPIRED_CODE");
    await this.atomic(async tx => {
      const c = await tx.privacyChallenge.findUnique({ where: { id } });
      const customer = c?.subjectId && await tx.customer.findUnique({ where: { id: c.subjectId } });
      const sourceOrder = c?.sourceOrderId && await tx.order.findUnique({ where: { id: c.sourceOrderId } });
      if (!c || !customer || !sourceOrder || c.consumedAt || c.expiresAt <= new Date() ||
          sourceOrder.customerId !== customer.id || sourceOrder.privacyErasedAt ||
          this.fingerprint(customer) !== c.contactFingerprint || !c.channel || !c.destinationHash) {
        throw new PrivacyError(400, "INVALID_OR_EXPIRED_CODE");
      }
      const contact = await this.contactFor(tx, customer, sourceOrder, c.channel);
      if (this.destinationHash(contact.channel, contact.destination) !== c.destinationHash) {
        throw new PrivacyError(400, "INVALID_OR_EXPIRED_CODE");
      }
      let accessId = c.accessId;
      if (!accessId) {
        const tokenHash = digest(accessToken!);
        const existing = await tx.privacyAccessCredential.findUnique({ where: { tokenHash } });
        if (existing && existing.customerId !== customer.id) throw new PrivacyError(409, "MANUAL_REVIEW_REQUIRED");
        await tx.privacyAccessCredential.updateMany({ where: { customerId: customer.id, revokedAt: null }, data: { revokedAt: new Date() } });
        const access = existing
          ? await tx.privacyAccessCredential.update({ where: { id: existing.id }, data: {
              sourceOrderId: sourceOrder.id, channel: contact.channel, destinationHash: c.destinationHash,
              revokedAt: null, lastUsedAt: new Date()
            } })
          : await tx.privacyAccessCredential.create({ data: {
              customerId: customer.id, sourceOrderId: sourceOrder.id, tokenHash,
              channel: contact.channel, destinationHash: c.destinationHash
            } });
        accessId = access.id;
      }
      await tx.privacyChallenge.update({ where: { id }, data: { accessId, verifiedAt: new Date() } });
    });
    return { proof: this.hash(`proof:${id}`) };
  }
  async submit(input: { id: string; token: string; challengeId: string; proof: string; accessToken: string; intakeGrant?: string; intakeDestination?: string; confirmed?: boolean }) {
    if (input.intakeGrant && (input.confirmed !== true || input.accessToken || !input.intakeDestination)) throw new PrivacyError(400, "EXPLICIT_CONFIRMATION_REQUIRED");
    return this.transition(input.id, "SUBMIT", async tx => {
      const existing = await tx.privacyDeletionRequest.findUnique({ where: { id: input.id } });
      if (existing) {
        this.authorize(existing.tokenHash, input.token);
        return this.publicStatus(existing);
      }
      const c = await tx.privacyChallenge.findUnique({ where: { id: input.challengeId } });
      const customer = c?.subjectId && await tx.customer.findUnique({ where: { id: c.subjectId } });
      const sourceOrder = c?.sourceOrderId && await tx.order.findUnique({ where: { id: c.sourceOrderId } });
      const access = c?.accessId && await tx.privacyAccessCredential.findUnique({ where: { tokenHash: digest(input.accessToken) } });
      const active = customer && await tx.privacyDeletionRequest.findUnique({ where: { activeSubject: customer.id } });
      if (active) {
        const recorded = (await this.recovery!.ready()).cases.get(active.id) as RecoveryState | undefined;
        const current = await recoveryState(tx, active.id, s => this.hash(s), c => this.fingerprint(c), recorded?.scope);
        if (!recorded || !current || canonical(current.request) !== canonical(recorded.request) || canonical(current.tasks) !== canonical(recorded.tasks))
          throw new RecoveryError("RECOVERY_UNRECORDED_DECISION");
      }
      if (active && secureEqual(active.tokenHash, digest(input.token))) return this.publicStatus(active);
      if (input.intakeGrant) {
        const bound = await this.intakeBound(tx, input.intakeGrant, true, input.intakeDestination);
        if (!c || bound.c.id !== c.id || !c.verifiedAt ||
            !secureEqual(this.intakeProof(bound.claims), input.proof) ||
            (active && active.sourceOrderId !== sourceOrder?.id)) throw new PrivacyError(401, "VERIFICATION_REQUIRED");
      } else {
        if (!c || !c.verifiedAt || c.consumedAt || c.expiresAt <= new Date() || !customer || !sourceOrder ||
            sourceOrder.customerId !== customer.id || sourceOrder.privacyErasedAt || !access || access.revokedAt || access.id !== c.accessId ||
            access.customerId !== customer.id || c.contactFingerprint !== this.fingerprint(customer) ||
            !secureEqual(this.hash(`proof:${c.id}`), input.proof))
          throw new PrivacyError(401, "VERIFICATION_REQUIRED");
      }
      if (!c || !customer || !sourceOrder) throw new PrivacyError(401, "VERIFICATION_REQUIRED");
      await tx.privacyChallenge.update({ where: { id: c.id }, data: { consumedAt: new Date() } });
      const intake = input.intakeGrant ? this.intakeClaims(input.intakeGrant) : null;
      const intakeAudit = intake ? [{ actorId: intake.actorId, event: `ADMIN_INTAKE:${INTAKE_POLICY}:${intake.reviewHash}` }] : [];
      if (active) {
        return this.publicStatus(await tx.privacyDeletionRequest.update({ where: { id: active.id }, data: {
          tokenHash: digest(input.token), version: { increment: 1 },
          audit: { create: [...intakeAudit, { actorId: "customer", event: "STATUS_CREDENTIAL_RECOVERED" }] }
        } }));
      }
      const request = await tx.privacyDeletionRequest.create({ data: {
        id: input.id, tokenHash: digest(input.token), challengeId: c.id, subjectId: customer.id, sourceOrderId: sourceOrder.id,
        activeSubject: customer.id, contactFingerprint: this.fingerprint(customer), completionTimeframe: c.completionTimeframe!,
        dueAt: new Date(Date.now() + 30 * DAY_MS),
        audit: { create: [...intakeAudit, { actorId: "customer", event: "SUBMITTED" }] }
      } });
      return this.publicStatus(request);
    });
  }
  authorize(expected: string, token: string) { if (!secureEqual(expected, digest(token))) throw new PrivacyError(404, "REQUEST_UNAVAILABLE"); }
  publicStatus(r: { id: string; status: string; version: number; summary: string | null; completionTimeframe: string; dueAt: Date }) {
    return { id: r.id, status: r.status, version: r.version, canCancel: cancellable.includes(r.status),
      message: r.status === "COMPLETED" ? "Deletion completed for eligible records. Retention details are below." :
        r.status === "CANCELLED" ? "Request cancelled. Your account was not deleted by this request." :
        r.status === "FULFILLING" ? "Fulfillment has started. Required external-system checks are still pending; deletion is not complete." :
        "Request received. Your account has not been deleted. We will review identity, active deliveries and required retention.",
      completionTimeframe: r.completionTimeframe, dueAt: r.dueAt.toISOString(), retentionSummary: r.summary };
  }
  async status(id: string, token: string) {
    await this.assertRecoveryReady();
    const r = await this.db.privacyDeletionRequest.findUnique({ where: { id } });
    if (!r) throw new PrivacyError(404, "REQUEST_UNAVAILABLE");
    this.authorize(r.tokenHash, token); return this.publicStatus(r);
  }
  async cancel(id: string, token: string) {
    return this.transition(id, "CANCEL", async tx => {
      const r = await tx.privacyDeletionRequest.findUnique({ where: { id } });
      if (!r) throw new PrivacyError(404, "REQUEST_UNAVAILABLE");
      this.authorize(r.tokenHash, token);
      if (r.status === "CANCELLED") return this.publicStatus(r);
      if (!cancellable.includes(r.status)) throw new PrivacyError(409, "FULFILLMENT_ALREADY_STARTED");
      const closedAt = new Date();
      return this.publicStatus(await tx.privacyDeletionRequest.update({ where: { id }, data: {
        status: "CANCELLED", activeSubject: null, version: { increment: 1 }, closedAt,
        requestAuditReviewAt: addCalendarMonths(closedAt, ADOPTED_REQUEST_AUDIT_REVIEW_MONTHS),
        audit: { create: { actorId: "customer", event: "CANCELLED" } }
      } }));
    });
  }
  // Offline/operator integration only: no new public HTTP route or UI control.
  async hold(id: string, actor: string) {
    return this.transition(id, "HOLD", async tx => {
      const r = await tx.privacyDeletionRequest.findUniqueOrThrow({ where: { id } });
      if (!cancellable.includes(r.status) || r.databaseErasedAt) throw new PrivacyError(409, "INVALID_STATE");
      return this.publicStatus(await tx.privacyDeletionRequest.update({ where: { id }, data: {
        status: "HOLD", version: { increment: 1 }, audit: { create: { actorId: actor, event: "HOLD" } }
      } }));
    });
  }
  private async candidateScope(tx: Tx, subjectId: string, sourceOrderId: string) {
    await tx.$queryRaw`SELECT id FROM "Customer" WHERE id = ${subjectId} FOR UPDATE`;
    const customer = await tx.customer.findUnique({ where: { id: subjectId }, include: { savedAddresses: { orderBy: { id: "asc" } } } });
    if (!customer) throw new PrivacyError(409, "SUBJECT_UNAVAILABLE");
    const sourceOrder = await tx.order.findUnique({ where: { id: sourceOrderId } });
    if (!sourceOrder || sourceOrder.customerId !== customer.id || sourceOrder.privacyErasedAt) {
      throw new PrivacyError(409, "SOURCE_ORDER_UNAVAILABLE");
    }
    const orders = await tx.order.findMany({ where: { customerId: customer.id }, orderBy: { id: "asc" }, include: { items: true, digitalReceipt: true, helpRequest: true } });
    const sourceIdentity = JSON.stringify([
      sourceOrder.customerName.trim().toLowerCase(), phoneDigits(sourceOrder.phone), normalizedEmail(sourceOrder.email)
    ]);
    const conflictingLinkedOrderIds = orders.filter(order => order.id !== sourceOrder.id && JSON.stringify([
      order.customerName.trim().toLowerCase(), phoneDigits(order.phone), normalizedEmail(order.email)
    ]) !== sourceIdentity).map(order => order.id);
    // Detached historical orders are deliberately flagged for human identity review, not swept by a phone/email guess.
    const unlinked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Order" WHERE "customerId" IS NULL AND "privacyErasedAt" IS NULL AND regexp_replace(phone, '[^0-9]', '', 'g') = ${phoneDigits(sourceOrder.phone)}`;
    const hash = digest(JSON.stringify({ customer, sourceOrder, orders, unlinked, conflictingLinkedOrderIds }));
    return { customer, sourceOrder, orders, hash,
      activeOrders: orders.filter(o => !closed.includes(o.orderStatus)).map(o => o.id),
      unlinkedOrderIds: unlinked.map(o => o.id), conflictingLinkedOrderIds };
  }
  async preview(tx: Tx, id: string) {
    const r = await tx.privacyDeletionRequest.findUniqueOrThrow({ where: { id } });
    if (!r.subjectId) throw new PrivacyError(409, "SUBJECT_UNAVAILABLE");
    const scope = await this.candidateScope(tx, r.subjectId, r.sourceOrderId);
    if (this.fingerprint(scope.customer) !== r.contactFingerprint) throw new PrivacyError(409, "CONTACT_CHANGED_REVERIFY");
    return { request: r, ...scope };
  }
  async impact(id: string) {
    await this.assertRecoveryReady();
    return this.atomic(async tx => {
      const p = await this.preview(tx, id);
      return { id, version: p.request.version, previewHash: p.hash, orderCount: p.orders.length,
        sourceOrderId: p.sourceOrder.id, activeOrders: p.activeOrders, unlinkedOrderIds: p.unlinkedOrderIds,
        conflictingLinkedOrderIds: p.conflictingLinkedOrderIds,
        financialFields: retainedFinancialFields, externalSystems,
        dueAt: p.request.dueAt,
        removes: "Customer profile, saved addresses, preferences and loyalty; copied order contact/address/geocode/instructions; help messages; retention drafts; order push/tracking credentials; dispatch and pickup history. Catalog links and free-text receipt notes are removed. Item descriptions and recognized receipt-charge facts remain only as restricted receipt/transaction evidence with quantities, prices and totals." };
    });
  }
  async fulfill(id: string, actor: string, version: number, previewHash: string, rawDecision: unknown) {
    const parsed = retentionDecisionSchema.safeParse(rawDecision);
    if (!parsed.success) throw new PrivacyError(400, "VALIDATED_RETENTION_DECISION_REQUIRED");
    const decision = parsed.data;
    if (!this.canFulfill(decision)) throw new PrivacyError(503, "FULFILLMENT_DISABLED");
    return this.transition(id, "FULFILL", async tx => {
      const r = await tx.privacyDeletionRequest.findUniqueOrThrow({ where: { id } });
      // Retry after a lost successful response cannot run deletion twice.
      if (r.databaseErasedAt) return this.publicStatus(r);
      if (r.status === "HOLD") throw new PrivacyError(409, "REQUEST_ON_HOLD");
      if (!cancellable.includes(r.status) || r.version !== version) throw new PrivacyError(409, "STALE_REQUEST");
      const p = await this.preview(tx, id);
      if (p.hash !== previewHash) throw new PrivacyError(409, "STALE_PREVIEW");
      if (p.activeOrders.length) throw new PrivacyError(409, "ACTIVE_ORDERS_HOLD");
      if (p.unlinkedOrderIds.length) throw new PrivacyError(409, "UNLINKED_RECORDS_REQUIRE_REVIEW");
      if (p.conflictingLinkedOrderIds.length) throw new PrivacyError(409, "HISTORICAL_SCOPE_REVIEW_REQUIRED");
      this.validateFinancialExpiry(p.orders, decision);
      return this.eraseScoped(tx, p, decision, new Date(), actor);
    });
  }
  // Shared with offline recovery AFTER its independent-history/ownership checks.
  // This intentionally has no completed-request short circuit.
  async eraseScoped(tx: Tx, p: Awaited<ReturnType<PrivacyDeletionService["preview"]>>, decision: RetentionDecision, now: Date, actor: string) {
      if (p.activeOrders.length) throw new PrivacyError(409, "ACTIVE_ORDERS_HOLD");
      if (p.unlinkedOrderIds.length) throw new PrivacyError(409, "UNLINKED_RECORDS_REQUIRE_REVIEW");
      if (p.conflictingLinkedOrderIds.length) throw new PrivacyError(409, "HISTORICAL_SCOPE_REVIEW_REQUIRED");
      this.validateFinancialExpiry(p.orders, decision);
      const id = p.request.id, ids = p.orders.map(o => o.id);
      const suppressionReviewAt = addCalendarMonths(now, ADOPTED_ANTI_REACTIVATION_REVIEW_MONTHS);
      await tx.orderItem.updateMany({ where: { orderId: { in: ids } }, data: { itemCatalogId: null } });
      for (const order of p.orders) {
        if (!order.digitalReceipt) continue;
        await tx.digitalReceipt.update({ where: { orderId: order.id }, data: {
          createdByDriverId: null, notes: null,
          retainedChargeEvidence: receiptChargeEvidence(order.digitalReceipt.notes) ?? undefined
        } });
      }
      await tx.dispatchEvent.deleteMany({ where: { orderId: { in: ids } } });
      await tx.orderEditPause.deleteMany({ where: { orderId: { in: ids } } });
      await tx.orderPickupStop.deleteMany({ where: { orderId: { in: ids } } });
      await tx.order.updateMany({ where: { id: { in: ids } }, data: {
        privacyErasedAt: now, privacyRetainUntil: new Date(decision.financialRetainUntil), customerId: null, customerName: "Deleted customer", phone: "", email: "",
        addressLine1: "", unitNumber: null, buzzCode: null, city: "", province: "", postalCode: null,
        itemsText: "", additionalNotes: null, cancellationReason: null, fcmToken: null,
        submissionFingerprint: null, duplicateReviewRequired: false, possibleDuplicateOrderNumber: null,
        fcmTokenMutationId: null, fcmTokenRevision: { increment: 1 },
        trackingTokenHash: null, trackingTokenExpiresAt: null,
        deliveryLatitude: null, deliveryLongitude: null, geocodeStatus: null, geocodedAddress: null,
        geocodePlaceId: null, geocodeAddressFingerprint: null,
        utmSource: null, utmMedium: null, utmCampaign: null, utmContent: null, utmTerm: null, referralCode: null,
        assignedDriverId: null, assignedAt: null, createdByUserId: null, dispatchedByUserId: null,
        manualEntryStartedAt: null, dispatchedAt: null, dispatchSource: null, acceptedAt: null,
        outForDeliveryAt: null, deliveredAt: null, cancelledAt: null, cancelledFromStatus: null,
        undispatchedAlertClaimedAt: null, undispatchedAlertSentAt: null, orderSource: "UNKNOWN", priority: "NORMAL"
      } });
      await tx.deliveryHelpRequest.deleteMany({ where: { orderId: { in: ids } } });
      await tx.deliveryCheckInEvent.deleteMany({ where: { orderId: { in: ids } } });
      await tx.privacyDeletedIdentity.upsert({ where: { phoneHash: this.hash(`phone:${p.customer.normalizedPhone}`) },
        create: { phoneHash: this.hash(`phone:${p.customer.normalizedPhone}`), keyFingerprint: digest(this.key), reviewAt: suppressionReviewAt },
        update: { reviewAt: suppressionReviewAt } });
      // Cascade removes CustomerAddress and RetentionMessage, but all independent order snapshots were handled above.
      await tx.customer.delete({ where: { id: p.customer.id } });
      await tx.privacyChallenge.updateMany({ where: { subjectId: p.customer.id }, data: { subjectId: null, contactFingerprint: null, codeHash: "revoked", consumedAt: now } });
      return this.publicStatus(await tx.privacyDeletionRequest.update({ where: { id }, data: {
        subjectId: null, activeSubject: null, contactFingerprint: "revoked", databaseErasedAt: now,
        status: "FULFILLING", version: { increment: 1 }, decision,
        summary: `Restricted financial evidence retained: ${decision.financialFields.join(", ")}. Related tax year ended ${decision.taxYearEnd}. Basis: ${decision.justification}. Retain until ${decision.financialRetainUntil}, subject to review and any longer applicable hold. Minimized request/audit evidence will be reviewed 24 months after closure. Anti-reactivation identifier first review: ${suppressionReviewAt.toISOString()}. These are review dates, not automatic deletion dates. External-system checks pending.`,
        tasks: { create: externalSystems.map(system => ({ system })) },
        audit: { create: { actorId: actor, event: "DATABASE_ERASED_EXTERNAL_PENDING" } }
      } }));
  }
  async resolveExternal(id: string, actor: string, system: string, evidence: string, retainUntil?: string) {
    if (!externalSystems.includes(system as typeof externalSystems[number]) || evidence.trim().length < 12 || evidence.length > 600 ||
        (retainUntil && !future.safeParse(retainUntil).success)) throw new PrivacyError(400, "EVIDENCE_REQUIRED");
    return this.transition(id, "EXTERNAL", async tx => {
      const r = await tx.privacyDeletionRequest.findUniqueOrThrow({ where: { id } });
      if (r.status !== "FULFILLING") throw new PrivacyError(409, "INVALID_STATE");
      const existing = await tx.privacyExternalTask.findUniqueOrThrow({ where: { requestId_system: { requestId: id, system } } });
      const outcome = retainUntil ? "RETAINED_WITH_EXPIRY" : "RESOLVED";
      const recordedEvidence = retainUntil ? `${evidence} Retain until ${retainUntil}` : evidence;
      if (existing.status !== "PENDING") {
        if (existing.status === outcome && existing.evidence === recordedEvidence) return { success: true };
        throw new PrivacyError(409, "EVIDENCE_ALREADY_RECORDED");
      }
      await tx.privacyExternalTask.update({ where: { requestId_system: { requestId: id, system } }, data: {
        status: outcome, evidence: recordedEvidence, retainUntil: retainUntil ? new Date(retainUntil) : null, reviewedAt: new Date()
      } });
      await tx.privacyAudit.create({ data: { requestId: id, actorId: actor, event: `EXTERNAL_RESOLVED:${system}` } });
      return { success: true };
    });
  }
  async complete(id: string, actor: string) {
    return this.transition(id, "COMPLETE", async tx => {
      const r = await tx.privacyDeletionRequest.findUniqueOrThrow({ where: { id }, include: { tasks: true } });
      if (r.status === "COMPLETED") return this.publicStatus(r);
      if (r.status !== "FULFILLING" || r.tasks.length !== externalSystems.length || r.tasks.some(t => t.status === "PENDING"))
        throw new PrivacyError(409, "EXTERNAL_WORK_INCOMPLETE");
      const closedAt = new Date();
      const requestAuditReviewAt = addCalendarMonths(closedAt, ADOPTED_REQUEST_AUDIT_REVIEW_MONTHS);
      return this.publicStatus(await tx.privacyDeletionRequest.update({ where: { id }, data: {
        status: "COMPLETED", completedAt: closedAt, closedAt, requestAuditReviewAt, version: { increment: 1 },
        summary: `${r.summary?.replace("Minimized request/audit evidence will be reviewed 24 months after closure.", `Minimized request/audit evidence first review: ${requestAuditReviewAt.toISOString()}.`).replace("External-system checks pending.", "External-system checks recorded.")} ${r.tasks.filter(t => t.status === "RETAINED_WITH_EXPIRY").map(t => `${t.system}: retained until ${t.retainUntil?.toISOString() || "review required"}.`).join(" ")}`,
        audit: { create: { actorId: actor, event: "COMPLETED_CUSTOMER_STATUS_AVAILABLE" } }
      } }));
    });
  }
}
