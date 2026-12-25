import clsx from "clsx";

export interface WaveBar {
  /** 0 to 1. */
  level: number;
  who?: "me" | "them";
  /** Filled at full strength (today); the rest are a little quieter. */
  strong?: boolean;
}

/** A sound wave drawn from real numbers: days he spoke, or the turns of one conversation. */
export function VoiceWave({
  bars,
  label,
  height = 48,
  className,
}: {
  bars: WaveBar[];
  label: string;
  height?: number;
  className?: string;
}) {
  return (
    <div
      role="img"
      aria-label={label}
      className={clsx("flex items-center justify-center gap-1", className)}
      style={{ height }}
    >
      {bars.map((b, i) => (
        <span
          key={i}
          className={clsx(
            "max-w-2.5 flex-1 rounded-full",
            b.who === "them" ? "bg-accent-2" : b.who === "me" ? "bg-accent" : "bg-on-accent",
            b.strong === false && "opacity-55",
          )}
          style={{ height: Math.max(5, Math.min(1, b.level) * height) }}
        />
      ))}
    </div>
  );
}
