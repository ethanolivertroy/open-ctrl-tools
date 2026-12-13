import { z } from "zod";

import { nearestMappableColor, nearestMappableFill, nearestMappableText } from "./brand.js";
import { DISPLAY_WIDTH, MIN_SHOWN_WIDE } from "./check.js";
import { resolveColor, tint } from "./colors.js";
import { slug } from "./eraserDsl.js";
import { lineHeight, measureText, wrapText } from "./fonts.js";
import { parseDiagram, type Diagram, type DiagramElement, type ShapeElement, type TextboxElement } from "./schema.js";

/**
 * Postmortem incident timeline.
 *
 * Responder lanes are the same swimlane groups the BPMN importer draws
 * (`titleStyle: "lane"`, a 40 px header strip, stacked top to bottom). Event
 * cards are sized with the same `measureText` / `wrapText` the sequence
 * layout uses for message labels. The time axis is the part neither layout
 * has: instants map onto that axis in the timeline's time zone, and a gap
 * longer than `breakAfter` collapses to a break instead of stretching the row.
 */

export const RESPONDER_LANES = [
  { id: "detection", label: "Detection" },
  { id: "triage", label: "Triage" },
  { id: "comms", label: "Comms" },
  { id: "mitigation", label: "Mitigation" },
  { id: "recovery", label: "Recovery" },
] as const;

export const MILESTONES = ["detected", "declared", "mitigated", "resolved"] as const;
export type MilestoneId = (typeof MILESTONES)[number];

export interface TimelineEvent {
  at: string;
  lane: string;
  label: string;
  milestone?: MilestoneId;
  actor?: string;
}

export interface TimelineDuration {
  label: string;
  from: string;
  to: string;
}

export interface IncidentTimeline {
  title: string;
  /** IANA zone the axis is labeled in. Naive timestamps are read in this zone. */
  timezone: string;
  severity?: string;
  /** When customer impact began. Time to detect is this instant to `detected`. */
  startedAt?: string;
  lanes: { id: string; label: string }[];
  milestones: Partial<Record<MilestoneId, string>>;
  events: TimelineEvent[];
  durations: TimelineDuration[];
  /** Gaps longer than this collapse to an axis break. Default 45 minutes. */
  breakAfterMs: number;
  notes: string[];
  origin: "timeline" | "slack" | "pagerduty";
}

export interface IncidentImportOptions {
  title?: string;
  /** IANA zone for a Slack or PagerDuty log. Defaults to UTC, and the axis says so. */
  timezone?: string;
  kind?: "timeline" | "slack" | "pagerduty";
}

const MILESTONE_SET = new Set<string>(MILESTONES);
const DEFAULT_BREAK_MS = 45 * 60 * 1000;
const CARD_WIDTH = 168;
const CARD_FONT = 12;
const STRIP = 40;
const LEFT = 32;
const LANE_COLORS = ["blue", "purple", "cyan", "orange", "green", "teal", "indigo"] as const;

const EventSchema = z.looseObject({
  at: z.string().min(1),
  lane: z.string().min(1),
  label: z.string().min(1),
  milestone: z.enum(MILESTONES).optional(),
  actor: z.string().min(1).optional(),
});

const TimelineSchema = z.looseObject({
  title: z.string().min(1),
  timezone: z.string().min(1),
  severity: z.string().min(1).optional(),
  startedAt: z.string().min(1).optional(),
  lanes: z
    .array(z.looseObject({ id: z.string().min(1), label: z.string().min(1).optional() }))
    .optional(),
  milestones: z
    .looseObject({
      detected: z.string().min(1).optional(),
      declared: z.string().min(1).optional(),
      mitigated: z.string().min(1).optional(),
      resolved: z.string().min(1).optional(),
    })
    .optional(),
  events: z.array(EventSchema).optional(),
  durations: z
    .array(
      z.looseObject({
        label: z.string().min(1),
        from: z.string().min(1),
        to: z.string().min(1),
      }),
    )
    .optional(),
  breakAfter: z.union([z.string().min(1), z.number()]).optional(),
});

interface WallTime {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const WITH_OFFSET =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const NAIVE = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/;

function assertZone(timeZone: string): void {
  let resolved = "";
  try {
    resolved = new Intl.DateTimeFormat("en-US", { timeZone }).resolvedOptions().timeZone ?? "";
  } catch {
    resolved = "";
  }
  if (!resolved) {
    throw new Error(
      `unknown time zone "${timeZone}". Use an IANA name such as America/Los_Angeles or UTC`,
    );
  }
  // Abbreviations such as PST and links such as US/Pacific resolve to a different id. The
  // axis prints the zone the file named, so that name has to be the zone the clock uses.
  if (resolved !== timeZone) {
    throw new Error(
      `"${timeZone}" is not a canonical IANA time zone (it resolves to ${resolved}). Write ${resolved} so the axis names the zone it uses.`,
    );
  }
}

function wallParts(ms: number, timeZone: string): WallTime {
  const formatted = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(ms));
  const bag = Object.fromEntries(
    formatted.filter((part) => part.type !== "literal").map((part) => [part.type, part.value]),
  );
  let hour = Number(bag.hour);
  if (hour === 24) hour = 0;
  return {
    year: Number(bag.year),
    month: Number(bag.month),
    day: Number(bag.day),
    hour,
    minute: Number(bag.minute),
    second: Number(bag.second),
  };
}

function sameWall(a: WallTime, b: WallTime): boolean {
  return (
    a.year === b.year &&
    a.month === b.month &&
    a.day === b.day &&
    a.hour === b.hour &&
    a.minute === b.minute &&
    a.second === b.second
  );
}

/** Minutes east of UTC for `timeZone` at this instant. */
function offsetMinutes(ms: number, timeZone: string): number {
  const wall = wallParts(ms, timeZone);
  const asUtc = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second);
  return Math.round((asUtc - ms) / 60_000);
}

function formatOffset(minutes: number): string {
  const sign = minutes < 0 ? "-" : "+";
  const abs = Math.abs(minutes);
  const hours = Math.floor(abs / 60);
  const mins = abs % 60;
  return `UTC${sign}${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
}

function zoneAbbr(ms: number, timeZone: string): string | undefined {
  const name = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "short" })
    .formatToParts(new Date(ms))
    .find((part) => part.type === "timeZoneName")?.value;
  return name && /^[A-Z]{2,5}$/.test(name) ? name : undefined;
}

/**
 * An ISO instant, or a naive wall time read in `timeZone`.
 * A naive time that the zone skips or repeats is rejected: write an offset.
 */
export function parseTimestamp(raw: string, timeZone: string): number {
  const text = raw.trim();
  if (WITH_OFFSET.test(text)) {
    const ms = Date.parse(text);
    if (Number.isNaN(ms)) throw new Error(`invalid timestamp "${raw}"`);
    return ms;
  }
  const naive = NAIVE.exec(text);
  if (!naive)
    throw new Error(
      `timestamp "${raw}" must be YYYY-MM-DDTHH:mm[:ss] with a Z or ±hh:mm offset, or without an offset to mean ${timeZone}`,
    );
  const year = Number(naive[1]);
  const month = Number(naive[2]);
  const day = Number(naive[3]);
  const hour = Number(naive[4]);
  const minute = Number(naive[5]);
  const second = Number(naive[6] ?? 0);
  const desired = Date.UTC(year, month - 1, day, hour, minute, second);
  let utc = desired;
  for (let pass = 0; pass < 4; pass++) utc = desired - offsetMinutes(utc, timeZone) * 60_000;
  const back = wallParts(utc, timeZone);
  const wanted: WallTime = { year, month, day, hour, minute, second };
  if (!sameWall(back, wanted))
    throw new Error(
      `${text} does not occur in ${timeZone} (the clock skips this hour). Write the timestamp with a numeric offset`,
    );
  for (const shift of [-3_600_000, 3_600_000]) {
    if (sameWall(wallParts(utc + shift, timeZone), wanted))
      throw new Error(
        `${text} happens twice in ${timeZone}. Write the timestamp with a numeric offset so the instant is unambiguous`,
      );
  }
  return utc;
}

export function formatClock(ms: number, timeZone: string): string {
  const wall = wallParts(ms, timeZone);
  return `${String(wall.hour).padStart(2, "0")}:${String(wall.minute).padStart(2, "0")}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function formatDay(ms: number, timeZone: string): string {
  const wall = wallParts(ms, timeZone);
  return `${wall.day} ${MONTHS[wall.month - 1]} ${wall.year}`;
}

export function formatDuration(ms: number): string {
  const sign = ms < 0 ? "-" : "";
  const totalMinutes = Math.round(Math.abs(ms) / 60_000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return hours > 0 ? `${sign}${days}d ${hours}h` : `${sign}${days}d`;
  if (hours > 0 && minutes > 0) return `${sign}${hours}h ${minutes}m`;
  if (hours > 0) return `${sign}${hours}h`;
  if (totalMinutes > 0) return `${sign}${minutes}m`;
  return `${sign}${Math.max(0, Math.round(Math.abs(ms) / 1000))}s`;
}

function parseBreakAfter(value: string | number | undefined): number {
  if (value === undefined) return DEFAULT_BREAK_MS;
  // YAML turns an unquoted `45` into a number. That is minutes, the same unit as `45m`,
  // not milliseconds. A raw millisecond count would collapse almost every gap.
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value <= 0) throw new Error("breakAfter must be a positive duration");
    return value * 60_000;
  }
  const text = value.trim();
  const match = /^(?:(\d+)d)?(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(text);
  if (!match || text === "")
    throw new Error(`breakAfter "${value}" is not a duration such as 45m, 2h, or 1h30m`);
  const ms =
    ((Number(match[1] ?? 0) * 24 + Number(match[2] ?? 0)) * 60 + Number(match[3] ?? 0)) * 60_000 +
    Number(match[4] ?? 0) * 1000;
  if (ms <= 0) throw new Error(`breakAfter "${value}" must be greater than zero`);
  return ms;
}

function clipLabel(text: string, max = 88): string {
  const trimmed = text.replace(/\s+/g, " ").trim();
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, max - 1).trimEnd()}…`;
}

/** Prefix the actor unless the label already starts with that name. */
function eventBody(actor: string | undefined, label: string): string {
  if (!actor) return clipLabel(label);
  const escaped = actor.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const rest = label.replace(new RegExp(`^${escaped}[:\\s-]+`, "i"), "").trim();
  if (rest && rest.length < label.length) return clipLabel(`${actor}: ${rest}`);
  return clipLabel(`${actor}: ${label}`);
}

function unquote(value: string): string {
  if (value.startsWith('"') && value.endsWith('"') && value.length >= 2)
    return value
      .slice(1, -1)
      .replace(/\\n/g, "\n")
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, "\\");
  if (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    return value.slice(1, -1).replace(/''/g, "'");
  return value;
}

function stripComment(text: string): string {
  let quote: '"' | "'" | undefined;
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!;
    if (quote) {
      if (char === "\\" && quote === '"') {
        i++;
        continue;
      }
      if (char === quote) quote = undefined;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }
    if (char === "#" && (i === 0 || text[i - 1] === " ")) return text.slice(0, i).trim();
  }
  return text.trim();
}

function splitKey(text: string): { key: string; value: string } | undefined {
  const match = /^([^:#]+?):\s*(.*)$/.exec(text);
  if (!match) return undefined;
  return { key: match[1]!.trim(), value: match[2]!.trim() };
}

function parseScalar(raw: string): unknown {
  const value = raw.trim();
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  )
    return unquote(value);
  if (value === "null" || value === "~" || value === "") return null;
  if (value === "true") return true;
  if (value === "false") return false;
  if (/^-?\d+$/.test(value)) return Number(value);
  if (/^-?\d+\.\d+$/.test(value)) return Number(value);
  return value;
}

/**
 * The timeline files we accept: maps, lists, scalars, and comments.
 * Block scalars and inline JSON are rejected; those files should be JSON.
 */
function parseSimpleYaml(text: string): unknown {
  const lines: { indent: number; text: string }[] = [];
  for (const raw of text.split(/\r?\n/)) {
    if (/^\s*$/.test(raw) || /^\s*#/.test(raw) || /^\s*---\s*$/.test(raw)) continue;
    const trimmed = stripComment(raw.trim());
    if (!trimmed) continue;
    if (trimmed === "..." ) continue;
    if (/^\s/.test(raw) && raw.search(/\S/) % 2 !== 0)
      throw new Error("YAML indentation must be a multiple of 2 spaces");
    lines.push({ indent: raw.search(/\S/), text: trimmed });
  }
  if (lines.length === 0) throw new Error("incident timeline is empty");
  let index = 0;

  function parseMap(indent: number): Record<string, unknown> {
    const map: Record<string, unknown> = {};
    while (index < lines.length && lines[index]!.indent === indent && !lines[index]!.text.startsWith("- ")) {
      const parts = splitKey(lines[index]!.text);
      if (!parts) throw new Error(`YAML line is not a "key: value" pair: ${lines[index]!.text}`);
      index++;
      if (parts.value === "|" || parts.value === ">")
        throw new Error("YAML block scalars are not supported. Put the timeline in JSON, or keep values on one line");
      if (parts.value === "") {
        const next = lines[index];
        const listItem = next?.text.startsWith("- ") || next?.text === "-";
        // A sequence may sit in the same column as its key (`events:\n- at: ...`).
        if (next && listItem && next.indent >= indent) map[parts.key] = parseList(next.indent);
        else if (next && next.indent > indent) map[parts.key] = parseBlock(next.indent);
        else map[parts.key] = null;
      } else map[parts.key] = parseScalar(parts.value);
    }
    return map;
  }

  function parseList(indent: number): unknown[] {
    const list: unknown[] = [];
    while (
      index < lines.length &&
      lines[index]!.indent === indent &&
      (lines[index]!.text.startsWith("- ") || lines[index]!.text === "-")
    ) {
      const body = lines[index]!.text === "-" ? "" : lines[index]!.text.slice(2).trim();
      index++;
      if (body === "") {
        list.push(index < lines.length && lines[index]!.indent > indent ? parseBlock(lines[index]!.indent) : null);
        continue;
      }
      const parts = splitKey(body);
      if (!parts) {
        list.push(parseScalar(body));
        continue;
      }
      const item: Record<string, unknown> = {};
      if (parts.value === "") {
        item[parts.key] =
          index < lines.length && lines[index]!.indent > indent ? parseBlock(lines[index]!.indent) : null;
      } else item[parts.key] = parseScalar(parts.value);
      if (index < lines.length && lines[index]!.indent > indent && !lines[index]!.text.startsWith("- "))
        Object.assign(item, parseMap(lines[index]!.indent));
      list.push(item);
    }
    return list;
  }

  function parseBlock(indent: number): unknown {
    if (index >= lines.length) return null;
    return lines[index]!.text.startsWith("- ") || lines[index]!.text === "-"
      ? parseList(indent)
      : parseMap(indent);
  }

  const value = parseBlock(lines[0]!.indent);
  if (index < lines.length) throw new Error(`YAML could not be read near "${lines[index]!.text}"`);
  return value;
}

function parseTimelineObject(input: unknown, origin: IncidentTimeline["origin"]): IncidentTimeline {
  const parsed = TimelineSchema.safeParse(input);
  if (!parsed.success) {
    const issues = parsed.error.issues.map(
      (issue) => `${issue.path.join(".") || "timeline"}: ${issue.message}`,
    );
    throw new Error(`invalid incident timeline:\n${issues.map((issue) => `  - ${issue}`).join("\n")}`);
  }
  const data = parsed.data;
  assertZone(data.timezone);
  const lanes =
    data.lanes?.map((lane) => ({ id: lane.id, label: lane.label ?? lane.id })) ??
    RESPONDER_LANES.map((lane) => ({ ...lane }));
  const seen = new Set<string>();
  for (const lane of lanes) {
    if (seen.has(lane.id)) throw new Error(`lane "${lane.id}" is listed twice`);
    seen.add(lane.id);
  }
  const events = data.events ?? [];
  for (const event of events) {
    if (!seen.has(event.lane))
      throw new Error(`event "${event.label}" is in lane "${event.lane}", which is not a lane on this timeline`);
    parseTimestamp(event.at, data.timezone);
  }
  const milestones: IncidentTimeline["milestones"] = { ...(data.milestones ?? {}) };
  for (const id of MILESTONES) {
    const fromEvent = events.find((event) => event.milestone === id);
    if (milestones[id]) parseTimestamp(milestones[id]!, data.timezone);
    if (milestones[id] && fromEvent) {
      const a = parseTimestamp(milestones[id]!, data.timezone);
      const b = parseTimestamp(fromEvent.at, data.timezone);
      if (Math.abs(a - b) > 1000)
        throw new Error(
          `milestone ${id} is ${milestones[id]} and event "${fromEvent.label}" also marks it at ${fromEvent.at}`,
        );
    } else if (!milestones[id] && fromEvent) milestones[id] = fromEvent.at;
  }
  if (data.startedAt) parseTimestamp(data.startedAt, data.timezone);
  if (events.length === 0 && !data.startedAt && MILESTONES.every((id) => !milestones[id]))
    throw new Error("incident timeline has no events, milestones, or impact start");
  for (const span of data.durations ?? []) {
    resolveEndpoint(span.from, data.timezone, milestones, data.startedAt);
    resolveEndpoint(span.to, data.timezone, milestones, data.startedAt);
  }
  return {
    title: data.title,
    timezone: data.timezone,
    ...(data.severity ? { severity: data.severity } : {}),
    ...(data.startedAt ? { startedAt: data.startedAt } : {}),
    lanes,
    milestones,
    events,
    durations: (data.durations ?? []).map((span) => ({ label: span.label, from: span.from, to: span.to })),
    breakAfterMs: parseBreakAfter(data.breakAfter),
    notes: [],
    origin,
  };
}

function resolveEndpoint(
  value: string,
  timeZone: string,
  milestones: IncidentTimeline["milestones"],
  startedAt: string | undefined,
): number {
  if (value === "started" || value === "impact") {
    if (!startedAt) throw new Error(`duration endpoint "${value}" needs startedAt`);
    return parseTimestamp(startedAt, timeZone);
  }
  if (MILESTONE_SET.has(value)) {
    const at = milestones[value as MilestoneId];
    if (!at) throw new Error(`duration endpoint "${value}" has no timestamp`);
    return parseTimestamp(at, timeZone);
  }
  return parseTimestamp(value, timeZone);
}

export interface DerivedDuration {
  id: string;
  label: string;
  from: string;
  to: string;
  ms: number;
  text: string;
}

const DERIVED: { id: string; label: string; from: string; to: string }[] = [
  { id: "time-to-detect", label: "Time to detect", from: "started", to: "detected" },
  { id: "time-to-declare", label: "Time to declare", from: "detected", to: "declared" },
  { id: "time-to-mitigate", label: "Time to mitigate", from: "detected", to: "mitigated" },
  { id: "time-to-resolve", label: "Time to resolve", from: "detected", to: "resolved" },
  { id: "time-to-recover", label: "Time to recover", from: "mitigated", to: "resolved" },
];

/** Durations a postmortem reads off the milestones, plus any the file names. */
export function deriveDurations(timeline: IncidentTimeline): DerivedDuration[] {
  const spans: DerivedDuration[] = [];
  const add = (id: string, label: string, from: string, to: string): void => {
    let fromMs: number;
    let toMs: number;
    try {
      fromMs = resolveEndpoint(from, timeline.timezone, timeline.milestones, timeline.startedAt);
      toMs = resolveEndpoint(to, timeline.timezone, timeline.milestones, timeline.startedAt);
    } catch {
      return;
    }
    const ms = toMs - fromMs;
    if (ms < 0)
      throw new Error(`${label} is negative: ${to} is before ${from}. Check those timestamps`);
    if (ms < 1000) return;
    spans.push({ id, label, from, to, ms, text: formatDuration(ms) });
  };
  for (const span of DERIVED) add(span.id, span.label, span.from, span.to);
  timeline.durations.forEach((span, index) => {
    if (spans.some((existing) => existing.label === span.label)) return;
    add(`duration-${index + 1}`, span.label, span.from, span.to);
  });
  return spans;
}

const LANE_PATTERNS: { lane: string; pattern: RegExp }[] = [
  { lane: "recovery", pattern: /\b(incident resolved|marked resolved|all clear|incident closed|postmortem)\b/i },
  {
    lane: "mitigation",
    pattern: /\b(mitigat\w*|contained|containment|rolled back|rollback|failover|kill switch)\b/i,
  },
  {
    lane: "comms",
    pattern: /\b(status page|status update|customers? (?:notified|emailed)|notified customers|comms)\b/i,
  },
  {
    lane: "triage",
    pattern: /\b(declared|sev[- ]?[0-4]|investigat\w*|acknowledged|triage|incident commander|\/incident)\b/i,
  },
  {
    lane: "detection",
    pattern: /\b(detected|paged|pagerduty|page fired|alert(?:ed)?|triggered|alarm|error rate)\b/i,
  },
];

const MILESTONE_PATTERNS: { id: MilestoneId; pattern: RegExp }[] = [
  { id: "resolved", pattern: /\b(incident resolved|marked resolved|all clear|incident closed)\b/i },
  { id: "mitigated", pattern: /\b(mitigat\w*|contained|rollback (?:finished|complete))\b/i },
  { id: "declared", pattern: /\b(declared|sev[- ]?[0-4]|\/incident)\b/i },
  { id: "detected", pattern: /\b(detected|paged|pagerduty|page fired|alert(?:ed)?|triggered)\b/i },
];

function classifyLane(text: string): string | undefined {
  return LANE_PATTERNS.find((entry) => entry.pattern.test(text))?.lane;
}

function classifyMilestone(text: string): MilestoneId | undefined {
  return MILESTONE_PATTERNS.find((entry) => entry.pattern.test(text))?.id;
}

const SKIP_SLACK_SUBTYPE = new Set([
  "channel_join",
  "channel_leave",
  "channel_topic",
  "channel_purpose",
  "channel_name",
  "channel_archive",
  "channel_unarchive",
  "group_join",
  "group_leave",
  "bot_add",
  "bot_remove",
  "pinned_item",
  "unpinned_item",
]);

function slackMessages(input: unknown): Record<string, unknown>[] {
  const rows = Array.isArray(input)
    ? input
    : input && typeof input === "object" && Array.isArray((input as { messages?: unknown }).messages)
      ? (input as { messages: unknown[] }).messages
      : undefined;
  if (!rows) throw new Error("Slack export must be a messages array, or an object with a messages array");
  return rows.filter((row): row is Record<string, unknown> => !!row && typeof row === "object");
}

function slackActor(message: Record<string, unknown>): string | undefined {
  if (typeof message.username === "string" && message.username.trim()) return message.username.trim();
  const profile = message.user_profile;
  if (profile && typeof profile === "object") {
    const record = profile as Record<string, unknown>;
    for (const key of ["display_name", "real_name", "name"]) {
      if (typeof record[key] === "string" && (record[key] as string).trim()) return (record[key] as string).trim();
    }
  }
  const bot = message.bot_profile;
  if (bot && typeof bot === "object") {
    const name = (bot as Record<string, unknown>).name;
    if (typeof name === "string" && name.trim()) return name.trim();
  }
  if (typeof message.user === "string" && message.user.trim()) return message.user.trim();
  return undefined;
}

function slackText(message: Record<string, unknown>): string {
  if (typeof message.text === "string" && message.text.trim()) return message.text.trim();
  const attachments = message.attachments;
  if (Array.isArray(attachments)) {
    for (const attachment of attachments) {
      if (!attachment || typeof attachment !== "object") continue;
      const fallback = (attachment as Record<string, unknown>).fallback;
      if (typeof fallback === "string" && fallback.trim()) return fallback.trim();
    }
  }
  return "";
}

function slackInstant(message: Record<string, unknown>): number {
  const ts = message.ts;
  const numeric = typeof ts === "number" ? ts : typeof ts === "string" ? Number(ts) : Number.NaN;
  if (!Number.isFinite(numeric) || numeric <= 0) throw new Error("Slack message is missing a numeric ts");
  return numeric > 1e12 ? numeric : numeric * 1000;
}

function slackTitle(input: unknown): string | undefined {
  if (!input || typeof input !== "object" || Array.isArray(input)) return undefined;
  const record = input as Record<string, unknown>;
  const channel = record.channel;
  if (channel && typeof channel === "object") {
    const name = (channel as Record<string, unknown>).name;
    if (typeof name === "string" && name.trim()) return `Incident channel ${name.trim()}`;
  }
  return undefined;
}

/** A Slack channel export or `conversations.history` payload. Times are unix `ts` instants. */
export function importSlackExport(input: unknown, options: IncidentImportOptions = {}): IncidentTimeline {
  const timeZone = options.timezone ?? "UTC";
  assertZone(timeZone);
  const rows = slackMessages(input)
    .filter((message) => message.type === undefined || message.type === "message")
    .filter((message) => typeof message.subtype !== "string" || !SKIP_SLACK_SUBTYPE.has(message.subtype))
    .map((message) => ({ message, text: slackText(message), ms: slackInstant(message) }))
    .filter((row) => row.text.length > 0)
    .sort((a, b) => a.ms - b.ms);
  if (rows.length === 0) throw new Error("Slack export has no messages to put on a timeline");
  const milestones: IncidentTimeline["milestones"] = {};
  let unclassified = 0;
  const events: TimelineEvent[] = rows.map((row) => {
    const lane = classifyLane(row.text) ?? "triage";
    if (!classifyLane(row.text)) unclassified++;
    const milestone = classifyMilestone(row.text);
    if (milestone && !milestones[milestone]) milestones[milestone] = new Date(row.ms).toISOString();
    const actor = slackActor(row.message);
    return {
      at: new Date(row.ms).toISOString(),
      lane,
      label: clipLabel(row.text),
      ...(milestone && milestones[milestone] === new Date(row.ms).toISOString() ? { milestone } : {}),
      ...(actor ? { actor } : {}),
    };
  });
  const notes = [
    options.timezone
      ? `Slack timestamps are instants. The axis shows them in ${timeZone}.`
      : "Slack timestamps are instants. The axis shows them in UTC. Pass --timezone to use another zone.",
  ];
  if (unclassified > 0)
    notes.push(
      `${unclassified} message${unclassified === 1 ? "" : "s"} had no lane keyword and ${unclassified === 1 ? "was" : "were"} placed in triage.`,
    );
  notes.push("Time to detect is omitted unless a timeline file gives startedAt. A Slack ts is not the start of impact.");
  const timeline = parseTimelineObject(
    {
      title: options.title ?? slackTitle(input) ?? "Incident timeline",
      timezone: timeZone,
      milestones,
      events,
    },
    "slack",
  );
  timeline.notes = notes;
  return timeline;
}

const PAGERDUTY_LANE: Record<string, string> = {
  trigger_log_entry: "detection",
  reach_trigger_log_entry: "detection",
  acknowledge_log_entry: "triage",
  unacknowledge_log_entry: "triage",
  assign_log_entry: "triage",
  escalate_log_entry: "triage",
  repeat_escalate_log_entry: "triage",
  exhaust_escalation_path_log_entry: "triage",
  snooze_log_entry: "triage",
  responder_request_log_entry: "triage",
  responder_accept_log_entry: "triage",
  responder_decline_log_entry: "triage",
  notify_log_entry: "comms",
  status_update_log_entry: "comms",
  resolve_log_entry: "recovery",
};

function pagerDutyEntries(input: unknown): { entries: Record<string, unknown>[]; incident?: Record<string, unknown> } {
  if (Array.isArray(input))
    return { entries: input.filter((row): row is Record<string, unknown> => !!row && typeof row === "object") };
  if (!input || typeof input !== "object") throw new Error("PagerDuty log must be an object or an array of log entries");
  const record = input as Record<string, unknown>;
  const entries = record.log_entries;
  if (!Array.isArray(entries))
    throw new Error("PagerDuty log must include a log_entries array, or be an array of log entries");
  const incident = record.incident;
  return {
    entries: entries.filter((row): row is Record<string, unknown> => !!row && typeof row === "object"),
    ...(incident && typeof incident === "object" ? { incident: incident as Record<string, unknown> } : {}),
  };
}

function stringField(record: Record<string, unknown> | undefined, key: string): string | undefined {
  const value = record?.[key];
  return typeof value === "string" && value.trim() ? value : undefined;
}

function pagerDutyTitle(incident: Record<string, unknown> | undefined, entry: Record<string, unknown> | undefined): string {
  const nested =
    entry?.incident && typeof entry.incident === "object"
      ? stringField(entry.incident as Record<string, unknown>, "summary")
      : undefined;
  const raw = stringField(incident, "title") ?? stringField(incident, "summary") ?? nested ?? "";
  const cleaned = raw.replace(/^\[#\d+\]\s*/, "").trim();
  return cleaned || "Incident timeline";
}

function pagerDutyActor(entry: Record<string, unknown>): string | undefined {
  const agent = entry.agent;
  if (!agent || typeof agent !== "object") return undefined;
  const summary = (agent as Record<string, unknown>).summary;
  return typeof summary === "string" && summary.trim() ? summary.trim() : undefined;
}

/** A PagerDuty incident log (`log_entries`, plus an optional `incident`). Instants are `created_at`. */
export function importPagerDutyLog(input: unknown, options: IncidentImportOptions = {}): IncidentTimeline {
  const timeZone = options.timezone ?? "UTC";
  assertZone(timeZone);
  const { entries, incident } = pagerDutyEntries(input);
  const rows = entries
    .map((entry) => {
      const created = entry.created_at;
      if (typeof created !== "string") throw new Error("PagerDuty log entry is missing created_at");
      const summary = typeof entry.summary === "string" ? entry.summary.trim() : "";
      const type = typeof entry.type === "string" ? entry.type : "";
      return { entry, summary, type, ms: parseTimestamp(created, "UTC") };
    })
    .filter((row) => row.summary.length > 0 || row.type.length > 0)
    .sort((a, b) => a.ms - b.ms);
  if (rows.length === 0) throw new Error("PagerDuty log has no entries to put on a timeline");
  const milestones: IncidentTimeline["milestones"] = {};
  let unclassified = 0;
  const events: TimelineEvent[] = rows.map((row) => {
    const typed = PAGERDUTY_LANE[row.type];
    const lane = typed || classifyLane(row.summary) || "triage";
    if (!typed && !classifyLane(row.summary)) unclassified++;
    let milestone = classifyMilestone(row.summary);
    if (row.type === "trigger_log_entry" || row.type === "reach_trigger_log_entry") milestone ??= "detected";
    if (row.type === "resolve_log_entry") milestone = "resolved";
    const at = new Date(row.ms).toISOString();
    if (milestone && !milestones[milestone]) milestones[milestone] = at;
    const actor = pagerDutyActor(row.entry);
    const label = clipLabel(row.summary || row.type.replaceAll("_", " "));
    return {
      at,
      lane,
      label,
      ...(milestone && milestones[milestone] === at ? { milestone } : {}),
      ...(actor ? { actor } : {}),
    };
  });
  const urgency = typeof incident?.urgency === "string" ? incident.urgency : undefined;
  const notes = [
    options.timezone
      ? `PagerDuty created_at values are instants. The axis shows them in ${timeZone}.`
      : "PagerDuty created_at values are instants. The axis shows them in UTC. Pass --timezone to use another zone.",
    "Time to detect is omitted: created_at is the trigger, not the start of impact. Add startedAt on a timeline file to show it.",
  ];
  if (unclassified > 0)
    notes.push(
      `${unclassified} log entr${unclassified === 1 ? "y" : "ies"} had no lane and ${unclassified === 1 ? "was" : "were"} placed in triage.`,
    );
  const timeline = parseTimelineObject(
    {
      title: options.title ?? pagerDutyTitle(incident, rows[0]?.entry),
      timezone: timeZone,
      ...(urgency ? { severity: urgency } : {}),
      milestones,
      events,
    },
    "pagerduty",
  );
  timeline.notes = notes;
  return timeline;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/** Which importer a JSON value should use, when the caller did not say. */
export function detectIncidentKind(input: unknown): "timeline" | "slack" | "pagerduty" {
  if (Array.isArray(input)) {
    const first = input.find((row) => isRecord(row));
    if (first && (typeof first.ts === "string" || typeof first.ts === "number") && typeof first.text === "string")
      return "slack";
    if (first && typeof first.created_at === "string" && (typeof first.summary === "string" || typeof first.type === "string"))
      return "pagerduty";
    throw new Error(
      "unrecognized incident log. Pass --kind timeline, slack, or pagerduty. A Slack export has message ts fields; a PagerDuty log has created_at",
    );
  }
  if (!isRecord(input)) throw new Error("incident file must be a JSON object or array, or a YAML timeline");
  if (Array.isArray(input.log_entries)) return "pagerduty";
  if (Array.isArray(input.messages)) return "slack";
  if (Array.isArray(input.events) || typeof input.timezone === "string") return "timeline";
  throw new Error(
    "unrecognized incident file. A timeline has timezone and events; a Slack export has messages; a PagerDuty log has log_entries",
  );
}

export function parseIncidentTimeline(input: unknown): IncidentTimeline {
  return parseTimelineObject(input, "timeline");
}

export function parseIncidentTimelineText(text: string): IncidentTimeline {
  const body = text.replace(/^\uFEFF/, "").trim();
  if (!body) throw new Error("incident timeline is empty");
  if (body.startsWith("{") || body.startsWith("[")) {
    try {
      return parseIncidentTimeline(JSON.parse(body) as unknown);
    } catch (error) {
      if (error instanceof SyntaxError) throw new Error(`incident file is not valid JSON: ${error.message}`);
      throw error;
    }
  }
  return parseIncidentTimeline(parseSimpleYaml(body));
}

function applyTitle(timeline: IncidentTimeline, options: IncidentImportOptions): IncidentTimeline {
  const title = options.title?.trim();
  if (title) timeline.title = title;
  return timeline;
}

export function importIncident(input: unknown, options: IncidentImportOptions = {}): IncidentTimeline {
  const kind = options.kind ?? detectIncidentKind(input);
  switch (kind) {
    case "timeline":
      return applyTitle(parseIncidentTimeline(input), options);
    case "slack":
      return importSlackExport(input, options);
    case "pagerduty":
      return importPagerDutyLog(input, options);
    default: {
      const exhaustive: never = kind;
      throw new Error(`unknown incident kind ${JSON.stringify(exhaustive)}`);
    }
  }
}

export function importIncidentText(text: string, options: IncidentImportOptions = {}): IncidentTimeline {
  const body = text.replace(/^\uFEFF/, "").trim();
  if (!body) throw new Error("incident file is empty");
  if (options.kind === "timeline" || (!options.kind && !body.startsWith("{") && !body.startsWith("[")))
    return applyTitle(parseIncidentTimelineText(body), options);
  let parsed: unknown;
  try {
    parsed = JSON.parse(body) as unknown;
  } catch (error) {
    throw new Error(`incident file is not valid JSON: ${(error as Error).message}`);
  }
  return importIncident(parsed, options);
}

interface Scale {
  xOf: (ms: number) => number;
  width: number;
  breaks: { fromMs: number; toMs: number; omittedMs: number; x: number }[];
  points: number[];
}

function buildScale(points: number[], breakAfterMs: number, breakLabel: (ms: number) => number): Scale {
  const times = [...new Set(points)].sort((a, b) => a - b);
  if (times.length === 0) throw new Error("timeline has no timestamps");
  if (times.length === 1) return { xOf: () => 0, width: 0, breaks: [], points: times };
  const gaps = times.slice(1).map((to, index) => ({ from: times[index]!, to, ms: to - times[index]! }));
  const broken = gaps.map((gap) => gap.ms > breakAfterMs);
  const open = gaps.filter((_, index) => !broken[index]).map((gap) => gap.ms);
  const budget = Math.max(
    480,
    Math.floor((CARD_FONT * DISPLAY_WIDTH) / MIN_SHOWN_WIDE) - 520,
  );
  const sorted = [...open].sort((a, b) => a - b);
  const median = sorted.length ? sorted[Math.floor((sorted.length - 1) / 2)]! : 0;
  const unbroken = open.reduce((sum, gap) => sum + gap, 0);
  const target = 80;
  const cap = 240;
  let pxPerMs = 0;
  if (median > 0 && unbroken > 0) {
    pxPerMs = Math.min(target / median, cap / Math.max(...open), budget / unbroken);
  }
  const visual = gaps.map((gap, index) => {
    if (!broken[index]) return Math.max(20, gap.ms * pxPerMs);
    return Math.max(96, breakLabel(gap.ms) + 20);
  });
  const breakWidth = visual.reduce((sum, width, index) => sum + (broken[index] ? width : 0), 0);
  const openWidth = visual.reduce((sum, width, index) => sum + (broken[index] ? 0 : width), 0);
  const room = Math.max(0, budget - breakWidth);
  const factor = openWidth > room && openWidth > 0 ? room / openWidth : 1;
  const widths = visual.map((width, index) => (broken[index] ? width : Math.max(16, width * factor)));
  const xAt = new Map<number, number>();
  const breaks: Scale["breaks"] = [];
  let cursor = 0;
  xAt.set(times[0]!, 0);
  gaps.forEach((gap, index) => {
    const width = widths[index]!;
    if (broken[index])
      breaks.push({ fromMs: gap.from, toMs: gap.to, omittedMs: gap.ms, x: cursor + width / 2 });
    cursor += width;
    xAt.set(gap.to, cursor);
  });
  return {
    xOf: (ms) => {
      const exact = xAt.get(ms);
      if (exact !== undefined) return exact;
      for (let index = 1; index < times.length; index++) {
        const from = times[index - 1]!;
        const to = times[index]!;
        if (ms < from || ms > to) continue;
        const span = to - from;
        const start = xAt.get(from)!;
        const end = xAt.get(to)!;
        return span === 0 ? start : start + ((ms - from) / span) * (end - start);
      }
      return cursor;
    },
    width: cursor,
    breaks,
    points: times,
  };
}

interface LabelMark {
  x: number;
  text: string;
  keep: boolean;
}

function placeLabels(marks: LabelMark[], weight: number): { x: number; text: string; row: number }[] {
  const placed: { x: number; row: number; half: number }[] = [];
  const out: { x: number; text: string; row: number }[] = [];
  for (const mark of marks) {
    const half = measureText(mark.text, CARD_FONT, weight) / 2 + 6;
    let row = 0;
    while (placed.some((item) => item.row === row && Math.abs(item.x - mark.x) < item.half + half)) {
      row++;
      if (row > 1 && !mark.keep) {
        row = -1;
        break;
      }
      if (row > 2) break;
    }
    if (row < 0) continue;
    placed.push({ x: mark.x, row, half });
    out.push({ x: mark.x, text: mark.text, row });
  }
  return out;
}

function textbox(
  id: string,
  text: string,
  x: number,
  y: number,
  options: { size?: number; weight?: number; color?: string; bg?: string; align?: "left" | "center" } = {},
): TextboxElement {
  const size = options.size ?? CARD_FONT;
  const weight = options.weight ?? 400;
  const width = measureText(text, size, weight);
  const left = options.align === "center" ? x - width / 2 : x;
  return {
    tag: "Textbox",
    id,
    text,
    x: left,
    y,
    fontSize: size,
    fontWeight: weight,
    color: options.color ?? "#232F3E",
    ...(options.bg ? { bgColor: options.bg } : {}),
  };
}

function cardHeight(time: string, body: string): number {
  const inner = CARD_WIDTH - 20;
  const lines =
    wrapText(time, CARD_FONT, 600, inner).length + wrapText(body, CARD_FONT, 400, inner).length;
  return Math.max(48, Math.ceil(lines * lineHeight(CARD_FONT) + 2 + 18));
}

/**
 * Lays the timeline out as a fixed diagram: duration chips, milestone marks,
 * a time axis with breaks, and one swimlane per responder.
 */
export function layoutIncidentTimeline(timeline: IncidentTimeline): Diagram {
  const zone = timeline.timezone;
  const instant = (value: string): number => parseTimestamp(value, zone);
  const durations = deriveDurations(timeline);
  const milestoneAt = new Map<MilestoneId, number>();
  for (const id of MILESTONES) {
    const value = timeline.milestones[id];
    if (value) milestoneAt.set(id, instant(value));
  }
  const started = timeline.startedAt ? instant(timeline.startedAt) : undefined;
  const events = timeline.events.map((event, index) => ({
    ...event,
    index,
    ms: instant(event.at),
    body: eventBody(event.actor, event.label),
  }));
  const points = [
    ...events.map((event) => event.ms),
    ...milestoneAt.values(),
    ...(started !== undefined ? [started] : []),
  ];
  const scale = buildScale(points, timeline.breakAfterMs, (ms) =>
    measureText(`${formatDuration(ms)} omitted`, CARD_FONT, 600),
  );

  const used = new Set<string>();
  const id = (base: string): string => {
    let next = slug(base) || "n";
    let n = 2;
    while (used.has(next)) next = `${slug(base) || "n"}-${n++}`;
    used.add(next);
    return next;
  };

  const axisOrigin = LEFT + STRIP + 16 + CARD_WIDTH / 2;
  let contentRight = axisOrigin + scale.width + CARD_WIDTH / 2 + 20;
  const bannerText = "INTERNAL · DRAFT";
  const bannerWidth = measureText(bannerText, 13, 700) + 22;
  const heading = timeline.severity ? `${timeline.title} (${timeline.severity})` : timeline.title;
  const titleWidth = measureText(heading, 20, 700);
  contentRight = Math.max(contentRight, LEFT + bannerWidth + 16 + titleWidth + 8);

  const offsets = scale.points.map((ms) => offsetMinutes(ms, zone));
  const uniqueOffsets = [...new Set(offsets)];
  const abbrs = [
    ...new Set(scale.points.map((ms) => zoneAbbr(ms, zone)).filter((name): name is string => !!name)),
  ];
  const days = [...new Set(scale.points.map((ms) => formatDay(ms, zone)))];
  const dayText = days.length === 1 ? days[0]! : `${days[0]} to ${days[days.length - 1]}`;
  const offsetText =
    uniqueOffsets.length === 1
      ? formatOffset(uniqueOffsets[0]!)
      : uniqueOffsets.map((minutes) => formatOffset(minutes)).join(", then ");
  const zoneText = [dayText, zone, ...abbrs, offsetText].join(" · ");

  const elements: DiagramElement[] = [];
  let y = 20;
  elements.push({
    tag: "Textbox",
    id: id("classification"),
    text: bannerText,
    x: LEFT,
    y,
    fontSize: 13,
    fontWeight: 700,
    color: "#5C4400",
    bgColor: "#FFF2CC",
  });
  elements.push(
    textbox(id("title"), heading, LEFT + bannerWidth + 16, y - 2, { size: 20, weight: 700 }),
  );
  y += 36;
  elements.push(textbox(id("zone"), zoneText, LEFT, y, { size: 12, weight: 500, color: "#333333" }));
  contentRight = Math.max(contentRight, LEFT + measureText(zoneText, 12, 500) + 8);
  y += 28;

  const chipH = Math.ceil(lineHeight(CARD_FONT) + 16);
  let chipX = LEFT;
  let chipRow = y;
  for (const span of durations) {
    const label = `${span.label} ${span.text}`;
    const width = Math.ceil(measureText(label, CARD_FONT, 600) + 28);
    if (chipX > LEFT && chipX + width > contentRight) {
      chipX = LEFT;
      chipRow += chipH + 8;
    }
    const chip: ShapeElement = {
      tag: "Shape",
      id: id(span.id),
      shape: "pill",
      x: chipX,
      y: chipRow,
      width,
      height: chipH,
      color: "#232F3E",
      bgColor: nearestMappableFill("#F4F4F5"),
      texts: [{ text: label, fontSize: CARD_FONT, fontWeight: 600, color: "#232F3E" }],
    };
    elements.push(chip);
    chipX += width + 8;
    contentRight = Math.max(contentRight, chipX);
  }
  if (durations.length > 0) y = chipRow + chipH + 18;

  const rawMarks: { ms: number; text: string }[] = [];
  if (started !== undefined) rawMarks.push({ ms: started, text: "impact" });
  for (const milestone of MILESTONES) {
    const ms = milestoneAt.get(milestone);
    if (ms === undefined) continue;
    const shared = rawMarks.find((mark) => Math.abs(axisOrigin + scale.xOf(mark.ms) - (axisOrigin + scale.xOf(ms))) < 26);
    if (shared) shared.text = `${shared.text} · ${milestone}`;
    else rawMarks.push({ ms, text: milestone });
  }
  const marks = rawMarks;
  const milestoneLabels = placeLabels(
    marks.map((mark) => ({ x: axisOrigin + scale.xOf(mark.ms), text: mark.text, keep: true })),
    600,
  );
  const labelRows = milestoneLabels.reduce((max, mark) => Math.max(max, mark.row), 0);
  for (const mark of milestoneLabels) {
    elements.push(
      textbox(id(`mark-${mark.text}`), mark.text, mark.x, y + (labelRows - mark.row) * (lineHeight(CARD_FONT) + 2), {
        weight: 600,
        align: "center",
        color: "#232F3E",
      }),
    );
  }
  y += (labelRows + 1) * (lineHeight(CARD_FONT) + 2) + 4;
  const diamond = 20;
  for (const mark of marks) {
    const cx = axisOrigin + scale.xOf(mark.ms);
    const raw = resolveColor(mark.text.startsWith("impact") ? "gray" : "blue") ?? "#3F72B8";
    const color = nearestMappableColor(raw);
    elements.push({
      tag: "Shape",
      id: id(`diamond-${mark.text}`),
      shape: mark.text === "impact" || mark.text.startsWith("impact ·") ? "oval" : "diamond",
      x: cx - diamond / 2,
      y,
      width: diamond,
      height: diamond,
      color,
      bgColor: color,
    });
  }
  y += diamond + 6;
  for (const gap of scale.breaks) {
    elements.push(
      textbox(
        id("break-label"),
        `${formatDuration(gap.omittedMs)} omitted`,
        axisOrigin + gap.x,
        y,
        { weight: 600, align: "center", color: "#333333" },
      ),
    );
  }
  if (scale.breaks.length > 0) y += lineHeight(CARD_FONT) + 4;
  const axisY = y;
  let runStart = scale.points[0]!;
  const axisColor = nearestMappableColor("#6B7280");
  scale.breaks.forEach((gap, index) => {
    const from = axisOrigin + scale.xOf(runStart);
    const to = axisOrigin + scale.xOf(gap.fromMs);
    if (to - from > 4)
      elements.push({
        tag: "Divider",
        id: id(`axis-${index + 1}`),
        start: [from, axisY],
        end: [to, axisY],
        color: axisColor,
        lineWidth: 1.5,
      });
    const mid = axisOrigin + gap.x;
    elements.push(
      {
        tag: "Divider",
        id: id(`break-a-${index + 1}`),
        start: [mid - 6, axisY],
        end: [mid - 6, axisY + 10],
        color: axisColor,
        lineWidth: 1.5,
      },
      {
        tag: "Divider",
        id: id(`break-b-${index + 1}`),
        start: [mid + 6, axisY],
        end: [mid + 6, axisY + 10],
        color: axisColor,
        lineWidth: 1.5,
      },
    );
    runStart = gap.toMs;
  });
  const tail = axisOrigin + scale.xOf(scale.points[scale.points.length - 1]!);
  const head = axisOrigin + scale.xOf(runStart);
  if (tail - head > 4)
    elements.push({
      tag: "Divider",
      id: id("axis-tail"),
      start: [head, axisY],
      end: [tail, axisY],
      color: axisColor,
      lineWidth: 1.5,
    });

  const timeMarks = placeLabels(
    scale.points.map((ms) => ({
      x: axisOrigin + scale.xOf(ms),
      text: formatClock(ms, zone),
      keep: marks.some((mark) => Math.abs(mark.ms - ms) < 1000) || ms === scale.points[0] || ms === scale.points.at(-1),
    })),
    500,
  );
  const timeRows = timeMarks.reduce((max, mark) => Math.max(max, mark.row), 0);
  for (const mark of timeMarks) {
    const tickTop = axisY;
    if (mark.row === 0)
      elements.push({
        tag: "Divider",
        id: id("tick"),
        start: [mark.x, tickTop],
        end: [mark.x, tickTop + 8],
        color: axisColor,
        lineWidth: 1.2,
      });
    elements.push(
      textbox(id("tick-label"), mark.text, mark.x, axisY + 12 + mark.row * (lineHeight(CARD_FONT) + 2), {
        weight: 500,
        align: "center",
        color: "#333333",
      }),
    );
  }
  y = axisY + 12 + (timeRows + 1) * (lineHeight(CARD_FONT) + 2) + 10;

  const laneWidth = contentRight - LEFT;
  for (const [laneIndex, lane] of timeline.lanes.entries()) {
    const laneEvents = events
      .filter((event) => event.lane === lane.id)
      .slice()
      .sort((a, b) => a.ms - b.ms || a.index - b.index);
    const cards = laneEvents.map((event) => ({
      ...event,
      x: axisOrigin + scale.xOf(event.ms),
      height: cardHeight(formatClock(event.ms, zone), event.body),
    }));
    const rows: { right: number }[][] = [];
    const placed = cards.map((card) => {
      const leftEdge = card.x - CARD_WIDTH / 2;
      const rightEdge = card.x + CARD_WIDTH / 2;
      let row = 0;
      while ((rows[row] ?? []).some((item) => item.right + 8 > leftEdge)) row++;
      (rows[row] ??= []).push({ right: rightEdge });
      return { ...card, row };
    });
    const rowCount = Math.max(1, rows.length);
    const tallest = placed.reduce((max, card) => Math.max(max, card.height), 48);
    const pitch = tallest + 10;
    const titleMin = Math.ceil(measureText(lane.label, 12, 600) + 36);
    const height = Math.max(titleMin, 16 + rowCount * pitch);
    const raw = resolveColor(LANE_COLORS[laneIndex % LANE_COLORS.length]) ?? "#3F72B8";
    const color = nearestMappableColor(raw);
    const laneId = id(`lane-${lane.id}`);
    elements.push({
      tag: "Group",
      id: laneId,
      x: LEFT,
      y,
      width: laneWidth,
      height,
      title: {
        text: lane.label,
        fontSize: 12,
        fontWeight: 600,
        color: nearestMappableText("#333333"),
      },
      titleStyle: "lane",
      color,
      bgColor: "#FFFFFF",
      titleBgColor: nearestMappableFill(tint(raw, 0.82)),
      borderStyle: "solid",
    });
    for (const card of placed) {
      const clock = formatClock(card.ms, zone);
      elements.push({
        tag: "Shape",
        id: id(`event-${card.index + 1}`),
        containerId: laneId,
        shape: "rounded",
        x: card.x - CARD_WIDTH / 2,
        y: y + 12 + card.row * pitch,
        width: CARD_WIDTH,
        height: card.height,
        color,
        bgColor: nearestMappableFill(tint(raw, 0.9)),
        texts: [
          { text: clock, fontSize: CARD_FONT, fontWeight: 600, color: "#232F3E" },
          { text: card.body, fontSize: CARD_FONT, fontWeight: 400, color: "#232F3E" },
        ],
      });
    }
    y += height;
  }

  const description = [
    `Times are shown in ${zone} (${offsetText}).`,
    ...durations.map((span) => `${span.label} is ${span.text}.`),
    ...scale.breaks.map(
      (gap) =>
        `The axis omits ${formatDuration(gap.omittedMs)} between ${formatClock(gap.fromMs, zone)} and ${formatClock(gap.toMs, zone)}.`,
    ),
  ].join(" ");
  const notes = [
    ...timeline.notes,
    ...scale.breaks.map(
      (gap) =>
        `Axis break between ${formatClock(gap.fromMs, zone)} and ${formatClock(gap.toMs, zone)} omits ${formatDuration(gap.omittedMs)}.`,
    ),
  ];

  return parseDiagram({
    title: heading,
    description,
    layout: { mode: "fixed" },
    routing: { mode: "preserve" },
    audit: {
      classification: "internal",
      status: "draft",
      sources: ["Fictional or imported incident log. Confirm every timestamp against the source export before relying on it."],
    },
    source: {
      tool: "incident-timeline",
      syntax: timeline.origin,
      timezone: zone,
      durations: durations.map((span) => ({ id: span.id, label: span.label, text: span.text, ms: span.ms })),
      breaks: scale.breaks.map((gap) => ({
        omitted: formatDuration(gap.omittedMs),
        from: new Date(gap.fromMs).toISOString(),
        to: new Date(gap.toMs).toISOString(),
      })),
      ...(notes.length ? { notes } : {}),
    },
    elements,
  });
}
