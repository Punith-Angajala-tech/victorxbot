export const AVATAR_EXPRESSIONS = [
  "IDLE",
  "HAPPY",
  "THINKING",
  "CURIOUS",
  "SURPRISED",
  "CONFIDENT",
  "EXPLAINING",
  "LISTENING",
  "CONCERNED",
  "ERROR",
  "SUCCESS",
  "SLEEPING",
] as const;

export type AvatarExpression = (typeof AVATAR_EXPRESSIONS)[number];

export type AvatarExpressionEvent =
  | "assistant_opened"
  | "question_sent"
  | "query_started"
  | "response_started"
  | "user_returned"
  | "analysis_completed"
  | "assistant_ready"
  | "surprise_detected"
  | "market_warning"
  | "validation_failed"
  | "missing_information"
  | "backend_error"
  | "cursor_entered"
  | "cursor_left"
  | "idle_timeout"
  | "interaction_finished"
  | "conversation_ended";

export interface AvatarExpressionState {
  expression: AvatarExpression;
  priority: number;
  enteredAtMs: number;
  expiresAtMs: number | null;
  resumeExpression: AvatarExpression;
  resumePriority: number;
}

interface ExpressionRule {
  expression: AvatarExpression;
  priority: number;
  durationMs: number | null;
}

const EXPRESSION_RULES: Record<AvatarExpressionEvent, ExpressionRule> = {
  assistant_opened: { expression: "HAPPY", priority: 3, durationMs: 1_200 },
  question_sent: { expression: "LISTENING", priority: 5, durationMs: null },
  query_started: { expression: "THINKING", priority: 6, durationMs: null },
  response_started: { expression: "EXPLAINING", priority: 7, durationMs: null },
  user_returned: { expression: "HAPPY", priority: 4, durationMs: 1_400 },
  analysis_completed: { expression: "SUCCESS", priority: 7, durationMs: 1_800 },
  assistant_ready: { expression: "CONFIDENT", priority: 3, durationMs: 1_200 },
  surprise_detected: { expression: "SURPRISED", priority: 4, durationMs: 1_000 },
  market_warning: { expression: "CONCERNED", priority: 9, durationMs: 2_600 },
  validation_failed: { expression: "CONCERNED", priority: 9, durationMs: 2_600 },
  missing_information: { expression: "THINKING", priority: 8, durationMs: 1_800 },
  backend_error: { expression: "ERROR", priority: 10, durationMs: 2_600 },
  cursor_entered: { expression: "CURIOUS", priority: 2, durationMs: 900 },
  cursor_left: { expression: "IDLE", priority: 1, durationMs: null },
  idle_timeout: { expression: "SLEEPING", priority: 1, durationMs: null },
  interaction_finished: { expression: "IDLE", priority: 0, durationMs: null },
  conversation_ended: { expression: "IDLE", priority: 0, durationMs: null },
};

const SYSTEM_ALERT_PRIORITY = 9;

export function createAvatarExpressionState(nowMs = 0): AvatarExpressionState {
  return {
    expression: "IDLE",
    priority: 0,
    enteredAtMs: nowMs,
    expiresAtMs: null,
    resumeExpression: "IDLE",
    resumePriority: 0,
  };
}

export function settleAvatarExpression(
  state: AvatarExpressionState,
  nowMs: number,
): AvatarExpressionState {
  if (state.expiresAtMs === null || nowMs < state.expiresAtMs) return state;
  return {
    expression: state.resumeExpression,
    priority: state.resumePriority,
    enteredAtMs: nowMs,
    expiresAtMs: null,
    resumeExpression: state.resumeExpression,
    resumePriority: state.resumePriority,
  };
}

export function transitionAvatarExpression(
  state: AvatarExpressionState,
  event: AvatarExpressionEvent,
  nowMs: number,
): AvatarExpressionState {
  const current = settleAvatarExpression(state, nowMs);
  const rule = EXPRESSION_RULES[event];

  if (event === "interaction_finished" || event === "conversation_ended") {
    if (current.priority >= SYSTEM_ALERT_PRIORITY) return current;
  } else if (
    rule.priority < current.priority &&
    !(event === "cursor_left" && current.priority <= 2)
  ) {
    return current;
  }

  const expiresAtMs = rule.durationMs === null ? null : nowMs + rule.durationMs;
  return {
    expression: rule.expression,
    priority: rule.priority,
    enteredAtMs: nowMs,
    expiresAtMs,
    resumeExpression: expiresAtMs === null ? rule.expression : current.expression,
    resumePriority: expiresAtMs === null ? rule.priority : current.priority,
  };
}

export interface AvatarPointerBounds {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface AvatarGaze {
  x: number;
  y: number;
}

function clampUnit(value: number): number {
  return Math.max(-1, Math.min(1, value));
}

export function normalizeAvatarPointer(
  clientX: number,
  clientY: number,
  bounds: AvatarPointerBounds,
): AvatarGaze {
  if (
    !Number.isFinite(clientX) ||
    !Number.isFinite(clientY) ||
    !Number.isFinite(bounds.width) ||
    !Number.isFinite(bounds.height) ||
    bounds.width <= 0 ||
    bounds.height <= 0
  ) {
    return { x: 0, y: 0 };
  }

  return {
    x: clampUnit(((clientX - bounds.left) / bounds.width) * 2 - 1),
    y: clampUnit(((clientY - bounds.top) / bounds.height) * 2 - 1),
  };
}

export function interpolateAvatarGaze(
  current: AvatarGaze,
  target: AvatarGaze,
  amount = 0.18,
): AvatarGaze {
  const factor = Math.max(0, Math.min(1, amount));
  const currentX = clampUnit(current.x);
  const currentY = clampUnit(current.y);
  const targetX = clampUnit(target.x);
  const targetY = clampUnit(target.y);

  return {
    x: clampUnit(currentX + (targetX - currentX) * factor),
    y: clampUnit(currentY + (targetY - currentY) * factor),
  };
}

export const AvatarExpressionEngine = {
  createState: createAvatarExpressionState,
  settle: settleAvatarExpression,
  transition: transitionAvatarExpression,
  normalizePointer: normalizeAvatarPointer,
  interpolateGaze: interpolateAvatarGaze,
} as const;
