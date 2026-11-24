import { createFileRoute, redirect } from "@tanstack/react-router";

/** Password resets now use a one-time Gmail code on the sign-in page; old links land here. */
export const Route = createFileRoute("/reset-password")({
  head: () => ({
    meta: [
      { title: "VICTOR-X Reset Password" },
      { name: "description", content: "Reset your VICTOR-X password with a one-time code sent to your registered Gmail." },
      { property: "og:title", content: "VICTOR-X Reset Password" },
      { property: "og:description", content: "Password resets use a one-time Gmail code on the VICTOR-X sign-in page." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  beforeLoad: () => {
    throw redirect({ to: "/auth", replace: true });
  },
});
