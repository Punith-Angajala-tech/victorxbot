import type { ReactNode } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { useRouterState } from "@tanstack/react-router";
import { DynamicIsland } from "@/components/vx/DynamicIsland";
import { DURATION, EASE } from "@/lib/motion";

/** Page-level motion: a short fade/rise on navigation, plus the global Dynamic Island. */
export function RouteTransition({ children }: { children: ReactNode }) {
  const path = useRouterState({ select: (r) => r.location.pathname });
  const reduceMotion = useReducedMotion();
  return (
    <>
      {path !== "/entry" && <DynamicIsland />}
      <motion.div
        key={path}
        initial={reduceMotion ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: DURATION.slow, ease: EASE.out }}
      >
        {children}
      </motion.div>
    </>
  );
}
