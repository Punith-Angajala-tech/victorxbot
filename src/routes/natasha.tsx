import { createFileRoute } from "@tanstack/react-router";
import { NatashaAssistant } from "@/components/vx/NatashaAssistant";

export const Route = createFileRoute("/natasha")({
  head: () => ({
    meta: [
      { title: "Natasha — VICTOR-X Assistant" },
      {
        name: "description",
        content:
          "A private VICTOR-X research conversation grounded in validated market, signal, economic, and validation context.",
      },
      { property: "og:title", content: "Natasha — VICTOR-X Assistant" },
      {
        property: "og:description",
        content:
          "Ask Natasha about VICTOR-X analysis with clear disclosure of missing, stale, simulated, and proxy data.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: NatashaAssistant,
});
