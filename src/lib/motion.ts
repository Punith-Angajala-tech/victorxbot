/** MotionController tokens — one timing/easing vocabulary for the whole app. */
export const EASE = {
  out: [0.22, 1, 0.36, 1] as [number, number, number, number],
  inOut: [0.65, 0, 0.35, 1] as [number, number, number, number],
};

export const DURATION = { fast: 0.16, base: 0.26, slow: 0.42 };

export const SPRING = {
  /** Dynamic Island — physically plausible, little overshoot. */
  island: { type: "spring" as const, stiffness: 420, damping: 34, mass: 0.9 },
  soft: { type: "spring" as const, stiffness: 260, damping: 28 },
  snappy: { type: "spring" as const, stiffness: 520, damping: 36 },
};

export const fadeUp = {
  initial: { opacity: 0, y: 10, filter: "blur(4px)" },
  animate: { opacity: 1, y: 0, filter: "blur(0px)" },
  exit: { opacity: 0, y: -8, filter: "blur(4px)" },
  transition: { duration: DURATION.base, ease: EASE.out },
};

/** A single, restrained horizontal nudge for errors (no long shaking). */
export const errorNudge = { x: [0, -6, 5, -3, 0], transition: { duration: 0.34, ease: EASE.out } };
