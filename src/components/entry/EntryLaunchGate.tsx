import { useEffect, useState, type ReactNode } from "react";
import { useRouter, useRouterState } from "@tanstack/react-router";
import {
  hasEntryShownThisDocument,
  loadEntryPreferences,
  markEntryShownThisDocument,
  readEntryVisitState,
  shouldShowEntry,
} from "@/lib/entry/preferences";

export function EntryLaunchGate({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const [checkedPath, setCheckedPath] = useState<string | null>(null);

  useEffect(() => {
    if (pathname !== "/") {
      setCheckedPath(pathname);
      return;
    }

    const preferences = loadEntryPreferences();
    const visit = readEntryVisitState();
    const shouldOpen = shouldShowEntry(preferences.frequency, visit);
    if (shouldOpen && !hasEntryShownThisDocument()) {
      markEntryShownThisDocument();
      void router.navigate({ to: "/entry" });
      return;
    }
    setCheckedPath(pathname);
  }, [pathname, router]);

  if (pathname === "/" && checkedPath !== pathname) {
    return (
      <main
        className="grid min-h-dvh place-items-center bg-background text-foreground"
        aria-label="Loading VICTOR-X"
      >
        <div className="flex items-center gap-3 font-display text-sm font-semibold">
          <span className="size-2 rounded-full bg-primary motion-safe:animate-pulse" />
          VICTOR-X
        </div>
      </main>
    );
  }

  return children;
}
