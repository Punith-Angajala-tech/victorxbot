import { useRef, type ClipboardEvent, type KeyboardEvent } from "react";
import { cn } from "@/lib/utils";

/** Individual digit inputs with auto-advance, paste and backspace navigation. */
export function OtpInput({
  length,
  value,
  onChange,
  disabled,
  invalid,
  onComplete,
}: {
  length: number;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  invalid?: boolean;
  onComplete?: (value: string) => void;
}) {
  const refs = useRef<Array<HTMLInputElement | null>>([]);
  const digits = Array.from({ length }, (_, i) => value[i] ?? "");

  const focus = (index: number) => refs.current[Math.max(0, Math.min(length - 1, index))]?.focus();

  const setAt = (index: number, digit: string) => {
    const next = digits.slice();
    next[index] = digit;
    const joined = next.join("").replace(/\D/g, "").slice(0, length);
    onChange(joined);
    if (joined.length === length && onComplete) onComplete(joined);
  };

  const handleInput = (index: number, raw: string) => {
    const clean = raw.replace(/\D/g, "");
    if (!clean) return;
    if (clean.length > 1) {
      const joined = (value.slice(0, index) + clean).slice(0, length);
      onChange(joined);
      focus(joined.length);
      if (joined.length === length && onComplete) onComplete(joined);
      return;
    }
    setAt(index, clean);
    focus(index + 1);
  };

  const handleKey = (index: number, event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Backspace") {
      event.preventDefault();
      if (digits[index]) {
        onChange((value.slice(0, index) + value.slice(index + 1)).slice(0, length));
      } else if (index > 0) {
        onChange(value.slice(0, index - 1) + value.slice(index));
        focus(index - 1);
      }
    } else if (event.key === "ArrowLeft") {
      focus(index - 1);
    } else if (event.key === "ArrowRight") {
      focus(index + 1);
    }
  };

  const handlePaste = (event: ClipboardEvent<HTMLInputElement>) => {
    event.preventDefault();
    const pasted = event.clipboardData.getData("text").replace(/\D/g, "").slice(0, length);
    if (!pasted) return;
    onChange(pasted);
    focus(pasted.length);
    if (pasted.length === length && onComplete) onComplete(pasted);
  };

  return (
    <div className="flex justify-center gap-2" role="group" aria-label={`${length}-digit verification code`}>
      {digits.map((digit, index) => (
        <input
          key={index}
          ref={(node) => {
            refs.current[index] = node;
          }}
          value={digit}
          disabled={disabled}
          inputMode="numeric"
          autoComplete={index === 0 ? "one-time-code" : "off"}
          maxLength={length}
          aria-label={`Digit ${index + 1}`}
          aria-invalid={invalid || undefined}
          onChange={(event) => handleInput(index, event.target.value)}
          onKeyDown={(event) => handleKey(index, event)}
          onPaste={handlePaste}
          onFocus={(event) => event.target.select()}
          className={cn(
            "num size-12 rounded-xl border bg-background text-center font-mono text-xl font-semibold outline-none transition-[border-color,box-shadow,transform] duration-150 sm:size-13",
            "focus:border-primary focus:shadow-[0_0_0_3px_var(--ring)] focus:-translate-y-0.5",
            digit ? "border-foreground/30" : "border-border",
            invalid && "border-destructive",
          )}
        />
      ))}
    </div>
  );
}
