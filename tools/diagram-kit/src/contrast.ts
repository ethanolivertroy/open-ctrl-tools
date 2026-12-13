import { resolveColor } from "./colors.js";
import type { DiagramElement } from "./schema.js";

/** WCAG 2.1 minimum for graphical objects and the boundaries of shapes (SC 1.4.11). */
export const GRAPHIC_CONTRAST = 3;

/**
 * WCAG 2.1 minimum for text (SC 1.4.3): 4.5:1, or 3:1 for large text, which is
 * 18pt (24px), or 14pt (about 18.7px) when bold.
 */
export function textContrastMinimum(fontSize: number, fontWeight: number): number {
  const points = fontSize * 0.75;
  return points >= 18 || (points >= 14 && fontWeight >= 700) ? 3 : 4.5;
}

/**
 * Upper-case #RRGGBB for an opaque hex code or an Eraser color name. Transparent,
 * translucent, and unknown values give undefined, since nothing solid is painted.
 */
export function opaqueHex(value: string | undefined): string | undefined {
  const resolved = resolveColor(value);
  if (!resolved) return undefined;
  const digits = resolved.slice(1);
  switch (digits.length) {
    case 3:
      return `#${[...digits].map((c) => c + c).join("")}`;
    case 4:
      return digits.endsWith("F") ? `#${[...digits.slice(0, 3)].map((c) => c + c).join("")}` : undefined;
    case 6:
      return resolved;
    case 8:
      return digits.endsWith("FF") ? `#${digits.slice(0, 6)}` : undefined;
    default:
      return undefined;
  }
}

type Rgb = [number, number, number];

function toLinear(hex: string): Rgb {
  return [1, 3, 5].map((i) => {
    const channel = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
}

function luminanceOf([r, g, b]: Rgb): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG relative luminance of an #RRGGBB color, 0 for black to 1 for white. */
export function relativeLuminance(hex: string): number {
  return luminanceOf(toLinear(hex));
}

/** WCAG contrast ratio of two #RRGGBB colors, from 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const [light, dark] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (light! + 0.05) / (dark! + 0.05);
}

/** Of `candidates`, the one that contrasts most with `backdrop`. */
export function mostContrasting(backdrop: string, candidates: readonly string[]): string {
  let best = candidates[0]!;
  for (const candidate of candidates)
    if (contrastRatio(candidate, backdrop) > contrastRatio(best, backdrop)) best = candidate;
  return best;
}

export const VISIONS = ["normal", "protanopia", "deuteranopia", "tritanopia"] as const;
export type Vision = (typeof VISIONS)[number];

/** Machado, Oliveira and Fernandes (2009) matrices at full severity, applied to linear RGB. */
const DEFICIENCY: Record<Exclude<Vision, "normal">, readonly Rgb[]> = {
  protanopia: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deuteranopia: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
  tritanopia: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039],
  ],
};

function simulate(linear: Rgb, vision: Vision): Rgb {
  if (vision === "normal") return linear;
  return DEFICIENCY[vision].map((row) =>
    Math.min(1, Math.max(0, row[0] * linear[0] + row[1] * linear[1] + row[2] * linear[2])),
  ) as Rgb;
}

function toLab([r, g, b]: Rgb): Rgb {
  const f = (t: number): number => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

/** CIE76 color difference between two #RRGGBB colors as a person with `vision` sees them. */
export function deltaE(a: string, b: string, vision: Vision = "normal"): number {
  const [x, y] = [a, b].map((hex) => toLab(simulate(toLinear(hex), vision)));
  return Math.hypot(x![0] - y![0], x![1] - y![1], x![2] - y![2]);
}

/** The smallest CIE76 difference between two colors across normal vision and the three dichromacies. */
export function leastDeltaE(a: string, b: string): { value: number; vision: Vision } {
  let least = { value: Number.POSITIVE_INFINITY, vision: "normal" as Vision };
  for (const vision of VISIONS) {
    const value = deltaE(a, b, vision);
    if (value < least.value) least = { value, vision };
  }
  return least;
}

/** The first opaque fill among the element's containers, else the page. */
export function backdropOf(
  element: DiagramElement,
  byId: ReadonlyMap<string, DiagramElement>,
  page: string,
): string {
  const seen = new Set<string>();
  let containerId = element.tag === "Relationship" ? undefined : element.containerId;
  while (containerId && !seen.has(containerId)) {
    seen.add(containerId);
    const container = byId.get(containerId);
    if (!container || container.tag === "Relationship") break;
    const fill =
      container.tag === "Group" || container.tag === "Shape" ? opaqueHex(container.bgColor) : undefined;
    if (fill) return fill;
    containerId = container.containerId;
  }
  return page;
}

/** The opaque color the element's own text is painted on. */
export function textBackdrop(
  element: DiagramElement,
  byId: ReadonlyMap<string, DiagramElement>,
  page: string,
): string {
  const behind = (): string => backdropOf(element, byId, page);
  switch (element.tag) {
    case "Shape":
      return element.textPosition === "below" ? behind() : (opaqueHex(element.bgColor) ?? behind());
    case "Textbox":
      return opaqueHex(element.bgColor) ?? behind();
    case "Group":
      if (element.titleStyle === "tab")
        return element.titleBgColor === undefined ? page : (opaqueHex(element.titleBgColor) ?? behind());
      if (element.titleStyle === "lane")
        return opaqueHex(element.titleBgColor ?? element.bgColor) ?? behind();
      return opaqueHex(element.bgColor) ?? behind();
    case "Icon":
      return behind();
    case "Divider":
    case "Relationship":
      // Their labels sit on a chip painted in the page color.
      return page;
    default: {
      const exhaustive: never = element;
      throw new Error(`unknown element ${JSON.stringify(exhaustive)}`);
    }
  }
}

/** Formats a contrast ratio the way WCAG states them, such as 2.66:1. */
export function formatRatio(ratio: number): string {
  return `${(Math.floor(ratio * 100) / 100).toFixed(2)}:1`;
}
