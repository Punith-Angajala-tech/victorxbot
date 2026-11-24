import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database, Json, Tables } from "@/integrations/supabase/types";
import { calculateBalance, sumDailyPnl } from "@/lib/wallet/ledger";

const positiveNumber = z.number().finite().positive();
const nonNegativeNumber = z.number().finite().nonnegative();

const fundedConfigurationSchema = z.object({
  accountType: z.literal("funded"),
  targetBalance: positiveNumber,
  referenceBalance: z.null(),
  riskRatio: positiveNumber,
  dailyTradeLimit: z.number().int().nonnegative(),
  dailyProfitLimitUsd: nonNegativeNumber,
  dailyProfitLimitPct: nonNegativeNumber,
  dailyLossLimitUsd: nonNegativeNumber,
  dailyLossLimitPct: nonNegativeNumber,
});

const realConfigurationSchema = z.object({
  accountType: z.literal("real"),
  targetBalance: z.null(),
  referenceBalance: positiveNumber,
  riskRatio: positiveNumber,
  dailyTradeLimit: z.null(),
  dailyProfitLimitUsd: nonNegativeNumber,
  dailyProfitLimitPct: z.null(),
  dailyLossLimitUsd: nonNegativeNumber,
  dailyLossLimitPct: z.null(),
});

const accountConfigurationSchema = z.discriminatedUnion("accountType", [
  fundedConfigurationSchema,
  realConfigurationSchema,
]);

const actionSchema = z.object({
  signalId: z.string().uuid(),
  action: z.enum(["TAKEN", "SKIPPED"]),
});

const outcomeSchema = z.object({
  signalId: z.string().uuid(),
  outcome: z.enum(["WIN", "LOSS", "BREAKEVEN", "UNRESOLVED"]),
  simulatedPnl: z.number().finite(),
  tp1Hit: z.boolean().nullable(),
  tp2Hit: z.boolean().nullable(),
  slHit: z.boolean().nullable(),
  outcomeAt: z.string().datetime(),
  notes: z.string().max(1000),
  amendmentReason: z.string().min(3).max(500).optional(),
}).superRefine((value, context) => {
  if (value.outcome === "WIN" && (value.simulatedPnl <= 0 || value.tp1Hit === null || value.tp2Hit === null || (!value.tp1Hit && !value.tp2Hit))) {
    context.addIssue({ code: "custom", message: "A win needs positive simulated P/L, explicit TP1/TP2 answers, and at least one confirmed target hit." });
  }
  if (value.outcome === "LOSS" && (value.simulatedPnl >= 0 || value.slHit === null)) {
    context.addIssue({ code: "custom", message: "A loss needs negative simulated P/L and an explicit stop-loss answer." });
  }
  if ((value.outcome === "BREAKEVEN" || value.outcome === "UNRESOLVED") && value.simulatedPnl !== 0) {
    context.addIssue({ code: "custom", message: "Breakeven and unresolved outcomes must have zero simulated P/L." });
  }
});

const accountIdLoginSchema = z.object({
  accountId: z.string().trim().regex(/^VX-[0-9A-F]{14}$/i),
  password: z.string().min(1).max(256),
});

const workspaceSchema = z.object({
  scope: z.enum(["active", "history"]),
  offset: z.number().int().min(0).max(100_000).default(0),
  limit: z.number().int().min(1).max(100).default(50),
});

/** Short FNV-1a fingerprint for idempotency keys (not a security hash). */
function hashText(value: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}

function toJson(value: unknown): Json {
  return JSON.parse(JSON.stringify(value)) as Json;
}

function createPasswordAuthClient(url: string, key: string) {
  return createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) => {
        const headers = new Headers(typeof Request !== "undefined" && input instanceof Request ? input.headers : undefined);
        if (init?.headers) new Headers(init.headers).forEach((value, name) => headers.set(name, value));
        if (key.startsWith("sb_") && headers.get("Authorization") === `Bearer ${key}`) headers.delete("Authorization");
        headers.set("apikey", key);
        return fetch(input, { ...init, headers });
      },
    },
  });
}

function istDayRange(nowMs: number): { startAt: number; endAt: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(nowMs));
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "00";
  const dayStart = Date.parse(`${part("year")}-${part("month")}-${part("day")}T00:00:00+05:30`);
  return { startAt: dayStart, endAt: dayStart + 24 * 60 * 60 * 1000 };
}

export const getAccountBootstrap = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const [profile, configuration] = await Promise.all([
      context.supabase.from("profiles").select("account_id, created_at").eq("user_id", context.userId).maybeSingle(),
      context.supabase.from("account_configurations").select("user_id").eq("user_id", context.userId).maybeSingle(),
    ]);
    if (profile.error || configuration.error) throw new Error("Account details are temporarily unavailable.");
    return {
      accountId: profile.data?.account_id ?? null,
      createdAt: profile.data?.created_at ?? null,
      accountSetupComplete: configuration.data !== null,
    };
  });

export const getAccountOverview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const userId = context.userId;
    const [profile, configuration, wallet, ledger] = await Promise.all([
      context.supabase.from("profiles").select("account_id, created_at").eq("user_id", userId).maybeSingle(),
      context.supabase.from("account_configurations").select("*").eq("user_id", userId).maybeSingle(),
      context.supabase.from("account_wallets").select("*").eq("user_id", userId).maybeSingle(),
      context.supabase.from("wallet_ledger").select("*").eq("user_id", userId).order("created_at", { ascending: false }).limit(200),
    ]);
    if (profile.error || configuration.error || wallet.error || ledger.error) throw new Error("Account and simulated wallet details could not be loaded.");
    const entries = ledger.data ?? [];
    const today = istDayRange(Date.now());
    return {
      profile: profile.data,
      configuration: configuration.data,
      wallet: wallet.data,
      ledger: entries,
      todayPnl: sumDailyPnl(entries, today.startAt, today.endAt),
    };
  });

export const saveAccountConfiguration = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((value: unknown) => accountConfigurationSchema.parse(value))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("save_account_configuration_json", { p_config: toJson(data) });
    if (error) throw new Error("Account settings could not be saved. Verify the required fields and keep the original profile balance unchanged.");
    const email = typeof context.claims.email === "string" ? context.claims.email : null;
    let emailStatus = "SKIPPED";
    if (email) {
      const { sendAutomatedEmail, istTimestamp } = await import("@/lib/email/automation.server");
      const usd = (value: number | null) => (value === null ? "—" : `$${value.toFixed(2)}`);
      const rows: Array<[string, string]> = [
        ["Account type", data.accountType === "funded" ? "Funded (simulated)" : "Real (simulated reference)"],
        [data.accountType === "funded" ? "Target balance" : "Reference balance", usd(data.targetBalance ?? data.referenceBalance)],
        ["Risk ratio", String(data.riskRatio)],
        ["Daily profit limit", usd(data.dailyProfitLimitUsd)],
        ["Daily loss limit", usd(data.dailyLossLimitUsd)],
      ];
      const result = await sendAutomatedEmail({
        eventType: "wallet.configuration_changed",
        template: "wallet_update",
        to: email,
        userId: context.userId,
        idempotencyKey: `wallet-config:${context.userId}:${JSON.stringify(data).length}:${Math.floor(Date.now() / 60_000)}:${hashText(JSON.stringify(data))}`,
        preference: "wallet_updates",
        params: { occurredAtIst: istTimestamp(), detailRows: rows },
      });
      emailStatus = result.status;
    }
    return { saved: true, emailStatus };
  });

export const loginWithAccountId = createServerFn({ method: "POST" })
  .inputValidator((value: unknown) => accountIdLoginSchema.parse(value))
  .handler(async ({ data }) => {
    const accountId = data.accountId.toUpperCase();
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: profile, error: profileError } = await supabaseAdmin
      .from("profiles")
      .select("user_id")
      .eq("account_id", accountId)
      .maybeSingle();
    const { data: authUser } = profile && !profileError
      ? await supabaseAdmin.auth.admin.getUserById(profile.user_id)
      : { data: { user: null } };
    const email = authUser.user?.email;
    const url = process.env["SUPABASE_URL"];
    const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
    if (!url || !key) throw new Error("Account sign-in is not configured. Please try again later.");
    const authClient = createPasswordAuthClient(url, key);
    const signInEmail = email ?? "invalid-account@victor-x.invalid";
    const { data: sessionData, error: signInError } = await authClient.auth.signInWithPassword({ email: signInEmail, password: data.password });
    if (profileError || !email || signInError || !sessionData.session) {
      throw new Error("The Account ID or password is incorrect.");
    }
    return {
      accessToken: sessionData.session.access_token,
      refreshToken: sessionData.session.refresh_token,
      expiresIn: sessionData.session.expires_in,
      expiresAt: sessionData.session.expires_at ?? null,
    };
  });

export const recordUserSignalAction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((value: unknown) => actionSchema.parse(value))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("record_user_signal_action", {
      p_signal_id: data.signalId,
      p_action: data.action,
    });
    if (error) throw new Error("This signal is no longer available for that action.");
    return { saved: true };
  });

export const recordSignalOutcome = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((value: unknown) => outcomeSchema.parse(value))
  .handler(async ({ data, context }) => {
    const { amendmentReason, ...outcome } = data;
    const { error } = await context.supabase.rpc("record_signal_outcome_json", {
      p_input: toJson({
        ...outcome,
        notes: outcome.notes.trim() || null,
        ...(amendmentReason ? { amendmentReason } : {}),
      }),
    });
    if (error) throw new Error("Outcome could not be saved. Confirm the signal is TAKEN; use an amendment reason to correct an existing result.");
    const email = typeof context.claims.email === "string" ? context.claims.email : null;
    let emailStatus = "SKIPPED";
    if (email) {
      const { sendAutomatedEmail, istTimestamp } = await import("@/lib/email/automation.server");
      const key = `${context.userId}:${data.signalId}:${hashText(JSON.stringify(outcome))}`;
      const pnl = `${outcome.simulatedPnl >= 0 ? "+" : "−"}$${Math.abs(outcome.simulatedPnl).toFixed(2)}`;
      const result = await sendAutomatedEmail({
        eventType: "signal.outcome_recorded",
        template: "signal_outcome",
        to: email,
        userId: context.userId,
        idempotencyKey: `outcome:${key}`,
        preference: "outcome_confirmations",
        params: {
          headline: amendmentReason ? "Outcome amended" : `Outcome recorded: ${outcome.outcome}`,
          occurredAtIst: istTimestamp(),
          detailRows: [["Signal", data.signalId.slice(0, 8)], ["Outcome", outcome.outcome], ["Simulated P/L", pnl], ...(amendmentReason ? [["Amendment reason", amendmentReason] as [string, string]] : [])],
        },
      });
      emailStatus = result.status;
      if (outcome.simulatedPnl !== 0) {
        await sendAutomatedEmail({
          eventType: "wallet.balance_updated",
          template: "wallet_activity",
          to: email,
          userId: context.userId,
          idempotencyKey: `wallet-activity:${key}`,
          preference: "wallet_activity",
          params: { occurredAtIst: istTimestamp(), detailRows: [["Simulated change", pnl], ["Source", "Manually recorded outcome"]] },
        });
      }
    }
    return { saved: true, emailStatus };
  });

export interface SignalWorkspaceData {
  signals: Tables<"signal_records">[];
  actions: Tables<"user_signal_actions">[];
  outcomes: Tables<"signal_outcomes">[];
  outcomeEvents: Tables<"signal_outcome_events">[];
  total: number;
}

export const listSignalWorkspace = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((value: unknown) => workspaceSchema.parse(value))
  .handler(async ({ data, context }): Promise<SignalWorkspaceData> => {
    const userId = context.userId;
    let signals: Tables<"signal_records">[] = [];
    let total = 0;

    if (data.scope === "history") {
      const result = await context.supabase
        .from("signal_records")
        .select("*", { count: "exact" })
        .eq("user_id", userId)
        .order("analysis_at", { ascending: false })
        .range(data.offset, data.offset + data.limit - 1);
      if (result.error) throw new Error("Signal history could not be loaded.");
      signals = result.data ?? [];
      total = result.count ?? 0;
    } else {
      const [activeResult, takenResult] = await Promise.all([
        context.supabase.from("signal_records").select("*").eq("user_id", userId).in("current_status", ["ACTIVE", "UPDATED"]).order("analysis_at", { ascending: false }).limit(1000),
        context.supabase.from("user_signal_actions").select("signal_id").eq("user_id", userId).eq("action", "TAKEN").order("selected_at", { ascending: false }).limit(1000),
      ]);
      if (activeResult.error || takenResult.error) throw new Error("Active signals could not be loaded.");
      const activeRows = activeResult.data ?? [];
      const activeIds = new Set(activeRows.map((row) => row.id));
      const takenIds = (takenResult.data ?? []).map((row) => row.signal_id);
      const takenOutcomes = takenIds.length > 0
        ? await context.supabase.from("signal_outcomes").select("signal_id, outcome").eq("user_id", userId).in("signal_id", takenIds)
        : { data: [] as Pick<Tables<"signal_outcomes">, "signal_id" | "outcome">[], error: null };
      if (takenOutcomes.error) throw new Error("Taken signal outcomes could not be loaded.");
      const outcomeById = new Map((takenOutcomes.data ?? []).map((row) => [row.signal_id, row.outcome]));
      const awaitingIds = takenIds.filter((id) => !activeIds.has(id) && (!outcomeById.has(id) || outcomeById.get(id) === "UNRESOLVED"));
      const awaitingRows = awaitingIds.length > 0
        ? await context.supabase.from("signal_records").select("*").eq("user_id", userId).in("id", awaitingIds)
        : { data: [] as Tables<"signal_records">[], error: null };
      if (awaitingRows.error) throw new Error("Taken signal details could not be loaded.");
      signals = [...activeRows, ...(awaitingRows.data ?? [])].sort((a, b) => Date.parse(b.analysis_at) - Date.parse(a.analysis_at));
      total = signals.length;
    }

    const signalIds = signals.map((row) => row.id);
    if (signalIds.length === 0) return { signals, actions: [], outcomes: [], outcomeEvents: [], total };
    const [actions, outcomes, outcomeEvents] = await Promise.all([
      context.supabase.from("user_signal_actions").select("*").eq("user_id", userId).in("signal_id", signalIds),
      context.supabase.from("signal_outcomes").select("*").eq("user_id", userId).in("signal_id", signalIds),
      context.supabase.from("signal_outcome_events").select("*").eq("user_id", userId).in("signal_id", signalIds).order("occurred_at", { ascending: false }),
    ]);
    if (actions.error || outcomes.error || outcomeEvents.error) throw new Error("Signal action and outcome details could not be loaded.");
    return {
      signals,
      actions: actions.data ?? [],
      outcomes: outcomes.data ?? [],
      outcomeEvents: outcomeEvents.data ?? [],
      total,
    };
  });
