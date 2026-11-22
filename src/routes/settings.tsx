import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { AppShell } from "@/components/vx/AppShell";
import { EntrySettingsPanel } from "@/components/entry/EntrySettingsPanel";

export const Route = createFileRoute("/settings")({
  head: () => ({
    meta: [
      { title: "VICTOR-X | Settings" },
      {
        name: "description",
        content:
          "Manage VICTOR-X cinematic launch frequency, motion, sound and graphics preferences.",
      },
      { property: "og:title", content: "VICTOR-X | Settings" },
      {
        property: "og:description",
        content: "Set local preferences for the VICTOR-X introduction and graphics quality.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: SettingsPage,
});

function SettingsPage() {
  const navigate = useNavigate();
  return (
    <AppShell>
      <main className="mx-auto max-w-[1000px] px-4 py-8 lg:px-8">
        <header className="mb-8 border-b border-border pb-6">
          <p className="eyebrow">Preferences</p>
          <h1 className="mt-2 font-display text-2xl font-semibold">Settings</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Local controls for the VICTOR-X launch experience.
          </p>
        </header>
        <EntrySettingsPanel onReplay={() => void navigate({ to: "/entry" })} />
      </main>
    </AppShell>
  );
}
