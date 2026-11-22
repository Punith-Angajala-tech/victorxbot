import { createFileRoute } from "@tanstack/react-router";
import { EntryExperience } from "@/components/entry/EntryExperience";

export const Route = createFileRoute("/entry")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "VICTOR-X | Cinematic Entry" },
      {
        name: "description",
        content:
          "A cinematic introduction to VICTOR-X, the XAUUSD research and signal analysis platform.",
      },
      { property: "og:title", content: "VICTOR-X | Cinematic Entry" },
      {
        property: "og:description",
        content: "Enter the VICTOR-X XAUUSD research and signal analysis platform.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: EntryExperience,
});
