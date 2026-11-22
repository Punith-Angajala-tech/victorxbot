import {
  Component,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  ArrowRight,
  CircleAlert,
  CircleCheck,
  CircleHelp,
  LoaderCircle,
  SkipForward,
  Volume2,
  VolumeX,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { NatashaAvatar } from "@/components/vx/NatashaAvatar";
import { useEconomicIntel } from "@/hooks/use-economic-intel";
import { useMarketFeed } from "@/hooks/use-market-feed";
import { useNow } from "@/hooks/use-now";
import { useAuth } from "@/hooks/use-auth";
import { useTimeframeData } from "@/hooks/use-timeframe-data";
import { analyzeMarket } from "@/lib/engine/SignalGenerationOrchestrator";
import { buildEngineInput } from "@/lib/engine/input";
import {
  chooseGraphicsTier,
  type DeviceCapabilities,
  type GraphicsTier,
} from "@/lib/entry/graphics-quality";
import {
  completeEntry,
  DEFAULT_ENTRY_PREFERENCES,
  loadEntryPreferences,
  saveEntryPreferences,
  type EntryPreferences,
} from "@/lib/entry/preferences";
import {
  buildStartupChecks,
  type StartupCheck,
  type StartupState,
} from "@/lib/entry/system-status";
import type { EntryBeat, SceneFrameMetrics } from "@/lib/entry/scene-types";

const LazyCinematicScene = lazy(() =>
  import("./CinematicScene").then((module) => ({ default: module.CinematicScene })),
);

const BEAT_CONTENT: Record<EntryBeat, { label: string; title: string; detail: string }> = {
  void: {
    label: "SCENE 01 · THE VOID",
    title: "A signal in the dark",
    detail: "The intelligence chamber is coming into focus.",
  },
  energy: {
    label: "SCENE 02 · ENERGY AWAKENING",
    title: "Systems align",
    detail: "The core architecture is assembling.",
  },
  reveal: {
    label: "SCENE 03 · VX REVEAL",
    title: "VICTOR-X",
    detail: "XAUUSD intelligent signal generation system.",
  },
  intelligence: {
    label: "SCENE 04 · INTELLIGENCE ACTIVATION",
    title: "Research, not execution",
    detail: "Visual geometry only; market values remain tied to verified data.",
  },
  initializing: {
    label: "SCENE 05 · SYSTEM INITIALIZATION",
    title: "Checking live services",
    detail: "Each service reports its own current state.",
  },
  arrival: {
    label: "SCENE 06 · COMMAND CENTER ARRIVAL",
    title: "The command center awaits",
    detail: "Continue now or let the scene settle.",
  },
};

const STATUS_ICON: Record<StartupState, LucideIcon> = {
  checking: LoaderCircle,
  ready: CircleCheck,
  degraded: CircleAlert,
  unavailable: CircleAlert,
  unverified: CircleHelp,
};

const STATUS_TONE: Record<StartupState, string> = {
  checking: "text-info",
  ready: "text-bull",
  degraded: "text-warning",
  unavailable: "text-destructive",
  unverified: "text-muted-foreground",
};

interface FrameMetrics {
  averageFrameMs: number | null;
  drawCalls: number;
  triangles: number;
}

interface SoundRig {
  context: AudioContext;
  master: GainNode;
  oscillators: OscillatorNode[];
}

interface SceneBoundaryProps {
  children: ReactNode;
  fallback: ReactNode;
  onError: () => void;
}

class SceneErrorBoundary extends Component<SceneBoundaryProps, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch() {
    this.props.onError();
  }

  override render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function probeDeviceCapabilities(): DeviceCapabilities {
  const testCanvas = document.createElement("canvas");
  const context = testCanvas.getContext("webgl2") ?? testCanvas.getContext("webgl");
  const maxTextureSize = context?.getParameter(context.MAX_TEXTURE_SIZE) ?? 0;
  const debugInfo = context?.getExtension("WEBGL_debug_renderer_info") as {
    UNMASKED_RENDERER_WEBGL?: number;
  } | null;
  const renderer =
    context && debugInfo?.UNMASKED_RENDERER_WEBGL !== undefined
      ? String(context.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL)).toLowerCase()
      : "";
  const softwareRenderer = /swiftshader|llvmpipe|software renderer|mesa.*cpu/.test(renderer);
  context?.getExtension("WEBGL_lose_context")?.loseContext();
  const navigatorWithMemory = navigator as Navigator & { deviceMemory?: number };
  return {
    webglAvailable: context !== null,
    reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    deviceMemoryGb:
      typeof navigatorWithMemory.deviceMemory === "number"
        ? navigatorWithMemory.deviceMemory
        : null,
    hardwareConcurrency:
      typeof navigator.hardwareConcurrency === "number" ? navigator.hardwareConcurrency : null,
    maxTextureSize,
    viewportWidth: window.innerWidth,
    softwareRenderer,
  };
}

function feedStateOf(
  feed: ReturnType<typeof useMarketFeed>,
): "pending" | "connected-live" | "connected-simulated" | "stale" | "disconnected" {
  if (!feed) return "pending";
  if (feed.quality.status === "STALE") return "stale";
  if (feed.quality.status === "CONNECTING") return "pending";
  if (feed.quality.status !== "CONNECTED") return "disconnected";
  return feed.provenance === "live" ? "connected-live" : "connected-simulated";
}

function economicStateOf(
  intel: ReturnType<typeof useEconomicIntel>,
): "pending" | "ready" | "degraded" | "unavailable" {
  const sources = [intel.calendar.data, intel.news.data, intel.macroMarkets.data];
  const pending = intel.calendar.pending || intel.news.pending || intel.macroMarkets.pending;
  const received = sources.filter(Boolean).length;
  if (pending && received === 0) return "pending";
  if (received === 0) return "unavailable";
  const hasError = Boolean(intel.calendar.error || intel.news.error || intel.macroMarkets.error);
  const stale = intel.calendar.freshness !== "fresh" || intel.news.freshness !== "fresh";
  return hasError || stale || received < sources.length ? "degraded" : "ready";
}

function StatusList({ checks }: { checks: StartupCheck[] }) {
  return (
    <ul className="mt-4 space-y-2.5">
      {checks.map((check) => {
        const Icon = STATUS_ICON[check.state];
        return (
          <li
            key={check.id}
            data-status={check.state}
            className="grid grid-cols-[1rem_minmax(0,1fr)_auto] items-start gap-2 text-xs"
          >
            <Icon className={`mt-0.5 size-3.5 ${STATUS_TONE[check.state]}`} aria-hidden="true" />
            <div className="min-w-0">
              <div className="font-medium text-foreground">{check.label}</div>
              <p className="mt-0.5 leading-5 text-muted-foreground">{check.detail}</p>
            </div>
            <span className={`text-[9px] font-semibold uppercase ${STATUS_TONE[check.state]}`}>
              {check.state}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function TwoDimensionalFallback({ reducedMotion }: { reducedMotion: boolean }) {
  const orbit = reducedMotion ? "" : "motion-safe:animate-[spin_48s_linear_infinite]";
  const orbitReverse = reducedMotion
    ? ""
    : "motion-safe:animate-[spin_62s_linear_infinite_reverse]";
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,var(--ambient),transparent_68%)]" />
      <div className="absolute left-1/2 top-[47%] aspect-square w-[min(68vw,42rem)] -translate-x-1/2 -translate-y-1/2 rounded-full border border-border/70" />
      <div
        className={`absolute left-1/2 top-[47%] aspect-square w-[min(56vw,34rem)] -translate-x-1/2 -translate-y-1/2 rounded-full border border-primary/30 ${orbit}`}
      />
      <div
        className={`absolute left-1/2 top-[47%] aspect-square w-[min(42vw,25rem)] -translate-x-1/2 -translate-y-1/2 rounded-full border border-warning/25 ${orbitReverse}`}
      />
      <div className="absolute left-1/2 top-[47%] size-[min(29vw,17rem)] -translate-x-1/2 -translate-y-1/2 rounded-full border border-border bg-card/80 shadow-glow" />
      <div className="absolute left-1/2 top-[47%] -translate-x-1/2 -translate-y-1/2 font-display text-4xl font-bold text-foreground">
        V<span className="text-primary">X</span>
      </div>
      <div className="absolute inset-x-0 bottom-[24%] h-px bg-linear-to-r from-transparent via-primary/30 to-transparent" />
      <div className="absolute inset-x-0 top-[22%] h-px bg-linear-to-r from-transparent via-border to-transparent" />
    </div>
  );
}

export function EntryExperience() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const now = useNow(3_000);
  const feed = useMarketFeed("paxg");
  const timeframes = useTimeframeData("paxg", feed);
  const intel = useEconomicIntel(now);
  const [preferences, setPreferences] = useState<EntryPreferences>(DEFAULT_ENTRY_PREFERENCES);
  const [preferencesReady, setPreferencesReady] = useState(false);
  const [capabilities, setCapabilities] = useState<DeviceCapabilities | null>(null);
  const [tier, setTier] = useState<GraphicsTier>("fallback");
  const [beat, setBeat] = useState<EntryBeat>("void");
  const [sceneReady, setSceneReady] = useState(false);
  const [natashaVerified, setNatashaVerified] = useState(false);
  const [frameMetrics, setFrameMetrics] = useState<FrameMetrics>({
    averageFrameMs: null,
    drawCalls: 0,
    triangles: 0,
  });
  const feedRef = useRef(feed);
  const soundRig = useRef<SoundRig | null>(null);
  const [soundActive, setSoundActive] = useState(false);

  feedRef.current = feed;

  useEffect(() => {
    setPreferences(loadEntryPreferences());
    setPreferencesReady(true);
    setCapabilities(probeDeviceCapabilities());
  }, []);

  useEffect(() => {
    if (!user?.id) {
      setNatashaVerified(false);
      return;
    }
    try {
      setNatashaVerified(
        window.sessionStorage.getItem(`victorx.natasha.verified-session.v1:${user.id}`) === "1",
      );
    } catch {
      setNatashaVerified(false);
    }
  }, [user?.id]);

  useEffect(() => {
    if (!capabilities || !preferencesReady) return;
    const nextTier = chooseGraphicsTier(capabilities, preferences.graphics, preferences.motion);
    setTier(nextTier);
    setSceneReady(nextTier === "fallback");
  }, [capabilities, preferences.graphics, preferences.motion, preferencesReady]);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updateMotion = (event: MediaQueryListEvent) => {
      setCapabilities((current) =>
        current ? { ...current, reducedMotion: event.matches } : current,
      );
    };
    const updateWidth = () => {
      setCapabilities((current) =>
        current ? { ...current, viewportWidth: window.innerWidth } : current,
      );
    };
    media.addEventListener("change", updateMotion);
    window.addEventListener("resize", updateWidth);
    return () => {
      media.removeEventListener("change", updateMotion);
      window.removeEventListener("resize", updateWidth);
    };
  }, []);

  useEffect(
    () => () => {
      const rig = soundRig.current;
      soundRig.current = null;
      if (!rig || rig.context.state === "closed") return;
      rig.master.gain.setTargetAtTime(0.0001, rig.context.currentTime, 0.035);
      void rig.context.close();
    },
    [],
  );

  const analysis = useMemo(() => {
    const currentFeed = feedRef.current;
    if (!currentFeed || !timeframes || now === null) return null;
    try {
      return analyzeMarket(buildEngineInput(currentFeed, timeframes, now));
    } catch {
      return null;
    }
  }, [now, timeframes]);

  const validationState = !analysis
    ? "pending"
    : analysis.data.critical.length > 0 ||
        analysis.data.insufficient.length > 0 ||
        analysis.data.warnings.length > 0
      ? "degraded"
      : "ready";
  const analysisState = !analysis
    ? "pending"
    : analysis.data.critical.length > 0 || analysis.data.insufficient.length > 0
      ? "insufficient-data"
      : "ready";
  const checks = useMemo(
    () =>
      buildStartupChecks({
        coreReady: preferencesReady,
        feedState: feedStateOf(feed),
        economicState: economicStateOf(intel),
        analysisState,
        validationState,
        natashaVerified,
      }),
    [analysisState, feed, intel, natashaVerified, preferencesReady, validationState],
  );

  const startSound = useCallback(async () => {
    try {
      let rig = soundRig.current;
      if (!rig || rig.context.state === "closed") {
        const context = new AudioContext();
        const compressor = context.createDynamicsCompressor();
        compressor.threshold.value = -22;
        compressor.knee.value = 20;
        compressor.ratio.value = 3;
        compressor.attack.value = 0.018;
        compressor.release.value = 0.24;
        const master = context.createGain();
        master.gain.setValueAtTime(0.0001, context.currentTime);
        master.gain.exponentialRampToValueAtTime(0.018, context.currentTime + 0.8);
        master.connect(compressor);
        compressor.connect(context.destination);
        const low = context.createOscillator();
        low.type = "sine";
        low.frequency.value = 54;
        const lowGain = context.createGain();
        lowGain.gain.value = 0.8;
        low.connect(lowGain);
        lowGain.connect(master);
        const overtone = context.createOscillator();
        overtone.type = "triangle";
        overtone.frequency.value = 108;
        const filter = context.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.value = 420;
        const overtoneGain = context.createGain();
        overtoneGain.gain.value = 0.16;
        overtone.connect(filter);
        filter.connect(overtoneGain);
        overtoneGain.connect(master);
        low.start();
        overtone.start();
        rig = { context, master, oscillators: [low, overtone] };
        soundRig.current = rig;
      }
      await rig.context.resume();
      setSoundActive(rig.context.state === "running");
    } catch {
      setSoundActive(false);
    }
  }, []);

  const playTone = useCallback((frequency: number) => {
    const rig = soundRig.current;
    if (!rig || rig.context.state !== "running") return;
    const nowSeconds = rig.context.currentTime;
    const oscillator = rig.context.createOscillator();
    const filter = rig.context.createBiquadFilter();
    const envelope = rig.context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(frequency, nowSeconds);
    oscillator.frequency.exponentialRampToValueAtTime(frequency * 1.42, nowSeconds + 0.16);
    filter.type = "bandpass";
    filter.frequency.value = frequency * 1.3;
    filter.Q.value = 1.2;
    envelope.gain.setValueAtTime(0.0001, nowSeconds);
    envelope.gain.exponentialRampToValueAtTime(0.42, nowSeconds + 0.025);
    envelope.gain.exponentialRampToValueAtTime(0.0001, nowSeconds + 0.34);
    oscillator.connect(filter);
    filter.connect(envelope);
    envelope.connect(rig.master);
    oscillator.start(nowSeconds);
    oscillator.stop(nowSeconds + 0.36);
  }, []);

  const stopSound = useCallback(() => {
    const rig = soundRig.current;
    soundRig.current = null;
    setSoundActive(false);
    if (!rig || rig.context.state === "closed") return;
    const nowSeconds = rig.context.currentTime;
    rig.master.gain.cancelScheduledValues(nowSeconds);
    rig.master.gain.setTargetAtTime(0.0001, nowSeconds, 0.05);
    window.setTimeout(() => {
      for (const oscillator of rig.oscillators) {
        try {
          oscillator.stop();
        } catch {
          // It may already have stopped during route teardown.
        }
      }
      void rig.context.close();
    }, 220);
  }, []);

  useEffect(() => {
    if (!soundActive) return;
    const tones: Record<EntryBeat, number> = {
      void: 330,
      energy: 392,
      reveal: 440,
      intelligence: 494,
      initializing: 554,
      arrival: 659,
    };
    playTone(tones[beat]);
  }, [beat, playTone, soundActive]);

  const handleBeatChange = useCallback((nextBeat: EntryBeat) => setBeat(nextBeat), []);
  const handleFirstFrame = useCallback(() => setSceneReady(true), []);
  const handleQualityChange = useCallback((nextTier: GraphicsTier, metrics: SceneFrameMetrics) => {
    setTier(nextTier);
    setFrameMetrics(
      nextTier === "fallback" ? { averageFrameMs: null, drawCalls: 0, triangles: 0 } : metrics,
    );
    if (nextTier === "fallback") setSceneReady(true);
  }, []);
  const handleSceneError = useCallback(() => {
    setTier("fallback");
    setFrameMetrics({ averageFrameMs: null, drawCalls: 0, triangles: 0 });
    setSceneReady(true);
  }, []);

  const toggleSound = () => {
    const enabled = !preferences.soundEnabled;
    const next = { ...preferences, soundEnabled: enabled };
    setPreferences(next);
    setPreferencesReady(true);
    saveEntryPreferences(next);
    if (enabled) void startSound();
    else stopSound();
  };

  const finishEntry = () => {
    completeEntry(preferences.frequency);
    if (soundActive) stopSound();
    void navigate({ to: "/" });
  };

  const currentBeat = BEAT_CONTENT[beat];
  const reducedMotion =
    preferences.motion === "reduced" ||
    (preferences.motion === "system" && capabilities?.reducedMotion === true);
  const soundLabel = soundActive
    ? "Mute cinematic sound"
    : preferences.soundEnabled
      ? "Activate cinematic sound"
      : "Enable cinematic sound";

  return (
    <main
      data-scene-ready={sceneReady ? "true" : undefined}
      data-graphics-tier={tier}
      data-frame-ms={
        tier === "fallback"
          ? "not-applicable"
          : (frameMetrics.averageFrameMs?.toFixed(1) ?? "unmeasured")
      }
      className="fixed inset-0 isolate overflow-hidden bg-background text-foreground"
      aria-label="Entering VICTOR-X"
    >
      <div className="absolute inset-0" aria-hidden="true">
        {tier === "fallback" ? (
          <TwoDimensionalFallback reducedMotion={reducedMotion} />
        ) : (
          <SceneErrorBoundary
            onError={handleSceneError}
            fallback={<TwoDimensionalFallback reducedMotion={reducedMotion} />}
          >
            <Suspense fallback={<TwoDimensionalFallback reducedMotion={reducedMotion} />}>
              <LazyCinematicScene
                tier={tier}
                onBeatChange={handleBeatChange}
                onFirstFrame={handleFirstFrame}
                onQualityChange={handleQualityChange}
              />
            </Suspense>
          </SceneErrorBoundary>
        )}
      </div>

      <div className="pointer-events-none absolute inset-0 bg-linear-to-b from-background/10 via-background/15 to-background/80" />

      <header className="absolute inset-x-0 top-0 z-10 flex items-center justify-between gap-3 px-4 pt-[max(1rem,env(safe-area-inset-top))] sm:px-7 lg:px-10">
        <div className="flex min-w-0 items-center gap-3">
          <svg viewBox="0 0 32 32" className="size-9 shrink-0" aria-hidden="true">
            <rect width="32" height="32" rx="9" className="fill-primary" />
            <path
              d="M8 9l8 14 8-14"
              className="fill-none stroke-primary-foreground"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M11 9h10"
              className="fill-none stroke-primary-foreground/50"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
          <div className="min-w-0">
            <div className="truncate font-display text-sm font-bold">VICTOR-X</div>
            <div className="truncate text-[9px] font-medium tracking-[0.14em] text-muted-foreground">
              XAUUSD INTELLIGENT SIGNAL GENERATION
            </div>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="hidden rounded-full border border-border bg-background/70 px-3 py-1.5 text-[10px] font-semibold uppercase text-muted-foreground sm:inline-flex">
            {tier} ·{" "}
            {tier === "fallback"
              ? "2D fallback"
              : frameMetrics.averageFrameMs === null
                ? "measuring"
                : `${frameMetrics.averageFrameMs.toFixed(0)} ms`}
          </span>
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label={soundLabel}
            title={soundLabel}
            onClick={() => {
              if (preferences.soundEnabled) {
                if (soundActive) stopSound();
                else void startSound();
              } else {
                toggleSound();
              }
            }}
          >
            {soundActive ? <Volume2 /> : <VolumeX />}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={finishEntry}
            aria-label="Skip introduction"
            title="Skip introduction"
          >
            <SkipForward />
            <span className="hidden sm:inline">Skip intro</span>
          </Button>
        </div>
      </header>

      <div className="pointer-events-none absolute inset-x-4 top-[17%] z-10 mx-auto flex max-w-[1440px] items-start justify-between gap-6 sm:inset-x-7 lg:inset-x-10">
        <section className="max-w-xl">
          <p className="eyebrow">{currentBeat.label}</p>
          <h1 className="mt-3 font-display text-3xl font-semibold leading-tight sm:text-5xl">
            {currentBeat.title}
          </h1>
          <p className="mt-3 max-w-lg text-sm text-muted-foreground sm:text-base">
            {currentBeat.detail}
          </p>
        </section>
        <div className="hidden min-w-[16rem] max-w-[21rem] border-l border-border bg-background/65 px-4 py-3 backdrop-blur-lg lg:block">
          <p className="eyebrow">Initialization status</p>
          <StatusList checks={checks} />
        </div>
      </div>

      <details className="absolute inset-x-4 top-[57%] z-10 border-l border-border bg-background/65 px-3 py-2 backdrop-blur lg:hidden">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-xs">
          <span className="font-medium">Initialization status</span>
          <span className="text-[10px] text-muted-foreground">
            {checks.filter((check) => check.state === "ready").length} ready · {tier} graphics
          </span>
        </summary>
        <StatusList checks={checks} />
        <p className="mt-3 text-[10px] text-muted-foreground">
          {tier === "fallback"
            ? "Frame timing is not applicable to the 2D fallback."
            : frameMetrics.averageFrameMs === null
              ? "Frame timing is being measured."
              : `Measured ${frameMetrics.averageFrameMs.toFixed(1)} ms average · ${frameMetrics.drawCalls} draw calls · ${frameMetrics.triangles.toLocaleString()} triangles.`}
        </p>
      </details>

      <div className="absolute inset-x-4 bottom-[max(1.25rem,env(safe-area-inset-bottom))] z-10 mx-auto flex max-w-[1440px] flex-col gap-3 sm:inset-x-7 lg:inset-x-10">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between sm:gap-4">
          <div className="max-w-2xl">
            <p className="text-xs text-muted-foreground">
              No orders are executed. PAXG/USDT is a gold-backed-token proxy, not spot XAUUSD.
            </p>
          </div>
          <Button
            type="button"
            size="lg"
            onClick={finishEntry}
            className="w-full shrink-0 sm:w-auto"
          >
            ENTER VICTOR-X
            <ArrowRight />
          </Button>
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-border/80 pt-3 lg:hidden">
          <div className="flex min-w-0 items-center gap-2">
            {!reducedMotion && <NatashaAvatar size="small" expression="IDLE" />}
            <div className="min-w-0">
              <p className="text-xs font-medium">Natasha AI</p>
              <p className="truncate text-[10px] text-muted-foreground">
                {natashaVerified ? "Response verified this session" : "Availability unverified"}
              </p>
            </div>
          </div>
          <span className="text-right text-[10px] text-muted-foreground">
            {tier === "fallback"
              ? "2D fallback"
              : frameMetrics.averageFrameMs === null
                ? `Quality · ${tier}`
                : `Average · ${frameMetrics.averageFrameMs.toFixed(0)} ms`}
          </span>
        </div>
      </div>

      <aside className="absolute bottom-24 right-7 z-10 hidden w-64 border-l border-border pl-4 lg:block">
        <div className="flex items-center gap-3">
          {!reducedMotion && (
            <NatashaAvatar size="small" expression={natashaVerified ? "CONFIDENT" : "IDLE"} />
          )}
          <div>
            <p className="text-sm font-semibold">Natasha</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {natashaVerified
                ? "VICTOR-X is ready. Welcome to the command center."
                : "AI availability is unverified."}
            </p>
          </div>
        </div>
      </aside>

      <section className="sr-only lg:hidden" aria-label="System initialization checks">
        <StatusList checks={checks} />
      </section>
    </main>
  );
}
