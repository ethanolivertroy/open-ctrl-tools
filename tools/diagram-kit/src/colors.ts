/** Eraser's color names, mapped to a palette that reads well on white. */
export const NAMED_COLORS: Record<string, string> = {
  black: "#232F3E",
  blue: "#3F72B8",
  brown: "#8A5A12",
  cyan: "#1B8A8F",
  gray: "#6B7280",
  green: "#2E8B57",
  grey: "#6B7280",
  indigo: "#4F46E5",
  orange: "#D97706",
  pink: "#D63384",
  purple: "#6F55B0",
  red: "#D13212",
  teal: "#1B8A8F",
  white: "#FFFFFF",
  yellow: "#B59000",
};

/** Hex codes pass through (upper-cased); Eraser color names map to the palette; anything else is unknown. */
export function resolveColor(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim().replace(/^"|"$/g, "");
  if (/^#[0-9a-f]{3,8}$/i.test(trimmed)) return trimmed.toUpperCase();
  return NAMED_COLORS[trimmed.toLowerCase()];
}

/** Mixes a hex color with white. `amount` is the share of white. */
export function tint(hex: string, amount: number): string {
  const expanded = hex.length === 4 ? `#${[...hex.slice(1)].map((c) => c + c).join("")}` : hex;
  const match = /^#([0-9a-f]{6})$/i.exec(expanded);
  if (!match) return hex;
  const value = Number.parseInt(match[1]!, 16);
  const channels = [(value >> 16) & 255, (value >> 8) & 255, value & 255].map((channel) =>
    Math.round(channel + (255 - channel) * amount),
  );
  return `#${channels
    .map((channel) => channel.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase()}`;
}
