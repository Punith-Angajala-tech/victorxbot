import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/natasha")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { getNatashaConversation } = await import("@/lib/natasha/chat.server");
        return getNatashaConversation(request);
      },
      POST: async ({ request }) => {
        const { postNatashaConversation } = await import("@/lib/natasha/chat.server");
        return postNatashaConversation(request);
      },
    },
  },
});
