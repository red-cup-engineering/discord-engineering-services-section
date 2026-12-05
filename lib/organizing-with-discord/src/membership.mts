/**
 * membership - revenue-backed Discord access as a carrier and fulfillment flow.
 *
 * Existing Discord bots usually stop at role automation or payment webhooks. This
 * layer names the whole loop: a membership program declares plans, payment
 * providers, vault/member lanes, and the Discord role each plan fulfills; Stripe
 * Checkout creates the purchase/subscription; webhook events settle into
 * entitlements; entitlements project to role changes the Discord executor can
 * apply with `assign_role` / `remove_role`.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

import { action, carrierFrom, carrierToTerm, tm, type FromSchema, type Tm } from "@emsenn/relating";
import { requireJsonValue } from "@emsenn/relating/writing";
import { OrchestrationAccessSchema } from "./orchestration.mjs";
import type { DiscordTransport } from "./transport.mjs";

export const MembershipProviderKindSchema = { "title": "DiscordMembershipProviderKind", anyOf: [{ const: "stripe-checkout" }, { const: "stripe-stablecoin" }, { const: "discord-native" }, { const: "hive-transfer" }, { const: "mock" }] } as const;

export const MembershipIntervalSchema = { "title": "DiscordMembershipInterval", anyOf: [{ const: "month" }, { const: "year" }, { const: "one-time" }] } as const;

export const MembershipEntitlementStatusSchema = { "title": "DiscordMembershipEntitlementStatus", anyOf: [{ const: "active" }, { const: "trialing" }, { const: "past_due" }, { const: "cancelled" }, { const: "incomplete" }] } as const;

export const MembershipProviderPriceSchema = { "$id": "organizing/discord/membership/provider-price", "title": "DiscordMembershipProviderPrice", "additionalProperties": false, type: "object", required: ["provider"], properties: { "provider": MembershipProviderKindSchema, "externalPriceId": { type: "string", "minLength": 1 }, "checkoutUrl": { type: "string", "minLength": 1 }, "cryptoAsset": { type: "string", "minLength": 1 }, "network": { type: "string", "minLength": 1 }, "notes": { type: "string" } } } as const;

export const MembershipPlanSchema = { "$id": "organizing/discord/membership/plan", "title": "DiscordMembershipPlan", "additionalProperties": false, type: "object", required: ["id", "name", "roleId", "access", "interval", "priceUsd", "vaultMounts", "lanes", "benefits", "providerPrices"], properties: { "id": { type: "string", "minLength": 1 }, "name": { type: "string", "minLength": 1 }, "roleId": { type: "string", "minLength": 1 }, "access": OrchestrationAccessSchema, "interval": MembershipIntervalSchema, "priceUsd": { type: "string", "minLength": 1 }, "vaultMounts": { type: "array", items: { type: "string", "minLength": 1 } }, "lanes": { type: "array", items: { type: "string", "minLength": 1 } }, "benefits": { type: "array", items: { type: "string", "minLength": 1 } }, "providerPrices": { type: "array", items: MembershipProviderPriceSchema } } } as const;

export const MembershipProgramSchema = { "$id": "organizing/discord/membership/program", "title": "DiscordMembershipProgram", "additionalProperties": false, type: "object", required: ["id", "guildId", "currency", "successUrl", "cancelUrl", "plans", "providers", "fulfillment"], properties: { "id": { type: "string", "minLength": 1 }, "guildId": { type: "string", "minLength": 1 }, "currency": { type: "string", "minLength": 3 }, "successUrl": { type: "string", "minLength": 1 }, "cancelUrl": { type: "string", "minLength": 1 }, "plans": { type: "array", items: MembershipPlanSchema }, "providers": { type: "array", items: MembershipProviderKindSchema }, "fulfillment": { type: "array", items: { type: "string", "minLength": 1 } } } } as const;

export const MembershipEntitlementSchema = { "$id": "organizing/discord/membership/entitlement", "title": "DiscordMembershipEntitlement", "additionalProperties": false, type: "object", required: ["id", "provider", "guildId", "userId", "planId", "roleId", "status"], properties: { "id": { type: "string", "minLength": 1 }, "provider": MembershipProviderKindSchema, "guildId": { type: "string", "minLength": 1 }, "userId": { type: "string", "minLength": 1 }, "planId": { type: "string", "minLength": 1 }, "roleId": { type: "string", "minLength": 1 }, "status": MembershipEntitlementStatusSchema, "providerCustomerId": { type: "string", "minLength": 1 }, "providerSubscriptionId": { type: "string", "minLength": 1 }, "currentPeriodEnd": { type: "string", "minLength": 1 } } } as const;

export const MembershipRoleChangeSchema = { "$id": "organizing/discord/membership/role-change", "title": "DiscordMembershipRoleChange", "additionalProperties": false, type: "object", required: ["kind", "guildId", "userId", "roleId", "planId", "reason"], properties: { "kind": { anyOf: [{ const: "assign-role" }, { const: "remove-role" }] }, "guildId": { type: "string", "minLength": 1 }, "userId": { type: "string", "minLength": 1 }, "roleId": { type: "string", "minLength": 1 }, "planId": { type: "string", "minLength": 1 }, "reason": { type: "string", "minLength": 1 } } } as const;

export type MembershipProviderKind = FromSchema<typeof MembershipProviderKindSchema>;
export type MembershipInterval = FromSchema<typeof MembershipIntervalSchema>;
export type MembershipEntitlementStatus = FromSchema<typeof MembershipEntitlementStatusSchema>;
export type MembershipProviderPrice = FromSchema<typeof MembershipProviderPriceSchema>;
export type MembershipPlan = FromSchema<typeof MembershipPlanSchema>;
export type MembershipProgram = FromSchema<typeof MembershipProgramSchema>;
export type MembershipEntitlement = FromSchema<typeof MembershipEntitlementSchema>;
export type MembershipRoleChange = FromSchema<typeof MembershipRoleChangeSchema>;

export const membershipProgramCarrier = carrierFrom(MembershipProgramSchema);

export const membershipEntitlementCarrier = carrierFrom(MembershipEntitlementSchema);

export const membershipRoleChangeCarrier = carrierFrom(MembershipRoleChangeSchema);

export const canonicalizeMembershipProgramAction = action({
  verb: "organizing.discord.canonicalize-membership-program",
  summary: "Canonicalize an admitted Discord membership program through the relational IR.",
  description: "Domain and codomain: a DiscordMembershipProgram carrier. Body: the CHL identity term.",
  domain: membershipProgramCarrier,
  codomain: membershipProgramCarrier,
  runTerm: tm.lam(tm.var(0)),
});

export const canonicalizeMembershipEntitlementAction = action({
  verb: "organizing.discord.canonicalize-membership-entitlement",
  summary: "Canonicalize an admitted Discord membership entitlement through the relational IR.",
  description: "Domain and codomain: a DiscordMembershipEntitlement carrier. Body: the CHL identity term.",
  domain: membershipEntitlementCarrier,
  codomain: membershipEntitlementCarrier,
  runTerm: tm.lam(tm.var(0)),
});

export function membershipProgram(input: MembershipProgram): MembershipProgram {
  return membershipProgramCarrier.assert(input, "discord membership program") as MembershipProgram;
}

export function membershipEntitlement(input: MembershipEntitlement): MembershipEntitlement {
  return membershipEntitlementCarrier.assert(input, "discord membership entitlement") as MembershipEntitlement;
}

export function membershipRoleChange(input: MembershipRoleChange): MembershipRoleChange {
  return membershipRoleChangeCarrier.assert(input, "discord membership role change") as MembershipRoleChange;
}

export function membershipProgramTerm(input: MembershipProgram): Tm {
  return carrierToTerm(requireJsonValue(membershipProgram(input), "discord membership program"));
}

export type MembershipProgramDigest = Readonly<{
  id: string;
  guildId: string;
  plans: number;
  providers: readonly MembershipProviderKind[];
  stripeEnabled: boolean;
  cryptoEnabled: boolean;
  roles: readonly string[];
  vaultMounts: readonly string[];
}>;

export function summarizeMembershipProgram(input: MembershipProgram): MembershipProgramDigest {
  const program = membershipProgram(input);
  const providers = new Set(program.providers);
  return Object.freeze({
    id: program.id,
    guildId: program.guildId,
    plans: program.plans.length,
    providers: Object.freeze([...providers]),
    stripeEnabled: providers.has("stripe-checkout") || providers.has("stripe-stablecoin"),
    cryptoEnabled: providers.has("stripe-stablecoin") || providers.has("hive-transfer"),
    roles: Object.freeze([...new Set(program.plans.map((plan) => plan.roleId))]),
    vaultMounts: Object.freeze([...new Set(program.plans.flatMap((plan) => plan.vaultMounts))]),
  });
}

function active(status: MembershipEntitlementStatus): boolean {
  return status === "active" || status === "trialing";
}

export function membershipEntitlementKey(input: MembershipEntitlement): string {
  const entitlement = membershipEntitlement(input);
  const providerIdentity = entitlement.providerSubscriptionId
    ?? entitlement.providerCustomerId
    ?? entitlement.id;
  return [
    entitlement.provider,
    entitlement.guildId,
    entitlement.userId,
    entitlement.planId,
    providerIdentity,
  ].join(":");
}

export function latestMembershipEntitlements(
  entitlementsInput: readonly MembershipEntitlement[],
): readonly MembershipEntitlement[] {
  const byKey = new Map<string, MembershipEntitlement>();
  for (const raw of entitlementsInput) {
    const entitlement = membershipEntitlement(raw);
    byKey.set(membershipEntitlementKey(entitlement), entitlement);
  }
  return Object.freeze([...byKey.values()]);
}

export function upsertMembershipEntitlement(
  entitlementsInput: readonly MembershipEntitlement[],
  entitlementInput: MembershipEntitlement,
): readonly MembershipEntitlement[] {
  return latestMembershipEntitlements([...entitlementsInput, entitlementInput]);
}

export function roleChangesForEntitlements(
  programInput: MembershipProgram,
  entitlementsInput: readonly MembershipEntitlement[],
): readonly MembershipRoleChange[] {
  const program = membershipProgram(programInput);
  const planById = new Map(program.plans.map((plan) => [plan.id, plan]));
  const desired = new Map<string, Readonly<{
    guildId: string;
    userId: string;
    roleId: string;
    planId: string;
    active: boolean;
    statuses: Set<MembershipEntitlementStatus>;
  }>>();
  for (const raw of latestMembershipEntitlements(entitlementsInput)) {
    const entitlement = membershipEntitlement(raw);
    const plan = planById.get(entitlement.planId);
    const roleId = plan?.roleId ?? entitlement.roleId;
    const key = [entitlement.guildId, entitlement.userId, roleId].join(":");
    const existing = desired.get(key);
    desired.set(key, {
      guildId: entitlement.guildId,
      userId: entitlement.userId,
      roleId,
      planId: entitlement.planId,
      active: (existing?.active ?? false) || active(entitlement.status),
      statuses: new Set([...(existing?.statuses ?? []), entitlement.status]),
    });
  }
  return Object.freeze([...desired.values()].map((entry) => {
    const statuses = [...entry.statuses].join(", ");
    return membershipRoleChange({
      kind: entry.active ? "assign-role" : "remove-role",
      guildId: entry.guildId,
      userId: entry.userId,
      roleId: entry.roleId,
      planId: entry.planId,
      reason: entry.active
        ? `membership ${entry.planId} has active access (${statuses})`
        : `membership ${entry.planId} has no active access (${statuses}); access should be removed`,
    });
  }));
}

export type StripeCheckoutRequest = Readonly<{
  planId: string;
  discordUserId: string;
  guildId?: string;
  customerEmail?: string;
}>;

export type StripeCheckoutSession = Readonly<{
  id: string;
  url: string;
  planId: string;
  discordUserId: string;
}>;

export type MembershipCheckoutResult = Readonly<{
  provider: MembershipProviderKind;
  planId: string;
  userId: string;
  instructions: Readonly<Record<string, string>>;
}>;

export type MembershipFulfillmentResult = Readonly<{
  change: MembershipRoleChange;
  applied: boolean;
  detail: string;
}>;

export type MembershipReconciliationResult = Readonly<{
  entitlements: readonly MembershipEntitlement[];
  changes: readonly MembershipRoleChange[];
  fulfillment: readonly MembershipFulfillmentResult[];
}>;

export type MembershipService = Readonly<{
  listPlans(): readonly MembershipPlan[];
  createCheckout(input: Readonly<{ userId: string; planId: string; provider?: MembershipProviderKind }>): Promise<MembershipCheckoutResult>;
}>;

export type MembershipEnv = Readonly<Record<string, string | undefined>>;

function envName(value: string): string | null {
  return value.startsWith("env:") ? value.slice(4) : null;
}

function resolveEnvValue(value: string, env: MembershipEnv): string {
  const name = envName(value);
  return name === null ? value : (env[name] ?? value);
}

export function unresolvedMembershipEnvReferences(input: MembershipProgram): readonly string[] {
  const program = membershipProgram(input);
  const refs = new Set<string>();
  const check = (value: string): void => {
    const name = envName(value);
    if (name !== null) refs.add(name);
  };
  check(program.guildId);
  check(program.successUrl);
  check(program.cancelUrl);
  for (const plan of program.plans) {
    check(plan.roleId);
    for (const price of plan.providerPrices) {
      if (price.externalPriceId !== undefined) check(price.externalPriceId);
      if (price.checkoutUrl !== undefined) check(price.checkoutUrl);
    }
  }
  return Object.freeze([...refs]);
}

export function resolveMembershipProgramEnv(input: MembershipProgram, env: MembershipEnv): MembershipProgram {
  const program = membershipProgram(input);
  return membershipProgram({
    ...program,
    guildId: resolveEnvValue(program.guildId, env),
    successUrl: resolveEnvValue(program.successUrl, env),
    cancelUrl: resolveEnvValue(program.cancelUrl, env),
    plans: program.plans.map((plan) => ({
      ...plan,
      roleId: resolveEnvValue(plan.roleId, env),
      providerPrices: plan.providerPrices.map((price) => ({
        ...price,
        ...(price.externalPriceId === undefined ? {} : { externalPriceId: resolveEnvValue(price.externalPriceId, env) }),
        ...(price.checkoutUrl === undefined ? {} : { checkoutUrl: resolveEnvValue(price.checkoutUrl, env) }),
      })),
    })),
  });
}

function stripePriceFor(plan: MembershipPlan, provider: MembershipProviderKind): MembershipProviderPrice | undefined {
  return plan.providerPrices.find((price) => price.provider === provider && price.externalPriceId !== undefined);
}

export async function createStripeMembershipCheckoutSession(
  secretKey: string,
  programInput: MembershipProgram,
  request: StripeCheckoutRequest,
): Promise<StripeCheckoutSession> {
  const program = membershipProgram(programInput);
  const plan = program.plans.find((candidate) => candidate.id === request.planId);
  if (plan === undefined) throw new Error(`unknown membership plan ${request.planId}`);
  const provider = stripePriceFor(plan, "stripe-checkout") ?? stripePriceFor(plan, "stripe-stablecoin");
  if (provider?.externalPriceId === undefined) throw new Error(`membership plan ${plan.id} has no Stripe price id`);
  if (envName(provider.externalPriceId) !== null) throw new Error(`membership plan ${plan.id} has unresolved Stripe price id ${provider.externalPriceId}`);

  const metadata = {
    membershipProgramId: program.id,
    membershipPlanId: plan.id,
    discordGuildId: request.guildId ?? program.guildId,
    discordUserId: request.discordUserId,
    discordRoleId: plan.roleId,
  };
  const body = new URLSearchParams({
    mode: plan.interval === "one-time" ? "payment" : "subscription",
    success_url: program.successUrl,
    cancel_url: program.cancelUrl,
    "line_items[0][price]": provider.externalPriceId,
    "line_items[0][quantity]": "1",
    client_reference_id: request.discordUserId,
  });
  for (const [key, value] of Object.entries(metadata)) {
    body.set(`metadata[${key}]`, value);
    body.set(`subscription_data[metadata][${key}]`, value);
    body.set(`payment_intent_data[metadata][${key}]`, value);
  }
  if (request.customerEmail !== undefined) body.set("customer_email", request.customerEmail);

  const response = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      authorization: `Bearer ${secretKey}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: body.toString(),
  });
  const json = await response.json() as { id?: string; url?: string; error?: { message?: string } };
  if (!response.ok || json.id === undefined || json.url === undefined) {
    throw new Error(`stripe checkout: ${json.error?.message ?? response.status}`);
  }
  return Object.freeze({ id: json.id, url: json.url, planId: plan.id, discordUserId: request.discordUserId });
}

export function verifyStripeMembershipWebhook(payload: string, header: string, secret: string | undefined): boolean {
  if (secret === undefined || secret === "") return false;
  const parts = Object.fromEntries(header.split(",").map((kv) => kv.split("=") as [string, string]));
  const timestamp = parts["t"];
  const signature = parts["v1"];
  if (timestamp === undefined || signature === undefined) return false;
  const expected = createHmac("sha256", secret).update(`${timestamp}.${payload}`).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}

type StripeObject = {
  id?: string;
  customer?: string;
  subscription?: string;
  status?: string;
  mode?: string;
  payment_status?: string;
  current_period_end?: number;
  metadata?: Record<string, string | undefined>;
};

function statusFromStripe(type: string, object: StripeObject): MembershipEntitlementStatus {
  if (type === "customer.subscription.deleted") return "cancelled";
  if (object.status === "trialing") return "trialing";
  if (object.status === "active" || object.status === "paid") return "active";
  if (object.status === "past_due" || object.status === "unpaid") return "past_due";
  if (object.payment_status === "paid") return "active";
  return "incomplete";
}

export function stripeWebhookToMembershipEntitlement(programInput: MembershipProgram, payload: string): MembershipEntitlement | null {
  const program = membershipProgram(programInput);
  const event = JSON.parse(payload) as { id?: string; type?: string; data?: { object?: StripeObject } };
  const type = event.type ?? "";
  if (![
    "checkout.session.completed",
    "customer.subscription.created",
    "customer.subscription.updated",
    "customer.subscription.deleted",
    "invoice.paid",
    "invoice.payment_failed",
  ].includes(type)) return null;

  const object = event.data?.object;
  const metadata = object?.metadata ?? {};
  const planId = metadata["membershipPlanId"];
  const userId = metadata["discordUserId"];
  const guildId = metadata["discordGuildId"] ?? program.guildId;
  const plan = planId === undefined ? undefined : program.plans.find((candidate) => candidate.id === planId);
  if (object === undefined || plan === undefined || userId === undefined) return null;

  const status = type === "invoice.payment_failed" ? "past_due" : statusFromStripe(type, object);
  const providerSubscriptionId = typeof object.subscription === "string"
    ? object.subscription
    : type.startsWith("customer.subscription.") && typeof object.id === "string"
      ? object.id
      : undefined;
  return membershipEntitlement({
    id: event.id ?? object.id ?? `${type}:${userId}:${plan.id}`,
    provider: "stripe-checkout",
    guildId,
    userId,
    planId: plan.id,
    roleId: plan.roleId,
    status,
    ...(typeof object.customer === "string" ? { providerCustomerId: object.customer } : {}),
    ...(providerSubscriptionId === undefined ? {} : { providerSubscriptionId }),
    ...(typeof object.current_period_end === "number" ? { currentPeriodEnd: new Date(object.current_period_end * 1000).toISOString() } : {}),
  });
}

export async function readMembershipEntitlements(file: string): Promise<readonly MembershipEntitlement[]> {
  try {
    const raw = await readFile(file, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    const items = Array.isArray(parsed)
      ? parsed
      : typeof parsed === "object" && parsed !== null && Array.isArray((parsed as { entitlements?: unknown }).entitlements)
        ? (parsed as { entitlements: unknown[] }).entitlements
        : [];
    return latestMembershipEntitlements(items.map((item) => membershipEntitlement(item as MembershipEntitlement)));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return Object.freeze([]);
    throw error;
  }
}

export async function writeMembershipEntitlements(
  file: string,
  entitlementsInput: readonly MembershipEntitlement[],
): Promise<readonly MembershipEntitlement[]> {
  const entitlements = latestMembershipEntitlements(entitlementsInput);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify({ entitlements }, null, 2)}\n`, "utf8");
  return entitlements;
}

export async function recordMembershipEntitlement(
  file: string,
  entitlementInput: MembershipEntitlement,
): Promise<readonly MembershipEntitlement[]> {
  const existing = await readMembershipEntitlements(file);
  return await writeMembershipEntitlements(file, upsertMembershipEntitlement(existing, entitlementInput));
}

export async function reconcileMembershipEntitlements(
  transport: DiscordTransport | null,
  programInput: MembershipProgram,
  entitlementsInput: readonly MembershipEntitlement[],
): Promise<MembershipReconciliationResult> {
  const entitlements = latestMembershipEntitlements(entitlementsInput);
  const changes = roleChangesForEntitlements(programInput, entitlements);
  const fulfillment = await applyMembershipRoleChanges(transport, changes);
  return Object.freeze({ entitlements, changes, fulfillment });
}

export function renderMembershipSystem(input: MembershipProgram): string {
  const program = membershipProgram(input);
  const plans = program.plans
    .map((plan) => `- ${plan.name}: ${plan.priceUsd} ${program.currency}/${plan.interval}; role ${plan.roleId}; lanes ${plan.lanes.join(", ")}; vault ${plan.vaultMounts.join(", ")}`)
    .join("\n");
  return [
    `Membership program: ${program.id}`,
    `Guild: ${program.guildId}`,
    `Providers: ${program.providers.join(", ")}`,
    "Fulfillment law:",
    ...program.fulfillment.map((line) => `- ${line}`),
    "Plans:",
    plans,
  ].join("\n");
}

export async function applyMembershipRoleChange(
  transport: DiscordTransport | null,
  changeInput: MembershipRoleChange,
): Promise<MembershipFulfillmentResult> {
  const change = membershipRoleChange(changeInput);
  if (transport === null) {
    return Object.freeze({ change, applied: false, detail: "dry run: no Discord transport configured" });
  }
  if (envName(change.roleId) !== null) {
    return Object.freeze({ change, applied: false, detail: `unresolved Discord role id ${change.roleId}` });
  }
  if (change.kind === "assign-role") {
    await transport.assignRole(change.guildId, change.userId, change.roleId);
    return Object.freeze({ change, applied: true, detail: "role assigned" });
  }
  await transport.removeRole(change.guildId, change.userId, change.roleId);
  return Object.freeze({ change, applied: true, detail: "role removed" });
}

export async function applyMembershipRoleChanges(
  transport: DiscordTransport | null,
  changes: readonly MembershipRoleChange[],
): Promise<readonly MembershipFulfillmentResult[]> {
  const results: MembershipFulfillmentResult[] = [];
  for (const change of changes) results.push(await applyMembershipRoleChange(transport, change));
  return Object.freeze(results);
}

export function localMembershipService(
  programInput: MembershipProgram,
  options: Readonly<{ stripeSecretKey?: string; env?: MembershipEnv }> = {},
): MembershipService {
  const program = options.env === undefined
    ? membershipProgram(programInput)
    : resolveMembershipProgramEnv(programInput, options.env);
  return Object.freeze({
    listPlans: () => Object.freeze([...program.plans]),
    async createCheckout(input) {
      const plan = program.plans.find((candidate) => candidate.id === input.planId);
      if (plan === undefined) throw new Error(`unknown membership plan ${input.planId}`);
      const provider = input.provider ?? (program.providers.includes("stripe-checkout") ? "stripe-checkout" : program.providers[0]);
      if (provider === undefined || !program.providers.includes(provider)) throw new Error(`membership provider ${provider ?? "(none)"} not enabled`);

      if ((provider === "stripe-checkout" || provider === "stripe-stablecoin") && options.stripeSecretKey !== undefined) {
        const session = await createStripeMembershipCheckoutSession(options.stripeSecretKey, program, {
          planId: plan.id,
          discordUserId: input.userId,
        });
        return Object.freeze({
          provider,
          planId: plan.id,
          userId: input.userId,
          instructions: Object.freeze({ kind: "stripe-checkout", url: session.url, sessionId: session.id }),
        });
      }

      if (provider === "stripe-checkout" || provider === "stripe-stablecoin") {
        const price = stripePriceFor(plan, provider);
        return Object.freeze({
          provider,
          planId: plan.id,
          userId: input.userId,
          instructions: Object.freeze({
            kind: provider,
            priceId: price?.externalPriceId ?? "(configure Stripe price id)",
            note: "Set a Stripe secret key in the host service to mint live Checkout Sessions.",
          }),
        });
      }

      if (provider === "hive-transfer") {
        const price = plan.providerPrices.find((candidate) => candidate.provider === "hive-transfer");
        return Object.freeze({
          provider,
          planId: plan.id,
          userId: input.userId,
          instructions: Object.freeze({
            kind: "hive-transfer",
            asset: price?.cryptoAsset ?? "HIVE",
            memo: `${program.id}:${plan.id}:${input.userId}`,
            note: "Transfer verification is host-provided; this carrier preserves the fulfillment memo.",
          }),
        });
      }

      return Object.freeze({
        provider: "mock",
        planId: plan.id,
        userId: input.userId,
        instructions: Object.freeze({ kind: "mock", note: "Development checkout; grant only in dry runs." }),
      });
    },
  });
}
