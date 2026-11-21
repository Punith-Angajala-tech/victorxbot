import { describe, expect, it } from "vitest";
import { getMarketHours, getPrimarySession } from "../session";

const utc = (s: string) => Date.parse(s);

describe("primary session 7:00 PM – 10:00 PM IST", () => {
  it("before 7 PM IST counts down to today's start (17:02 IST → 1h58m)", () => {
    const s = getPrimarySession(utc("2026-11-21T11:32:00Z"));
    expect(s.active).toBe(false);
    expect(s.start).toBe(utc("2026-11-21T13:30:00Z"));
    expect(s.msToStart).toBe(118 * 60 * 1000);
  });

  it("7:30 PM IST is inside the window and ends at 10 PM IST", () => {
    const s = getPrimarySession(utc("2026-11-21T14:00:00Z"));
    expect(s.active).toBe(true);
    expect(s.end).toBe(utc("2026-11-21T16:30:00Z"));
  });

  it("after 10 PM IST the next window is tomorrow 7 PM IST", () => {
    const s = getPrimarySession(utc("2026-11-21T17:00:00Z"));
    expect(s.active).toBe(false);
    expect(s.start).toBe(utc("2026-11-22T13:30:00Z"));
  });
});

describe("indicative gold market hours", () => {
  it("is closed on Saturday", () => {
    expect(getMarketHours(utc("2026-11-21T11:32:00Z")).reason).toBe("weekend");
  });
  it("is open on a Tuesday afternoon UTC", () => {
    expect(getMarketHours(utc("2026-11-24T14:00:00Z")).open).toBe(true);
  });
});
