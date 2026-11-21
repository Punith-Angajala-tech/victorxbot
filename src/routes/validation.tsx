import { createFileRoute } from "@tanstack/react-router";
import { ValidationWorkspace } from "@/components/validation/ValidationWorkspace";

export const Route = createFileRoute("/validation")({
  head: () => ({
    meta: [
      { title: "VICTOR-X Validation — Mathematical & Signal Quality Audit" },
      { name: "description", content: "Independent indicator, market-data, confluence and statistical evidence checks for VICTOR-X gold research. Scores are not probabilities or trade instructions." },
      { property: "og:title", content: "VICTOR-X Independent Validation" },
      { property: "og:description", content: "Audit indicator calculations, market-data integrity and signal-quality evidence with traceable local reports." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ValidationRoute,
});

function ValidationRoute() {
  return <ValidationWorkspace />;
}