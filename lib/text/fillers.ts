/**
 * "Um, I must, uh, go." → "I must, go." The conversation keeps his hesitations (the tutor
 * and the report can use them), but a drill compares words, and "um" isn't a wrong word.
 */
export function dropFillers(text: string): string {
  const out = text
    .replace(/(^|[\s,.])(?:u+m+|u+h+|e+r+m+|h+m+|mm+)(?=[\s,.!?]|$)[,.]?/gi, "$1")
    .replace(/\s+([,.!?])/g, "$1")
    .replace(/,\s*,/g, ",")
    .replace(/^[\s,.]+/, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  return out ? out[0].toUpperCase() + out.slice(1) : out;
}
