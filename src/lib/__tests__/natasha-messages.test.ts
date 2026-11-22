import { describe, expect, it } from "vitest";
import { validateNatashaMessages } from "../natasha/messages";

describe("Natasha conversation validation", () => {
  it("accepts a new empty conversation", async () => {
    await expect(validateNatashaMessages([])).resolves.toEqual([]);
  });

  it("keeps valid saved UI messages", async () => {
    const messages = [
      { id: "user-1", role: "user", parts: [{ type: "text", text: "Hello Natasha." }] },
    ];

    await expect(validateNatashaMessages(messages)).resolves.toEqual(messages);
  });

  it("rejects malformed saved messages and non-array values", async () => {
    await expect(
      validateNatashaMessages([{ id: 1, role: "assistant", parts: [] }]),
    ).resolves.toBeNull();
    await expect(validateNatashaMessages({ messages: [] })).resolves.toBeNull();
  });
});
