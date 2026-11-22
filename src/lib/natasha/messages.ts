import { safeValidateUIMessages, type UIMessage } from "ai";

export async function validateNatashaMessages(value: unknown): Promise<UIMessage[] | null> {
  if (!Array.isArray(value)) return null;
  if (value.length === 0) return [];

  const validated = await safeValidateUIMessages<UIMessage>({ messages: value as UIMessage[] });
  return validated.success ? validated.data : null;
}
