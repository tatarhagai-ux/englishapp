const TINTS = ["#4a6fe0", "#2f7f79", "#a0603f", "#7a5aa8", "#4b7a45", "#a34b66"];

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

/** An initial on a quiet, stable color, so each character is recognizable without stock photos. */
export function Avatar({ name, size = 40, seed }: { name: string; size?: number; seed?: string }) {
  return (
    <span
      aria-hidden
      className="grid shrink-0 place-items-center rounded-full font-semibold text-white"
      style={{ width: size, height: size, fontSize: size * 0.42, background: TINTS[hash(seed ?? name) % TINTS.length] }}
    >
      {name.charAt(0)}
    </span>
  );
}
