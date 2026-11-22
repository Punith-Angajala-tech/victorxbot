import { useEffect, useState } from "react";
import { MonitorPlay, Volume2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  DEFAULT_ENTRY_PREFERENCES,
  GRAPHICS_PREFERENCES,
  INTRO_FREQUENCIES,
  loadEntryPreferences,
  normalizeEntryPreferences,
  saveEntryPreferences,
  type EntryPreferences,
  type GraphicsPreference,
  type IntroFrequency,
  type MotionPreference,
} from "@/lib/entry/preferences";

interface EntrySettingsPanelProps {
  onReplay: () => void;
}

const FREQUENCY_LABELS: Record<IntroFrequency, string> = {
  "every-launch": "Every launch",
  session: "Once per browser session",
  "first-visit": "First visit only",
  never: "Never",
};

const GRAPHICS_LABELS: Record<GraphicsPreference, string> = {
  auto: "Automatic",
  ultra: "Ultra",
  high: "High",
  balanced: "Balanced",
  performance: "Performance",
};

export function EntrySettingsPanel({ onReplay }: EntrySettingsPanelProps) {
  const [preferences, setPreferences] = useState<EntryPreferences>(DEFAULT_ENTRY_PREFERENCES);
  const [ready, setReady] = useState(false);
  const [saved, setSaved] = useState<boolean | null>(null);

  useEffect(() => {
    setPreferences(loadEntryPreferences());
    setReady(true);
  }, []);

  const updatePreferences = (change: Partial<EntryPreferences>) => {
    const next = normalizeEntryPreferences({ ...preferences, ...change });
    setPreferences(next);
    setSaved(saveEntryPreferences(next));
  };

  const updateFrequency = (value: string) => {
    if (INTRO_FREQUENCIES.includes(value as IntroFrequency)) {
      updatePreferences({ frequency: value as IntroFrequency });
    }
  };

  const updateGraphics = (value: string) => {
    if (GRAPHICS_PREFERENCES.includes(value as GraphicsPreference)) {
      updatePreferences({ graphics: value as GraphicsPreference });
    }
  };

  const updateMotion = (value: string) => {
    if (value === "system" || value === "reduced" || value === "full") {
      updatePreferences({ motion: value as MotionPreference });
    }
  };

  return (
    <section aria-labelledby="entry-settings-title" className="space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">Launch experience</p>
          <h2 id="entry-settings-title" className="mt-2 font-display text-2xl font-semibold">
            Cinematic entry
          </h2>
        </div>
        <Button onClick={onReplay} disabled={!ready}>
          <MonitorPlay />
          Replay introduction
        </Button>
      </div>

      <div className="grid gap-x-8 gap-y-6 sm:grid-cols-[minmax(0,1fr)_16rem] sm:items-center">
        <div>
          <Label htmlFor="entry-frequency">Show introduction</Label>
          <p className="mt-1 text-sm text-muted-foreground">
            Choose how often the cinematic opens before the dashboard.
          </p>
        </div>
        <Select value={preferences.frequency} onValueChange={updateFrequency} disabled={!ready}>
          <SelectTrigger id="entry-frequency" aria-label="Introduction frequency">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {INTRO_FREQUENCIES.map((frequency) => (
              <SelectItem key={frequency} value={frequency}>
                {FREQUENCY_LABELS[frequency]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Separator className="sm:col-span-2" />

        <div>
          <Label htmlFor="entry-graphics">Graphics quality</Label>
          <p className="mt-1 text-sm text-muted-foreground">
            Automatic quality responds to device capability and measured frame time.
          </p>
        </div>
        <Select value={preferences.graphics} onValueChange={updateGraphics} disabled={!ready}>
          <SelectTrigger id="entry-graphics" aria-label="Cinematic graphics quality">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {GRAPHICS_PREFERENCES.map((quality) => (
              <SelectItem key={quality} value={quality}>
                {GRAPHICS_LABELS[quality]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Separator className="sm:col-span-2" />

        <div>
          <Label htmlFor="entry-motion">Motion</Label>
          <p className="mt-1 text-sm text-muted-foreground">
            System follows your device accessibility setting.
          </p>
        </div>
        <Select value={preferences.motion} onValueChange={updateMotion} disabled={!ready}>
          <SelectTrigger id="entry-motion" aria-label="Motion preference">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="system">System</SelectItem>
            <SelectItem value="reduced">Reduced</SelectItem>
            <SelectItem value="full">Full motion</SelectItem>
          </SelectContent>
        </Select>

        <Separator className="sm:col-span-2" />

        <div>
          <Label htmlFor="entry-sound">Cinematic sound</Label>
          <p className="mt-1 text-sm text-muted-foreground">
            Sound starts only after you turn it on during the introduction.
          </p>
        </div>
        <div className="flex items-center justify-between gap-3 sm:justify-end">
          <span className="flex items-center gap-2 text-sm text-muted-foreground">
            <Volume2 className="size-4" aria-hidden="true" />
            {preferences.soundEnabled ? "Enabled" : "Muted"}
          </span>
          {ready ? (
            <Switch
              id="entry-sound"
              aria-label="Cinematic sound"
              checked={preferences.soundEnabled}
              onCheckedChange={(checked) => updatePreferences({ soundEnabled: checked })}
            />
          ) : (
            <span
              aria-hidden="true"
              className="inline-block h-5 w-9 rounded-full border border-input bg-muted"
            />
          )}
        </div>
      </div>

      <p role="status" aria-live="polite" className="min-h-5 text-xs text-muted-foreground">
        {saved === true
          ? "Settings saved in this browser."
          : saved === false
            ? "Browser storage is unavailable; settings may not persist."
            : "Preferences are stored in this browser."}
      </p>
    </section>
  );
}
