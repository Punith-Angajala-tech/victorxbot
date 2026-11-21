import { describe, expect, it } from "vitest";
import {
  AVATAR_EXPRESSIONS,
  createAvatarExpressionState,
  interpolateAvatarGaze,
  normalizeAvatarPointer,
  settleAvatarExpression,
  transitionAvatarExpression,
} from "../natasha/expression-engine";
import { buildNatashaContext } from "../natasha/context";

describe("Natasha avatar expression engine", () => {
  it("supports every requested expression state", () => {
    expect(AVATAR_EXPRESSIONS).toEqual([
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
    ]);
  });

  it("does not let cursor reactions replace a higher-priority warning", () => {
    const warning = transitionAvatarExpression(
      createAvatarExpressionState(100),
      "market_warning",
      100,
    );
    const afterCursor = transitionAvatarExpression(warning, "cursor_entered", 200);

    expect(afterCursor.expression).toBe("CONCERNED");
    expect(afterCursor.expiresAtMs).toBe(2_700);
  });

  it("settles a warning back to its previous conversation expression", () => {
    const thinking = transitionAvatarExpression(createAvatarExpressionState(0), "query_started", 0);
    const warning = transitionAvatarExpression(thinking, "validation_failed", 100);

    expect(settleAvatarExpression(warning, 2_700).expression).toBe("THINKING");
  });

  it("maps ready and surprise events to their dedicated expressions", () => {
    const confident = transitionAvatarExpression(
      createAvatarExpressionState(0),
      "assistant_ready",
      0,
    );
    const surprised = transitionAvatarExpression(
      createAvatarExpressionState(0),
      "surprise_detected",
      0,
    );

    expect(confident.expression).toBe("CONFIDENT");
    expect(surprised.expression).toBe("SURPRISED");
  });

  it("returns to idle when the pointer leaves after a cursor reaction", () => {
    const curious = transitionAvatarExpression(createAvatarExpressionState(0), "cursor_entered", 0);

    expect(transitionAvatarExpression(curious, "cursor_left", 100).expression).toBe("IDLE");
  });

  it("bounds pointer coordinates to the avatar area", () => {
    expect(
      normalizeAvatarPointer(150, 70, { left: 100, top: 20, width: 100, height: 100 }),
    ).toEqual({ x: 0, y: 0 });
    expect(
      normalizeAvatarPointer(400, -50, { left: 100, top: 20, width: 100, height: 100 }),
    ).toEqual({ x: 1, y: -1 });
    expect(normalizeAvatarPointer(150, 70, { left: 100, top: 20, width: 0, height: 100 })).toEqual({
      x: 0,
      y: 0,
    });
  });

  it("smoothly interpolates gaze while keeping it bounded", () => {
    expect(interpolateAvatarGaze({ x: 0, y: 0 }, { x: 1, y: -1 }, 0.25)).toEqual({
      x: 0.25,
      y: -0.25,
    });
    expect(interpolateAvatarGaze({ x: 0, y: 0 }, { x: 3, y: -3 }, 2)).toEqual({ x: 1, y: -1 });
  });

  it("labels missing dashboard values instead of inventing a market snapshot", () => {
    const context = buildNatashaContext({
      nowMs: null,
      feed: null,
      analysis: null,
      intelligence: null,
      research: null,
      signals: [],
      signalHistoryReady: false,
      scheduler: null,
      validationReports: null,
    });

    expect(context.marketData.status).toBe("unavailable");
    expect(context.marketData.quote.validatedReference).toBeNull();
    expect(context.analysis).toBeNull();
    expect(context.economics.calendar.status).toBe("unavailable");
    expect(context.research.influencesDecision).toBe(false);
    expect(context.validation.calibration).toBe("unavailable");
  });
});
