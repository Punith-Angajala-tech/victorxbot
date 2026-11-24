import { useEffect, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CircleDollarSign, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { saveAccountConfiguration } from "@/lib/account/account.functions";
import type { Tables } from "@/integrations/supabase/types";
import { publishEmailStatus, trackActivity } from "@/lib/events/activity";

const SAVE_EVENT = { key: "wallet.config", category: "wallet" as const, source: "AccountService", title: "Saving account settings", doneTitle: "Simulated wallet updated", failTitle: "Settings not saved", type: "wallet.config" };

type Configuration = Tables<"account_configurations">;
type AccountType = "funded" | "real";
type FieldName = "targetBalance" | "referenceBalance" | "riskRatio" | "dailyTradeLimit" | "dailyProfitLimitUsd" | "dailyProfitLimitPct" | "dailyLossLimitUsd" | "dailyLossLimitPct";
type FormFields = Record<FieldName, string>;

const EMPTY_FIELDS: FormFields = {
  targetBalance: "",
  referenceBalance: "",
  riskRatio: "1",
  dailyTradeLimit: "",
  dailyProfitLimitUsd: "",
  dailyProfitLimitPct: "",
  dailyLossLimitUsd: "",
  dailyLossLimitPct: "",
};

function valueOf(value: number | null): string {
  return value === null ? "" : String(value);
}

function fieldsFrom(config: Configuration | null): FormFields {
  if (!config) return EMPTY_FIELDS;
  return {
    targetBalance: valueOf(config.target_balance),
    referenceBalance: valueOf(config.reference_balance),
    riskRatio: String(config.risk_ratio),
    dailyTradeLimit: valueOf(config.daily_trade_limit),
    dailyProfitLimitUsd: valueOf(config.daily_profit_limit_usd),
    dailyProfitLimitPct: valueOf(config.daily_profit_limit_pct),
    dailyLossLimitUsd: valueOf(config.daily_loss_limit_usd),
    dailyLossLimitPct: valueOf(config.daily_loss_limit_pct),
  };
}

function numeric(fields: FormFields, key: FieldName): number | null {
  const raw = fields[key].trim();
  if (!raw) return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

export function AccountConfigurationForm({
  userId,
  configuration,
  onSaved,
}: {
  userId: string;
  configuration: Configuration | null;
  onSaved: () => void;
}) {
  const saveFn = useServerFn(saveAccountConfiguration);
  const queryClient = useQueryClient();
  const [accountType, setAccountType] = useState<AccountType>(configuration?.account_type === "real" ? "real" : "funded");
  const [fields, setFields] = useState<FormFields>(() => fieldsFrom(configuration));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!configuration) return;
    setAccountType(configuration.account_type === "real" ? "real" : "funded");
    setFields(fieldsFrom(configuration));
  }, [configuration]);

  const locked = configuration !== null;
  const update = (key: FieldName, value: string) => setFields((current) => ({ ...current, [key]: value }));

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const riskRatio = numeric(fields, "riskRatio");
      if (riskRatio === null || riskRatio <= 0) throw new Error("Enter a risk ratio greater than zero.");

      if (accountType === "funded") {
        const targetBalance = numeric(fields, "targetBalance");
        const dailyTradeLimit = numeric(fields, "dailyTradeLimit");
        const dailyProfitLimitUsd = numeric(fields, "dailyProfitLimitUsd");
        const dailyProfitLimitPct = numeric(fields, "dailyProfitLimitPct");
        const dailyLossLimitUsd = numeric(fields, "dailyLossLimitUsd");
        const dailyLossLimitPct = numeric(fields, "dailyLossLimitPct");
        if (targetBalance === null || targetBalance <= 0 || dailyTradeLimit === null || !Number.isInteger(dailyTradeLimit) || dailyProfitLimitUsd === null || dailyProfitLimitPct === null || dailyLossLimitUsd === null || dailyLossLimitPct === null) {
          throw new Error("Complete every funded profile field with a valid value.");
        }
        const saved = await trackActivity(SAVE_EVENT, () => saveFn({ data: { accountType, targetBalance, referenceBalance: null, riskRatio, dailyTradeLimit, dailyProfitLimitUsd, dailyProfitLimitPct, dailyLossLimitUsd, dailyLossLimitPct } }));
        publishEmailStatus("wallet-config", saved.emailStatus, "Wallet update notification");
      } else {
        const referenceBalance = numeric(fields, "referenceBalance");
        const dailyProfitLimitUsd = numeric(fields, "dailyProfitLimitUsd");
        const dailyLossLimitUsd = numeric(fields, "dailyLossLimitUsd");
        if (referenceBalance === null || referenceBalance <= 0 || dailyProfitLimitUsd === null || dailyLossLimitUsd === null) {
          throw new Error("Complete every real profile field with a valid value.");
        }
        const saved = await trackActivity(SAVE_EVENT, () => saveFn({ data: { accountType, targetBalance: null, referenceBalance, riskRatio, dailyTradeLimit: null, dailyProfitLimitUsd, dailyProfitLimitPct: null, dailyLossLimitUsd, dailyLossLimitPct: null } }));
        publishEmailStatus("wallet-config", saved.emailStatus, "Wallet update notification");
      }
      await queryClient.invalidateQueries({ queryKey: ["account-overview", userId] });
      onSaved();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Account settings could not be saved.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={(event) => void submit(event)} className="space-y-6">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Account profile type">
        <Button type="button" variant={accountType === "funded" ? "default" : "outline"} disabled={locked} onClick={() => setAccountType("funded")}>Funded profile</Button>
        <Button type="button" variant={accountType === "real" ? "default" : "outline"} disabled={locked} onClick={() => setAccountType("real")}>Real profile</Button>
        {locked && <span className="text-xs text-muted-foreground">Profile type and starting balance stay fixed after setup.</span>}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {accountType === "funded" ? (
          <NumberField label="Target balance (USD)" value={fields.targetBalance} onChange={(value) => update("targetBalance", value)} disabled={locked} min="0.01" step="0.01" />
        ) : (
          <NumberField label="Reference balance (USD)" value={fields.referenceBalance} onChange={(value) => update("referenceBalance", value)} disabled={locked} min="0.01" step="0.01" />
        )}
        <NumberField label="Risk ratio" value={fields.riskRatio} onChange={(value) => update("riskRatio", value)} min="0.000001" step="any" />
        {accountType === "funded" && <NumberField label="Daily trade limit" value={fields.dailyTradeLimit} onChange={(value) => update("dailyTradeLimit", value)} min="0" step="1" />}
        <NumberField label="Daily profit limit (USD)" value={fields.dailyProfitLimitUsd} onChange={(value) => update("dailyProfitLimitUsd", value)} min="0" step="0.01" />
        {accountType === "funded" && <NumberField label="Daily profit limit (%)" value={fields.dailyProfitLimitPct} onChange={(value) => update("dailyProfitLimitPct", value)} min="0" step="0.01" />}
        <NumberField label="Daily loss limit (USD)" value={fields.dailyLossLimitUsd} onChange={(value) => update("dailyLossLimitUsd", value)} min="0" step="0.01" />
        {accountType === "funded" && <NumberField label="Daily loss limit (%)" value={fields.dailyLossLimitPct} onChange={(value) => update("dailyLossLimitPct", value)} min="0" step="0.01" />}
      </div>

      <div className="flex items-start gap-2 border-y border-border py-3 text-xs text-warning">
        <ShieldAlert className="mt-0.5 size-4 shrink-0" />
        <p>These are simulated account settings and informational limits only. They do not control a broker or enforce real trading risk.</p>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button type="submit" disabled={busy}>
        <CircleDollarSign />
        {busy ? "Saving…" : locked ? "Save account limits" : "Create simulated account"}
      </Button>
    </form>
  );
}

function NumberField({
  label,
  value,
  onChange,
  disabled = false,
  min,
  step,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  min: string;
  step: string;
}) {
  const id = `account-${label.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-")}`;
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} type="number" inputMode="decimal" min={min} step={step} required value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)} className="num" />
    </div>
  );
}