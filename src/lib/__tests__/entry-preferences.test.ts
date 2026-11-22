import { describe, expect, it } from "vitest";
import {
  DEFAULT_ENTRY_PREFERENCES,
  normalizeEntryPreferences,
  parseEntryPreferences,
  shouldShowEntry,
} from "../entry/preferences";

describe("cinematic entry preferences", () => {
  it("defaults to first visit with sound disabled and automatic quality", () => {
    expect(DEFAULT_ENTRY_PREFERENCES).toEqual({
      version: 1,
      frequency: "first-visit",
      graphics: "auto",
      motion: "system",
      soundEnabled: false,
    });
    expect(
      shouldShowEntry(DEFAULT_ENTRY_PREFERENCES.frequency, {
        seenThisDocument: false,
        seenThisSession: false,
        firstVisitComplete: false,
      }),
    ).toBe(true);
  });

  it("supports each launch frequency without repeating within its defined scope", () => {
    expect(
      shouldShowEntry("every-launch", {
        seenThisDocument: true,
        seenThisSession: true,
        firstVisitComplete: true,
      }),
    ).toBe(false);
    expect(
      shouldShowEntry("session", {
        seenThisDocument: false,
        seenThisSession: true,
        firstVisitComplete: false,
      }),
    ).toBe(false);
    expect(
      shouldShowEntry("session", {
        seenThisDocument: true,
        seenThisSession: false,
        firstVisitComplete: false,
      }),
    ).toBe(false);
    expect(
      shouldShowEntry("first-visit", {
        seenThisDocument: false,
        seenThisSession: false,
        firstVisitComplete: true,
      }),
    ).toBe(false);
    expect(
      shouldShowEntry("first-visit", {
        seenThisDocument: true,
        seenThisSession: false,
        firstVisitComplete: false,
      }),
    ).toBe(false);
    expect(
      shouldShowEntry("never", {
        seenThisDocument: false,
        seenThisSession: false,
        firstVisitComplete: false,
      }),
    ).toBe(false);
  });

  it("normalizes stale, invalid, and malformed settings safely", () => {
    expect(
      normalizeEntryPreferences({
        version: 7,
        frequency: "immediate",
        graphics: "unlimited",
        motion: "cinematic",
        soundEnabled: "yes",
      }),
    ).toEqual(DEFAULT_ENTRY_PREFERENCES);
    expect(parseEntryPreferences("not-json")).toEqual(DEFAULT_ENTRY_PREFERENCES);
    expect(parseEntryPreferences(null)).toEqual(DEFAULT_ENTRY_PREFERENCES);
  });
});
