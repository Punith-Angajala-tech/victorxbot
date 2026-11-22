import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { cn } from "@/lib/utils";
import {
  interpolateAvatarGaze,
  normalizeAvatarPointer,
  type AvatarExpression,
} from "@/lib/natasha/expression-engine";

interface NatashaAvatarProps {
  expression?: AvatarExpression;
  size?: "small" | "medium" | "large";
  className?: string;
  onPointerEnter?: () => void;
  onPointerLeave?: () => void;
}

const EYE_SIZE: Record<AvatarExpression, number> = {
  IDLE: 8,
  HAPPY: 5,
  THINKING: 7,
  CURIOUS: 8,
  SURPRISED: 9,
  CONFIDENT: 7,
  EXPLAINING: 8,
  LISTENING: 8,
  CONCERNED: 7,
  ERROR: 7,
  SUCCESS: 5,
  SLEEPING: 1.2,
};

function mouthPath(expression: AvatarExpression): string {
  if (expression === "SURPRISED") return "M84 125 Q90 130 96 125 Q96 134 90 135 Q84 134 84 125";
  if (expression === "CONCERNED" || expression === "ERROR") return "M83 130 Q90 123 97 130";
  if (expression === "HAPPY" || expression === "SUCCESS") return "M81 124 Q90 139 99 124";
  return "M84 128 Q90 132 96 128";
}

function browPath(expression: AvatarExpression, left: boolean): string {
  if (expression === "THINKING") return left ? "M68 77 Q76 72 82 77" : "M98 75 Q105 70 112 74";
  if (expression === "CONCERNED" || expression === "ERROR")
    return left ? "M68 76 Q76 72 83 78" : "M97 78 Q105 72 112 76";
  if (expression === "SURPRISED") return left ? "M68 70 Q76 66 83 70" : "M97 70 Q105 66 112 70";
  return left ? "M68 77 Q76 73 83 77" : "M97 77 Q105 73 112 77";
}

export function NatashaAvatar({
  expression = "IDLE",
  size = "medium",
  className,
  onPointerEnter,
  onPointerLeave,
}: NatashaAvatarProps) {
  const [gaze, setGaze] = useState({ x: 0, y: 0 });
  const targetRef = useRef({ x: 0, y: 0 });
  const currentRef = useRef({ x: 0, y: 0 });
  const frameRef = useRef<number | null>(null);
  const reducedMotionRef = useRef(false);

  const animateGaze = useCallback(() => {
    currentRef.current = interpolateAvatarGaze(currentRef.current, targetRef.current, 0.22);
    setGaze(currentRef.current);
    const deltaX = Math.abs(currentRef.current.x - targetRef.current.x);
    const deltaY = Math.abs(currentRef.current.y - targetRef.current.y);
    if (deltaX > 0.01 || deltaY > 0.01) {
      frameRef.current = requestAnimationFrame(animateGaze);
    } else {
      frameRef.current = null;
    }
  }, []);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    reducedMotionRef.current = media.matches;
    const updatePreference = (event: MediaQueryListEvent) => {
      reducedMotionRef.current = event.matches;
      if (event.matches) {
        if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
        frameRef.current = null;
        targetRef.current = { x: 0, y: 0 };
        currentRef.current = { x: 0, y: 0 };
        setGaze({ x: 0, y: 0 });
      }
    };
    media.addEventListener("change", updatePreference);
    return () => {
      media.removeEventListener("change", updatePreference);
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    };
  }, []);

  const startGazeAnimation = useCallback(() => {
    if (reducedMotionRef.current) return;
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    frameRef.current = requestAnimationFrame(animateGaze);
  }, [animateGaze]);

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "touch" || reducedMotionRef.current) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    targetRef.current = normalizeAvatarPointer(event.clientX, event.clientY, bounds);
    startGazeAnimation();
  };

  const resetGaze = () => {
    targetRef.current = { x: 0, y: 0 };
    startGazeAnimation();
    onPointerLeave?.();
  };

  const scale = size === "small" ? "w-14" : size === "large" ? "w-48 sm:w-56" : "w-28 sm:w-32";
  const irisTransform = `translate(${gaze.x * 1.7} ${gaze.y * 1.4})`;

  return (
    <div
      role="img"
      aria-label={`Natasha avatar, ${expression.toLowerCase()} expression`}
      className={cn("relative aspect-square shrink-0 touch-manipulation", scale, className)}
      onPointerEnter={onPointerEnter}
      onPointerMove={handlePointerMove}
      onPointerLeave={resetGaze}
    >
      <svg
        viewBox="0 0 180 180"
        className="size-full motion-safe:animate-[natasha-breathe_5s_ease-in-out_infinite] motion-reduce:animate-none"
        aria-hidden="true"
      >
        <circle cx="90" cy="90" r="86" className="fill-primary/10" />
        <circle cx="90" cy="90" r="82" className="fill-none stroke-border" strokeWidth="1.5" />
        <g transform={`rotate(${gaze.x * 1.1} 90 95)`}>
          <path
            d="M39 83 Q34 36 89 26 Q145 32 142 89 L137 138 Q123 160 90 161 Q57 159 43 137Z"
            className="fill-primary"
          />
          <path
            d="M52 83 Q53 51 90 48 Q128 50 129 84 L123 120 Q117 141 90 143 Q64 141 57 120Z"
            className="fill-secondary"
          />
          <path d="M74 137 L74 153 Q91 165 106 153 L106 137" className="fill-secondary" />
          <path
            d="M51 146 Q65 135 77 137 Q89 149 101 137 Q116 135 129 146 L145 171 L35 171Z"
            className="fill-card stroke-border"
            strokeWidth="1.5"
          />
          <path
            d="M77 140 L90 153 L103 140"
            className="fill-none stroke-info"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M51 82 Q54 41 91 37 Q124 38 131 71 Q119 61 108 56 Q97 70 81 70 Q67 69 58 81 L54 101Z"
            className="fill-primary"
          />
          <path
            d="M56 69 Q62 41 89 36 Q116 36 126 63 Q110 57 100 48 Q82 64 56 69Z"
            className="fill-primary"
          />
          <path
            d="M46 92 Q41 104 50 108"
            className="fill-none stroke-primary"
            strokeWidth="5"
            strokeLinecap="round"
          />
          <path
            d="M133 92 Q139 104 130 108"
            className="fill-none stroke-primary"
            strokeWidth="5"
            strokeLinecap="round"
          />

          <path
            d={browPath(expression, true)}
            className="fill-none stroke-foreground/70"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <path
            d={browPath(expression, false)}
            className="fill-none stroke-foreground/70"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <ellipse
            cx="76"
            cy="91"
            rx="11"
            ry={EYE_SIZE[expression]}
            className="fill-foreground motion-safe:origin-center motion-safe:animate-[natasha-blink_6s_ease-in-out_infinite] motion-reduce:animate-none"
          />
          <ellipse
            cx="104"
            cy="91"
            rx="11"
            ry={EYE_SIZE[expression]}
            className="fill-foreground motion-safe:origin-center motion-safe:animate-[natasha-blink_6s_ease-in-out_infinite] motion-reduce:animate-none"
          />
          {expression !== "SLEEPING" && (
            <g transform={irisTransform}>
              <ellipse cx="76" cy="92" rx="5.4" ry="6.8" className="fill-info" />
              <ellipse cx="104" cy="92" rx="5.4" ry="6.8" className="fill-info" />
              <ellipse cx="77" cy="93" rx="2.4" ry="4.3" className="fill-background" />
              <ellipse cx="105" cy="93" rx="2.4" ry="4.3" className="fill-background" />
              <circle cx="78" cy="89" r="1.8" className="fill-foreground" />
              <circle cx="106" cy="89" r="1.8" className="fill-foreground" />
            </g>
          )}
          <path
            d="M90 97 Q87 107 91 108"
            className="fill-none stroke-foreground/50"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <path
            d={mouthPath(expression)}
            className="fill-none stroke-primary"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <circle cx="62" cy="108" r="4" className="fill-primary/20" />
          <circle cx="118" cy="108" r="4" className="fill-primary/20" />
        </g>
      </svg>
    </div>
  );
}
