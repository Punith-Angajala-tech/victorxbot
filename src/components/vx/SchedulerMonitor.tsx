import { useEffect, useMemo, useState } from "react";
import { CalendarClock, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Panel } from "@/components/vx/Panel";
import { Tag } from "@/components/vx/Badges";
import { fmtDuration } from "@/lib/format";
import { formatIST } from "@/lib/session";
import { getSessionWindow } from "@/lib/orchestration/scheduler";
import type { ScheduleDecision, SchedulerSettings } from "@/lib/orchestration/types";

function toTime(minute: number): string {
  return `${Math.floor(minute / 60).toString().padStart(2, "0")}:${(minute % 60).toString().padStart(2, "0")}`;
}

function toMinute(value: string): number {
  const [hourText, minuteText] = value.split(":");
  const hour = Number(hourText);
  const minute = Number(minuteText);
  return Number.isInteger(hour) && Number.isInteger(minute) && hour >= 0 && hour < 24 && minute >= 0 && minute < 60 ? hour * 60 + minute : 0;
}

export function SchedulerMonitor({
  settings,
  decision,
  now,
  lastAnalysisAt,
  realtimeState,
  signedIn,
  onSave,
}: {
  settings: SchedulerSettings | null;
  decision: ScheduleDecision;
  now: number | null;
  lastAnalysisAt: string | null;
  realtimeState: "connecting" | "connected" | "degraded" | "offline";
  signedIn: boolean;
  onSave: (settings: SchedulerSettings) => Promise<void>;
}) {
  const [draft, setDraft] = useState<SchedulerSettings | null>(settings);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  useEffect(() => setDraft(settings), [settings]);
  const session = useMemo(() => {
    if (now === null || !draft) return null;
    try {
      return getSessionWindow(now, draft);
    } catch {
      return null;
    }
  }, [now, draft]);

  const update = <K extends keyof SchedulerSettings>(key: K, value: SchedulerSettings[K]) => {
    setDraft((current) => current ? { ...current, [key]: value } : current);
  };
  const save = async () => {
    if (!draft) return;
    setSaving(true);
    setSaveError(null);
    try {
      await onSave(draft);
    } catch {
      setSaveError("Settings could not be saved.");
    } finally {
      setSaving(false);
    }
  };
  const tone = decision.status === "scanning" ? "info" : decision.status === "paused" ? "warn" : "muted";

  return (
    <Panel title="Scheduler monitor" icon={CalendarClock} action={<Tag tone={tone} dot={decision.status === "scanning"}>{decision.status}</Tag>}>
      <div className="space-y-4">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-xs">
          <div><dt className="text-muted-foreground">Session</dt><dd className="mt-1 font-medium">{session?.active ? "Active" : "Outside window"}{draft ? ` · ${toTime(draft.sessionStartMinute)}–${toTime(draft.sessionEndMinute)} ${draft.timeZone}` : ""}</dd></div>
          <div><dt className="text-muted-foreground">Last analysis</dt><dd className="num mt-1 font-medium">{lastAnalysisAt ? `${formatIST(Date.parse(lastAnalysisAt), { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false })} IST` : "Not run"}</dd></div>
          <div><dt className="text-muted-foreground">Next scan</dt><dd className="num mt-1 font-medium">{decision.nextAt === null ? "Paused" : now !== null && decision.nextAt <= now ? "Ready" : formatIST(decision.nextAt, { hour: "2-digit", minute: "2-digit", hour12: false }) + " IST"}</dd></div>
          <div><dt className="text-muted-foreground">Cooldown</dt><dd className="num mt-1 font-medium">{decision.cooldownRemainingMs > 0 ? fmtDuration(decision.cooldownRemainingMs) : "Clear"}</dd></div>
          <div><dt className="text-muted-foreground">Scheduler</dt><dd className="mt-1 font-medium capitalize">{decision.status}</dd></div>
          <div><dt className="text-muted-foreground">Live updates</dt><dd className="mt-1 font-medium capitalize">{realtimeState}</dd></div>
        </dl>
        <p className="border-l border-border pl-3 text-xs leading-relaxed text-muted-foreground">{decision.reason}{decision.missedIntervals > 0 ? ` ${decision.missedIntervals} interval(s) were missed while the page was inactive.` : ""}</p>
        {!signedIn || !draft ? (
          <p className="text-xs text-muted-foreground">Sign in to save scheduler settings. Automatic scans run only while this page is open.</p>
        ) : (
          <details className="border-t border-border pt-3">
            <summary className="cursor-pointer text-xs font-medium">Schedule settings</summary>
            <div className="mt-4 space-y-4">
              <div className="flex items-center justify-between gap-4">
                <Label htmlFor="scheduler-enabled">Automatic analysis</Label>
                <Switch id="scheduler-enabled" checked={draft.enabled} onCheckedChange={(checked) => update("enabled", checked)} />
              </div>
              <div className="flex items-center justify-between gap-4">
                <Label htmlFor="notifications-enabled">In-app alerts</Label>
                <Switch id="notifications-enabled" checked={draft.notificationsEnabled} onCheckedChange={(checked) => update("notificationsEnabled", checked)} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label className="grid gap-1.5 text-xs text-muted-foreground">Interval
                  <Select value={draft.intervalSeconds.toString()} onValueChange={(value) => update("intervalSeconds", Number(value))}>
                    <SelectTrigger aria-label="Analysis interval"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="60">1 minute</SelectItem>
                      <SelectItem value="300">5 minutes</SelectItem>
                      <SelectItem value="900">15 minutes</SelectItem>
                      <SelectItem value="1800">30 minutes</SelectItem>
                    </SelectContent>
                  </Select>
                </label>
                <label className="grid gap-1.5 text-xs text-muted-foreground">Cooldown
                  <Select value={draft.cooldownSeconds.toString()} onValueChange={(value) => update("cooldownSeconds", Number(value))}>
                    <SelectTrigger aria-label="Analysis cooldown"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="60">1 minute</SelectItem>
                      <SelectItem value="300">5 minutes</SelectItem>
                      <SelectItem value="900">15 minutes</SelectItem>
                      <SelectItem value="1800">30 minutes</SelectItem>
                    </SelectContent>
                  </Select>
                </label>
                <label className="grid gap-1.5 text-xs text-muted-foreground">Timezone
                  <Select value={draft.timeZone} onValueChange={(value) => update("timeZone", value)}>
                    <SelectTrigger aria-label="Analysis timezone"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Asia/Kolkata">India · IST</SelectItem>
                      <SelectItem value="UTC">UTC</SelectItem>
                      <SelectItem value="Europe/London">London</SelectItem>
                      <SelectItem value="America/New_York">New York</SelectItem>
                    </SelectContent>
                  </Select>
                </label>
                <label className="grid gap-1.5 text-xs text-muted-foreground">Session starts
                  <Input type="time" aria-label="Session starts" value={toTime(draft.sessionStartMinute)} onChange={(event) => update("sessionStartMinute", toMinute(event.target.value))} />
                </label>
                <label className="grid gap-1.5 text-xs text-muted-foreground">Session ends
                  <Input type="time" aria-label="Session ends" value={toTime(draft.sessionEndMinute)} onChange={(event) => update("sessionEndMinute", toMinute(event.target.value))} />
                </label>
                <label className="col-span-2 grid gap-1.5 text-xs text-muted-foreground">Outside session
                  <Select value={draft.outsideSessionPolicy} onValueChange={(value) => update("outsideSessionPolicy", value as SchedulerSettings["outsideSessionPolicy"])}>
                    <SelectTrigger aria-label="Outside session policy"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="monitor_only">Monitor only</SelectItem>
                      <SelectItem value="pause">Pause scheduler</SelectItem>
                    </SelectContent>
                  </Select>
                </label>
              </div>
              {saveError && <p role="alert" className="text-xs text-destructive">{saveError}</p>}
              <Button type="button" size="sm" variant="outline" onClick={() => void save()} disabled={saving || draft.sessionStartMinute === draft.sessionEndMinute}>
                <Save />{saving ? "Saving…" : "Save settings"}
              </Button>
            </div>
          </details>
        )}
      </div>
    </Panel>
  );
}