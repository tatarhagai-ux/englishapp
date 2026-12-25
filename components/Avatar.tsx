const TINTS = ["#b5a2ff", "#9dbdff", "#dda6f2", "#8ecfe6", "#c8b9f7", "#a9b4f5"];

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

/** An initial on its own stable color, always from the cool side (his own color is the warm one), so each character is recognizable without stock photos. */
export function Avatar({ name, size = 40, seed }: { name: string; size?: number; seed?: string }) {
  return (
    <span
      aria-hidden
      className="grid shrink-0 place-items-center rounded-full font-semibold text-[#1d1430]"
      style={{ width: size, height: size, fontSize: size * 0.42, background: TINTS[hash(seed ?? name) % TINTS.length] }}
    >
      {name.charAt(0)}
    </span>
  );
}
