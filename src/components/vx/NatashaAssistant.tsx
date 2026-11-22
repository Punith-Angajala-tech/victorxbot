import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  CalendarDays,
  CircleCheck,
  Clock3,
  Download,
  Trash2,
  X,
} from "lucide-react";
import { AppShell } from "@/components/vx/AppShell";
import { NatashaAvatar } from "@/components/vx/NatashaAvatar";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Conversation,
  ConversationContent,
  ConversationDownload,
  ConversationEmptyState,
  ConversationScrollButton,
} from "@/components/ai-elements/conversation";
import { Message, MessageContent, MessageResponse } from "@/components/ai-elements/message";
import {
  PromptInput,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
  type PromptInputMessage,
} from "@/components/ai-elements/prompt-input";
import { Reasoning, ReasoningContent, ReasoningTrigger } from "@/components/ai-elements/reasoning";
import { Shimmer } from "@/components/ai-elements/shimmer";
import { useAuth } from "@/hooks/use-auth";
import { useEconomicIntel } from "@/hooks/use-economic-intel";
import { useMarketFeed } from "@/hooks/use-market-feed";
import { useNow } from "@/hooks/use-now";
import { useResearchEvidence } from "@/hooks/use-research-evidence";
import { useTimeframeData } from "@/hooks/use-timeframe-data";
import { useValidationHistory } from "@/hooks/use-validation";
import { supabase } from "@/integrations/supabase/client";
import { analyzeMarket } from "@/lib/engine/SignalGenerationOrchestrator";
import { buildEngineInput } from "@/lib/engine/input";
import { getSchedulerSettings, listSignalRecords } from "@/lib/orchestration/signals.functions";
import { buildNatashaContext, type NatashaSignalSummary } from "@/lib/natasha/context";
import { validateNatashaMessages } from "@/lib/natasha/messages";
import {
  createAvatarExpressionState,
  transitionAvatarExpression,
  type AvatarExpressionEvent,
} from "@/lib/natasha/expression-engine";

const CONVERSATION_KEY = "natasha-conversation";
const STARTER_QUESTIONS = [
  "Explain the latest analysis",
  "Why is the market feed marked stale?",
  "How should I read the validation status?",
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

async function responseError(response: Response): Promise<string> {
  const text = await response.text();
  try {
    const value: unknown = JSON.parse(text);
    if (isRecord(value) && typeof value["error"] === "string") return value["error"];
  } catch {
    // Use the fixed fallback below for non-JSON responses.
  }
  return `The request could not be completed (${response.status}).`;
}

async function authorizationHeaders(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  return data.session ? { Authorization: `Bearer ${data.session.access_token}` } : {};
}

async function loadConversation(): Promise<UIMessage[]> {
  const response = await fetch("/api/natasha", { headers: await authorizationHeaders() });
  if (!response.ok) throw new Error(await responseError(response));
  const body: unknown = await response.json();
  if (!isRecord(body) || !Array.isArray(body["messages"])) {
    throw new Error("Saved conversation has an invalid response format.");
  }
  const messages = await validateNatashaMessages(body["messages"]);
  if (messages === null) throw new Error("Saved conversation could not be read safely.");
  return messages;
}

async function clearSavedConversation(): Promise<void> {
  const response = await fetch("/api/natasha", {
    method: "POST",
    headers: { ...(await authorizationHeaders()), "Content-Type": "application/json" },
    body: JSON.stringify({ action: "clear" }),
  });
  if (!response.ok) throw new Error(await responseError(response));
}

function makeSignalSummaries(
  rows: Awaited<ReturnType<typeof listSignalRecords>>["signals"] | undefined,
): NatashaSignalSummary[] {
  return (rows ?? []).slice(0, 5).map((row) => ({
    direction: row.direction === "LONG" || row.direction === "SHORT" ? row.direction : "NO TRADE",
    lifecycleStatus: row.current_status,
    instrument: row.instrument,
    dataInstrument: row.data_instrument,
    analyzedAtUtc: row.analysis_at,
    referencePrice: row.reference_price,
    provenance: row.provenance,
    validationStatus: row.validation_status,
  }));
}

export function NatashaAssistant() {
  const { ready, user } = useAuth();

  return (
    <AppShell>
      <main className="mx-auto flex min-h-[calc(100dvh-3.5rem)] max-w-[1440px] flex-col px-4 pb-6 pt-4 lg:px-8">
        {!ready ? (
          <div
            className="grid flex-1 place-items-center"
            role="status"
            aria-label="Loading Natasha"
          >
            <NatashaAvatar size="medium" expression="THINKING" />
          </div>
        ) : user ? (
          <SignedInAssistant key={user.id} userId={user.id} />
        ) : (
          <section className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center py-12 text-center">
            <NatashaAvatar size="large" expression="LISTENING" />
            <p className="eyebrow mt-6">VICTOR-X assistant</p>
            <h1 className="mt-2 font-display text-3xl font-semibold">Natasha</h1>
            <p className="mt-3 max-w-md text-sm leading-6 text-muted-foreground">
              Sign in to open your private conversation and review the current VICTOR-X snapshot.
            </p>
            <Button asChild className="mt-6">
              <Link to="/auth">Sign in</Link>
            </Button>
          </section>
        )}
      </main>
    </AppShell>
  );
}

function SignedInAssistant({ userId }: { userId: string }) {
  const now = useNow(1000);
  const feed = useMarketFeed("paxg");
  const timeframes = useTimeframeData("paxg", feed);
  const intelligence = useEconomicIntel(now);
  const { evidence } = useResearchEvidence(timeframes, now);
  const { reports, ready: validationReady } = useValidationHistory();
  const getSignals = useServerFn(listSignalRecords);
  const getScheduler = useServerFn(getSchedulerSettings);
  const signalsQuery = useQuery({
    queryKey: ["signal-history", userId],
    queryFn: () => getSignals(),
    staleTime: 30_000,
  });
  const schedulerQuery = useQuery({
    queryKey: ["scheduler-settings", userId],
    queryFn: () => getScheduler(),
    staleTime: 30_000,
  });
  const analysis = useMemo(
    () =>
      feed && timeframes && now !== null
        ? analyzeMarket(buildEngineInput(feed, timeframes, now))
        : null,
    [feed, timeframes, now],
  );
  const signalSummaries = useMemo(
    () => makeSignalSummaries(signalsQuery.data?.signals),
    [signalsQuery.data?.signals],
  );
  const scheduler = useMemo(() => {
    const settings = schedulerQuery.data;
    if (!settings) return null;
    return {
      enabled: settings.enabled,
      status: settings.schedulerStatus,
      reason: settings.pausedReason,
      nextRunAtMs: settings.nextAnalysisAt ? Date.parse(settings.nextAnalysisAt) : null,
      realtimeState: "not_loaded",
    };
  }, [schedulerQuery.data]);
  const snapshot = useMemo(
    () =>
      buildNatashaContext({
        nowMs: now,
        feed,
        analysis,
        intelligence,
        research: evidence,
        signals: signalSummaries,
        signalHistoryReady: signalsQuery.isSuccess,
        scheduler,
        validationReports: validationReady ? reports : null,
      }),
    [
      now,
      feed,
      analysis,
      intelligence,
      evidence,
      signalSummaries,
      signalsQuery.isSuccess,
      scheduler,
      validationReady,
      reports,
    ],
  );
  const queryClient = useQueryClient();
  const conversationQuery = useQuery({
    queryKey: [CONVERSATION_KEY, userId],
    queryFn: loadConversation,
    retry: false,
  });
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [recovering, setRecovering] = useState(false);

  const clearUnavailableHistory = async () => {
    if (!window.confirm("Clear this saved Natasha conversation? This cannot be undone.")) return;
    setRecovering(true);
    setRecoveryError(null);
    try {
      await clearSavedConversation();
      queryClient.setQueryData<UIMessage[]>([CONVERSATION_KEY, userId], []);
      await conversationQuery.refetch();
    } catch (error) {
      setRecoveryError(
        error instanceof Error ? error.message : "Conversation history could not be cleared.",
      );
    } finally {
      setRecovering(false);
    }
  };

  if (conversationQuery.isPending) {
    return (
      <div
        className="grid flex-1 place-items-center"
        role="status"
        aria-label="Loading conversation"
      >
        <div className="flex flex-col items-center gap-4">
          <NatashaAvatar size="medium" expression="THINKING" />
          <Shimmer as="span" className="text-sm">
            Loading conversation…
          </Shimmer>
        </div>
      </div>
    );
  }

  if (conversationQuery.isError || !conversationQuery.data) {
    return (
      <section className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center py-10 text-center">
        <NatashaAvatar size="medium" expression="CONCERNED" />
        <h1 className="mt-5 font-display text-2xl font-semibold">Conversation unavailable</h1>
        <p role="alert" className="mt-2 max-w-lg text-sm text-muted-foreground">
          {conversationQuery.error instanceof Error
            ? conversationQuery.error.message
            : "Saved conversation could not be loaded."}
        </p>
        {recoveryError && (
          <p role="alert" className="mt-3 text-sm text-destructive">
            {recoveryError}
          </p>
        )}
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <Button variant="outline" onClick={() => void conversationQuery.refetch()}>
            Try loading again
          </Button>
          <Button
            variant="destructive"
            disabled={recovering}
            onClick={() => void clearUnavailableHistory()}
          >
            <Trash2 />
            {recovering ? "Clearing…" : "Clear saved conversation"}
          </Button>
        </div>
      </section>
    );
  }

  return (
    <NatashaChatSession
      key={userId}
      userId={userId}
      snapshot={snapshot}
      initialMessages={conversationQuery.data}
    />
  );
}

function NatashaChatSession({
  userId,
  snapshot,
  initialMessages,
}: {
  userId: string;
  snapshot: ReturnType<typeof buildNatashaContext>;
  initialMessages: UIMessage[];
}) {
  const [input, setInput] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const [persistenceError, setPersistenceError] = useState<string | null>(null);
  const [avatarState, setAvatarState] = useState(() => createAvatarExpressionState());
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const snapshotRef = useRef(snapshot);
  const wasBusyRef = useRef(false);
  const queryClient = useQueryClient();

  useEffect(() => {
    snapshotRef.current = snapshot;
  }, [snapshot]);

  const transition = useCallback((event: AvatarExpressionEvent) => {
    setAvatarState((state) => transitionAvatarExpression(state, event, Date.now()));
  }, []);

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: "/api/natasha",
        headers: authorizationHeaders,
        prepareSendMessagesRequest: ({ messages }) => {
          const latest = messages.at(-1);
          return {
            body: {
              action: "send",
              message: latest
                ? {
                    id: latest.id,
                    role: latest.role,
                    parts: latest.parts.filter((part) => part.type === "text"),
                  }
                : null,
              snapshot: snapshotRef.current,
            },
          };
        },
      }),
    [],
  );

  const { messages, sendMessage, status, stop, setMessages, error, clearError } = useChat({
    id: `natasha-${userId}`,
    messages: initialMessages,
    transport,
    onFinish: ({ message }) => {
      if (
        message.role === "assistant" &&
        message.parts.some((part) => part.type === "text" && part.text.trim().length > 0)
      ) {
        try {
          window.sessionStorage.setItem(`victorx.natasha.verified-session.v1:${userId}`, "1");
        } catch {
          // The successful response remains visible even if session storage is unavailable.
        }
      }
      textareaRef.current?.focus();
    },
  });

  useEffect(() => {
    transition("assistant_opened");
    textareaRef.current?.focus();
  }, [transition]);

  useEffect(() => {
    if (status === "submitted") {
      wasBusyRef.current = true;
      transition("question_sent");
      transition("query_started");
    } else if (status === "streaming") {
      wasBusyRef.current = true;
      transition("response_started");
    } else if (status === "ready" && wasBusyRef.current) {
      wasBusyRef.current = false;
      transition("analysis_completed");
      textareaRef.current?.focus();
    } else if (status === "error") {
      wasBusyRef.current = false;
      transition("backend_error");
    }
  }, [status, transition]);

  useEffect(() => {
    if (snapshot.marketData.status !== "fresh") transition("market_warning");
  }, [snapshot.marketData.status, transition]);

  const clearMutation = useMutation({
    mutationFn: clearSavedConversation,
    onSuccess: () => {
      setMessages([]);
      clearError();
      setInput("");
      setPersistenceError(null);
      setConfirmClear(false);
      queryClient.setQueryData<UIMessage[]>([CONVERSATION_KEY, userId], []);
      transition("conversation_ended");
      textareaRef.current?.focus();
    },
    onError: (cause) => {
      setPersistenceError(
        cause instanceof Error ? cause.message : "Conversation history could not be cleared.",
      );
    },
  });

  const submitText = (text: string) => {
    const cleaned = text.trim();
    if (!cleaned || status === "submitted" || status === "streaming") return;
    clearError();
    setPersistenceError(null);
    setInput("");
    void sendMessage({ text: cleaned });
    textareaRef.current?.focus();
  };

  const handleSubmit = (message: PromptInputMessage) => submitText(message.text);
  const isBusy = status === "submitted" || status === "streaming";
  const latestMessage = messages.at(-1);
  const hasAssistantOutput =
    latestMessage?.role === "assistant" &&
    latestMessage.parts.some((part) => part.type === "text" || part.type === "reasoning");
  const showThinking = isBusy && !hasAssistantOutput;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">VICTOR-X assistant</p>
          <h1 className="mt-1 font-display text-3xl font-semibold">Natasha</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Research context · educational analysis only
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span
            className={
              isBusy
                ? "size-2 rounded-full bg-warning"
                : error
                  ? "size-2 rounded-full bg-destructive"
                  : "size-2 rounded-full bg-bull"
            }
            aria-hidden="true"
          />
          <span>{isBusy ? "Thinking" : error ? "Needs attention" : "Ready"}</span>
        </div>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_18rem]">
        <section
          className="flex min-h-[68vh] flex-col overflow-hidden rounded-xl border border-border bg-card/60 xl:min-h-0"
          aria-label="Natasha conversation"
        >
          <div className="flex items-center justify-between border-b border-border px-4 py-3 sm:px-5">
            <div className="flex items-center gap-3">
              <NatashaAvatar
                size="small"
                expression={avatarState.expression}
                onPointerEnter={() => transition("cursor_entered")}
                onPointerLeave={() => transition("cursor_left")}
              />
              <div>
                <p className="text-sm font-semibold">Natasha</p>
                <p className="text-xs text-muted-foreground">
                  {isBusy ? "Reviewing the current snapshot" : "Conversation saved to your account"}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1">
              {messages.length > 0 && (
                <ConversationDownload
                  messages={messages}
                  filename="victor-x-natasha-conversation.md"
                  aria-label="Download conversation"
                  title="Download conversation"
                  className="static size-8 rounded-md"
                >
                  <Download className="size-4" />
                </ConversationDownload>
              )}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Clear conversation"
                title="Clear conversation"
                disabled={isBusy || messages.length === 0}
                onClick={() => setConfirmClear(true)}
              >
                <Trash2 />
              </Button>
            </div>
          </div>

          <Conversation className="min-h-0 flex-1">
            <ConversationContent className="gap-6 px-4 py-6 sm:px-6">
              {messages.length === 0 ? (
                <ConversationEmptyState
                  className="min-h-64"
                  icon={<NatashaAvatar size="medium" expression={avatarState.expression} />}
                  title="What would you like to understand?"
                  description="Natasha uses the current validated VICTOR-X snapshot and will identify missing or stale information."
                >
                  <div className="flex max-w-xl flex-col items-center gap-4">
                    <NatashaAvatar size="medium" expression={avatarState.expression} />
                    <div className="space-y-1">
                      <h2 className="font-medium">What would you like to understand?</h2>
                      <p className="text-sm text-muted-foreground">
                        Current snapshot values stay separate from older conversation messages.
                      </p>
                    </div>
                    <div className="flex flex-wrap justify-center gap-2">
                      {STARTER_QUESTIONS.map((question) => (
                        <Button
                          key={question}
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => submitText(question)}
                        >
                          {question}
                        </Button>
                      ))}
                    </div>
                  </div>
                </ConversationEmptyState>
              ) : (
                messages.map((message, messageIndex) => (
                  <Message key={message.id} from={message.role}>
                    <MessageContent
                      className={
                        message.role === "user"
                          ? "group-[.is-user]:bg-primary group-[.is-user]:text-primary-foreground"
                          : undefined
                      }
                    >
                      {message.parts.some((part) => part.type === "reasoning") && (
                        <Reasoning
                          className="w-full"
                          isStreaming={
                            messageIndex === messages.length - 1 &&
                            status === "streaming" &&
                            message.parts.at(-1)?.type === "reasoning"
                          }
                        >
                          <ReasoningTrigger />
                          <ReasoningContent>
                            {message.parts
                              .map((part) => (part.type === "reasoning" ? part.text : null))
                              .filter((part): part is string => part !== null)
                              .join("\n\n")}
                          </ReasoningContent>
                        </Reasoning>
                      )}
                      {message.parts.map((part, partIndex) =>
                        part.type === "text" ? (
                          <MessageResponse key={`${message.id}-${partIndex}`}>
                            {part.text}
                          </MessageResponse>
                        ) : null,
                      )}
                    </MessageContent>
                  </Message>
                ))
              )}
              {showThinking && (
                <Message from="assistant">
                  <MessageContent>
                    <Shimmer as="span" className="text-sm">
                      Natasha is thinking…
                    </Shimmer>
                  </MessageContent>
                </Message>
              )}
            </ConversationContent>
            <ConversationScrollButton className="bottom-3" />
          </Conversation>

          {error && (
            <div
              role="alert"
              className="mx-4 mb-3 flex items-start gap-3 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm sm:mx-6"
            >
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" />
              <p className="min-w-0 flex-1 text-foreground">{error.message}</p>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-7 shrink-0"
                aria-label="Dismiss error"
                title="Dismiss error"
                onClick={clearError}
              >
                <X />
              </Button>
            </div>
          )}
          {persistenceError && (
            <p role="alert" className="mx-4 mb-3 text-sm text-destructive sm:mx-6">
              {persistenceError}
            </p>
          )}

          <PromptInput
            onSubmit={handleSubmit}
            className="mx-3 mb-3 mt-1 w-auto sm:mx-5 sm:mb-5"
            aria-label="Message Natasha"
          >
            <PromptInputTextarea
              ref={textareaRef}
              value={input}
              onChange={(event) => setInput(event.currentTarget.value)}
              placeholder="Ask about the current VICTOR-X snapshot…"
              aria-label="Message Natasha"
              autoFocus
              disabled={isBusy}
              className="min-h-20 max-h-40 px-3 pt-3"
            />
            <PromptInputFooter className="justify-between border-t border-border px-3 py-2">
              <span className="max-w-[70%] truncate text-[11px] text-muted-foreground">
                {snapshot.marketData.status === "fresh"
                  ? "Snapshot available"
                  : `Snapshot ${snapshot.marketData.status}`}
              </span>
              <PromptInputSubmit
                status={status}
                disabled={!input.trim() && !isBusy}
                onStop={() => void stop()}
                aria-label={isBusy ? "Stop response" : "Send message"}
                title={isBusy ? "Stop response" : "Send message"}
                className="size-8 shrink-0"
              />
            </PromptInputFooter>
          </PromptInput>
        </section>

        <SnapshotPanel
          snapshot={snapshot}
          expression={avatarState.expression}
          onPointerEnter={() => transition("cursor_entered")}
          onPointerLeave={() => transition("cursor_left")}
        />
      </div>

      <AlertDialog open={confirmClear} onOpenChange={setConfirmClear}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Clear Natasha conversation?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes the saved messages for this account. It cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={clearMutation.isPending}>
              Keep conversation
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={clearMutation.isPending}
              onClick={(event) => {
                event.preventDefault();
                clearMutation.mutate();
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {clearMutation.isPending ? "Clearing…" : "Clear conversation"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function SnapshotPanel({
  snapshot,
  expression,
  onPointerEnter,
  onPointerLeave,
}: {
  snapshot: ReturnType<typeof buildNatashaContext>;
  expression: ReturnType<typeof createAvatarExpressionState>["expression"];
  onPointerEnter: () => void;
  onPointerLeave: () => void;
}) {
  const reference = snapshot.marketData.quote.validatedReference;
  const price =
    typeof reference === "number" && Number.isFinite(reference)
      ? new Intl.NumberFormat("en-US", {
          style: "currency",
          currency: "USD",
          maximumFractionDigits: 2,
        }).format(reference)
      : "Unavailable";
  const provenance = snapshot.marketData.provenance;
  const sourceLabel =
    provenance === "live"
      ? "Live PAXG/USDT proxy"
      : provenance === "simulated"
        ? "Simulated prices"
        : provenance === "historical"
          ? "Historical data"
          : provenance === "sample"
            ? "Sample data"
            : "Unavailable";
  const nextEvent = snapshot.economics.calendar.events[0];

  return (
    <aside
      className="flex flex-col border-t border-border pt-5 xl:border-l xl:border-t-0 xl:pl-5 xl:pt-0"
      aria-label="Current VICTOR-X context"
    >
      <div className="flex flex-col items-center border-b border-border pb-5 text-center">
        <NatashaAvatar
          size="large"
          expression={expression}
          onPointerEnter={onPointerEnter}
          onPointerLeave={onPointerLeave}
        />
        <h2 className="mt-3 font-display text-xl font-semibold">Natasha</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Current snapshot ·{" "}
          {snapshot.capturedAtUtc ? formatIst(snapshot.capturedAtUtc) : "time unavailable"}
        </p>
      </div>

      <div className="py-4">
        <p className="eyebrow mb-3">Market context</p>
        <ContextRow label="Instrument" value={snapshot.marketData.instrument ?? "Unavailable"} />
        <ContextRow label="Feed" value={sourceLabel} />
        <ContextRow label="Feed state" value={capitalize(snapshot.marketData.status)} />
        <ContextRow label="Reference" value={price} />
        <ContextRow label="Regime" value={snapshot.analysis?.regime.label ?? "Unavailable"} />
      </div>

      <div className="border-t border-border py-4">
        <p className="eyebrow mb-3">Intelligence sources</p>
        <ContextRow
          label="Calendar"
          value={capitalize(snapshot.economics.calendar.status)}
          icon={<CalendarDays className="size-3.5" />}
        />
        <ContextRow label="News" value={capitalize(snapshot.economics.news.status)} />
        <ContextRow label="Macro" value={snapshot.economics.macro ? "Available" : "Unavailable"} />
        <ContextRow label="Validation" value={capitalize(snapshot.validation.status)} />
      </div>

      <div className="border-t border-border py-4">
        <p className="eyebrow mb-3">Next calendar item</p>
        {nextEvent ? (
          <div className="flex items-start gap-2 text-sm">
            <Clock3 className="mt-0.5 size-4 shrink-0 text-warning" />
            <div className="min-w-0">
              <p className="break-words font-medium">{nextEvent.name ?? "Unnamed event"}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {nextEvent.minutesFromNow === null
                  ? "Time unavailable"
                  : minutesLabel(nextEvent.minutesFromNow)}
                {nextEvent.actual ? ` · Actual ${nextEvent.actual}` : " · Actual unavailable"}
              </p>
            </div>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">No calendar item is currently available.</p>
        )}
      </div>

      <div className="mt-auto border-t border-border pt-4 text-xs leading-5 text-muted-foreground">
        <div className="mb-2 flex items-center gap-2 text-foreground">
          <CircleCheck className="size-4 text-bull" />
          <span>Research and analysis only</span>
        </div>
        PAXG/USDT is a gold-backed token proxy, not spot XAUUSD. No orders are executed.
      </div>
    </aside>
  );
}

function ContextRow({ label, value, icon }: { label: string; value: string; icon?: ReactNode }) {
  return (
    <div className="flex min-w-0 items-center justify-between gap-3 border-b border-border/60 py-2 last:border-b-0">
      <span className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
        {icon}
        <span>{label}</span>
      </span>
      <span className="min-w-0 break-words text-right text-xs font-medium">{value}</span>
    </div>
  );
}

function capitalize(value: string): string {
  return value.length > 0
    ? `${value[0]?.toUpperCase() ?? ""}${value.slice(1).replaceAll("_", " ")}`
    : "Unavailable";
}

function formatIst(utc: string): string {
  const date = new Date(utc);
  if (!Number.isFinite(date.getTime())) return "time unavailable";
  return `${new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" }).format(date)} IST`;
}

function minutesLabel(minutes: number): string {
  if (minutes < 0) return `${Math.abs(minutes)} min ago`;
  if (minutes === 0) return "Now";
  return `In ${minutes} min`;
}

export function NatashaLauncher() {
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-40 sm:bottom-6 sm:right-6">
      <Link
        to="/natasha"
        aria-label="Open Natasha assistant"
        title="Open Natasha assistant"
        className="group pointer-events-auto relative grid size-[4.5rem] place-items-center rounded-full border border-border bg-card shadow-lg transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <NatashaAvatar size="small" expression="IDLE" className="w-14" />
        <span
          className="absolute right-1 top-1 size-2.5 rounded-full bg-muted-foreground ring-2 ring-background"
          aria-hidden="true"
        />
      </Link>
    </div>
  );
}
