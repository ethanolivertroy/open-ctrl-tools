/**
 * Bidirectional embedding, override, and isolate controls (U+202A to U+202E,
 * U+2066 to U+2069). They can make a label display in an order other than the
 * one it is stored in, so a box could appear to say something it does not.
 */
const BIDI_CONTROLS = /[\u202A-\u202E\u2066-\u2069]/g;

export function stripBidiControls(text: string): string {
  return text.replace(BIDI_CONTROLS, "");
}

/** Returns `value` with bidi controls removed from every string inside it. */
export function stripBidiControlsDeep(value: unknown): unknown {
  if (typeof value === "string") return stripBidiControls(value);
  if (Array.isArray(value)) return value.map(stripBidiControlsDeep);
  if (
    value !== null &&
    typeof value === "object" &&
    Object.getPrototypeOf(value) === Object.prototype
  ) {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [
        stripBidiControls(key),
        stripBidiControlsDeep(entry),
      ]),
    );
  }
  return value;
}
