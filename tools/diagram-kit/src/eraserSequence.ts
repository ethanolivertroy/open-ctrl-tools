import { nearestMappableColor, nearestMappableFill, nearestMappableText } from "./brand.js";
import { resolveColor, tint } from "./colors.js";
import {
  type Connector,
  type Legend,
  type Props,
  addLegendItems,
  connectorStyle,
  linkOf,
  rejectForeignSyntax,
  slug,
  splitConnection,
  splitLabel,
  splitTrailingProps,
  startLegend,
  statements,
  unquote,
} from "./eraserDsl.js";
import { contentBounds, placeLegend } from "./eraserLegend.js";
import { lineHeight, measureText, wrapText } from "./fonts.js";
import type { Diagram, DiagramElement, GroupElement, RelationshipElement } from "./schema.js";

/**
 * Converts Eraser's sequence diagram syntax into a fixed-layout diagram:
 * participant headers, dashed lifelines, messages as stored-route
 * connectors, activation bars, and loop/alt/opt/par/break frames (with
 * else/and sections).
 */

const BLOCK_TYPES = ["loop", "alt", "else", "opt", "par", "and", "break"] as const;
type BlockType = (typeof BLOCK_TYPES)[number];

type Event =
  | { kind: "message"; from: string; to: string; style: Connector; label?: string; color?: string }
  | { kind: "activate" | "deactivate"; name: string }
  | { kind: "blockStart"; type: BlockType; props: Props }
  | { kind: "blockEnd" };

interface Participant {
  name: string;
  id: string;
  props: Props;
}

type AutoNumber = "off" | "on" | "nested";

interface Frame {
  type: BlockType;
  props: Props;
  /** The frame's own number under `autoNumber nested`, such as `16.2`. */
  number?: string;
  top: number;
  bottom: number;
  participants: Set<string>;
  sections: { y: number; label: string }[];
  /** Event indexes of the messages drawn inside this frame. */
  messages: number[];
  depth: number;
  children: Frame[];
  left?: number;
  right?: number;
}

const LABEL_SIZE = 12;
const LABEL_WEIGHT = 500;
const LABEL_MAX_WIDTH = 240;
const HEADER_HEIGHT = 44;
const HEADER_FONT = 13;
const HEADER_WEIGHT = 600;
const HEADER_ICON = 20;
const HEADER_MIN_WIDTH = 110;
const HEADER_MAX_WIDTH = 180;
const BAR_WIDTH = 10;
const SELF_LOOP = 40;
const DEFAULT_STROKE = "#64748B";

function parse(code: string): {
  title?: string;
  colorMode: string;
  autoNumber: AutoNumber;
  participants: Map<string, Participant>;
  order: string[];
  events: Event[];
  legend: Legend | null;
} {
  const participants = new Map<string, Participant>();
  const order: string[] = [];
  const events: Event[] = [];
  let legend: Legend | null = null;
  const usedIds = new Set<string>();
  let title: string | undefined;
  let colorMode = "pastel";
  let autoNumber: AutoNumber = "off";
  let inLegend = 0;

  const declare = (raw: string): string => {
    const { body, props } = splitTrailingProps(raw);
    const name = unquote(body);
    const existing = participants.get(name);
    if (existing) {
      existing.props = { ...existing.props, ...props };
      return name;
    }
    let id = slug(name);
    for (let n = 2; usedIds.has(id); n++) id = `${slug(name)}-${n}`;
    usedIds.add(id);
    participants.set(name, { name, id, props });
    order.push(name);
    return name;
  };

  const all = statements(code);
  for (let index = 0; index < all.length; index++) {
    const statement = all[index]!;
    if (statement === "}") {
      if (inLegend > 0) inLegend--;
      else events.push({ kind: "blockEnd" });
      continue;
    }
    if (statement === "{") continue;
    const opensBlock = all[index + 1] === "{";
    if (inLegend > 0) {
      if (legend) addLegendItems(legend, statement);
      continue;
    }
    if (opensBlock && /^legend\b/.test(statement)) {
      const opened = startLegend(statement);
      if (legend) legend.items.push(...opened.items);
      else legend = opened;
      inLegend++;
      index++;
      continue;
    }
    const block = /^(loop|alt|else|opt|par|and|break)\b\s*(.*)$/.exec(statement);
    if (opensBlock && block) {
      events.push({
        kind: "blockStart",
        type: block[1] as BlockType,
        props: splitTrailingProps(block[2] ?? "").props,
      });
      index++;
      continue;
    }
    const directive = /^(title|colorMode|styleMode|typeface|autoNumber)\s+(.+)$/.exec(statement);
    if (directive) {
      if (directive[1] === "title") title = unquote(directive[2]!);
      if (directive[1] === "colorMode") colorMode = directive[2]!.trim();
      if (directive[1] === "autoNumber") {
        const value = directive[2]!.trim();
        autoNumber = value === "off" ? "off" : value === "nested" ? "nested" : "on";
      }
      continue;
    }
    const activation = /^(activate|deactivate)\s+(.+)$/.exec(statement);
    if (activation) {
      events.push({
        kind: activation[1] as "activate" | "deactivate",
        name: declare(activation[2]!),
      });
      continue;
    }
    const { connection, label: rawLabel } = splitLabel(statement);
    const parsed = splitConnection(connection);
    if (parsed) {
      const labelParts = rawLabel ? splitTrailingProps(rawLabel) : { body: "", props: {} as Props };
      const refs = parsed.refs.map((list) => list.map(declare));
      const color = resolveColor(labelParts.props.color);
      for (let i = 0; i < parsed.connectors.length; i++) {
        const style = connectorStyle(parsed.connectors[i]!);
        const isLast = i === parsed.connectors.length - 1;
        for (const from of refs[i]!) {
          for (const to of refs[i + 1]!) {
            events.push({
              kind: "message",
              from,
              to,
              style,
              ...(isLast && labelParts.body ? { label: labelParts.body } : {}),
              ...(color ? { color } : {}),
            });
          }
        }
      }
      continue;
    }
    rejectForeignSyntax(statement, code);
    declare(statement);
  }
  return { title, colorMode, autoNumber, participants, order, events, legend };
}

/**
 * Numbers messages, and under `nested` also blocks, by event index. Nested
 * numbering gives a block, and each `else` or `and` section, the next number
 * at its own level, and the messages inside it that number plus their own
 * position: the second block at the sixteenth step is 16.2 and its first
 * message 16.2.1.
 */
function numberEvents(events: readonly Event[], mode: AutoNumber): (string | undefined)[] {
  const out: (string | undefined)[] = events.map(() => undefined);
  if (mode === "off") return out;
  const path = [0];
  const next = (): string => {
    path[path.length - 1]!++;
    return path.join(".");
  };
  events.forEach((event, index) => {
    switch (event.kind) {
      case "message":
        out[index] = next();
        break;
      case "blockStart":
        if (mode !== "nested") break;
        out[index] = next();
        path.push(0);
        break;
      case "blockEnd":
        if (mode === "nested" && path.length > 1) path.pop();
        break;
      case "activate":
      case "deactivate":
        break;
      default: {
        const exhaustive: never = event;
        throw new Error(`unknown event ${JSON.stringify(exhaustive)}`);
      }
    }
  });
  return out;
}

function labelWidth(text: string): number {
  return Math.max(
    0,
    ...text.split("\n").map((line) => measureText(line, LABEL_SIZE, LABEL_WEIGHT)),
  );
}

function labelHeight(text: string): number {
  return text.split("\n").length * lineHeight(LABEL_SIZE) + 4;
}

function frameHeading(frame: Frame): string {
  const label = frame.props.label;
  const heading = label ? `${frame.type}: ${label}` : frame.type;
  return frame.number ? `${frame.number}. ${heading}` : heading;
}

export function importEraserSequence(code: string, options: { title?: string } = {}): Diagram {
  const parsed = parse(code);
  const title = options.title ?? parsed.title;
  const participants = parsed.order.map((name) => parsed.participants.get(name)!);
  const columnIndex = new Map(participants.map((participant, index) => [participant.name, index]));

  const numbers = numberEvents(parsed.events, parsed.autoNumber);
  const numbered = (number: string | undefined, text: string | undefined): string | undefined =>
    number ? (text ? `${number}. ${text}` : `${number}.`) : text;
  const messageLabels = parsed.events.map((event, index) => {
    if (event.kind !== "message") return undefined;
    const text = numbered(numbers[index], event.label);
    return text ? wrapText(text, LABEL_SIZE, LABEL_WEIGHT, LABEL_MAX_WIDTH).join("\n") : undefined;
  });

  const headerTexts = participants.map(
    (participant) => participant.props.label ?? participant.name,
  );
  const headerWidths = participants.map((participant, i) => {
    const iconSpace = participant.props.icon ? HEADER_ICON + 8 : 0;
    const natural = measureText(headerTexts[i]!, HEADER_FONT, HEADER_WEIGHT) + iconSpace + 28;
    return Math.min(HEADER_MAX_WIDTH, Math.max(HEADER_MIN_WIDTH, natural));
  });
  const headerHeight = Math.max(
    HEADER_HEIGHT,
    ...participants.map((participant, i) => {
      const iconSpace = participant.props.icon ? HEADER_ICON + 8 : 0;
      const lines = wrapText(
        headerTexts[i]!,
        HEADER_FONT,
        HEADER_WEIGHT,
        headerWidths[i]! - iconSpace - 28,
      );
      return lines.length * lineHeight(HEADER_FONT) + 18;
    }),
  );
  const gaps = participants
    .slice(1)
    .map((_, i) => Math.max(150, (headerWidths[i]! + headerWidths[i + 1]!) / 2 + 30));
  let trailing = 0;
  parsed.events.forEach((event, index) => {
    if (event.kind !== "message") return;
    const label = messageLabels[index] ?? "";
    const a = columnIndex.get(event.from)!;
    const b = columnIndex.get(event.to)!;
    if (a === b) {
      // The loop and its label hang to the right, and must clear the next header.
      const nextHalf = a + 1 < headerWidths.length ? headerWidths[a + 1]! / 2 : 0;
      const needed = SELF_LOOP + labelWidth(label) + nextHalf + 28;
      if (a < gaps.length) gaps[a] = Math.max(gaps[a]!, needed);
      else trailing = Math.max(trailing, needed);
      return;
    }
    // The label sits in the gap beside the sender, not across every lifeline
    // the message skips. That gap has to be wide enough on its own.
    const gapIndex = b > a ? a : a - 1;
    gaps[gapIndex] = Math.max(gaps[gapIndex]!, labelWidth(label) + 48);
  });

  const left = 40;
  const centers: number[] = [];
  participants.forEach((_, i) => {
    centers.push(i === 0 ? left + headerWidths[0]! / 2 : centers[i - 1]! + gaps[i - 1]!);
  });

  const headerTop = title ? 70 : 24;
  const headerBottom = headerTop + headerHeight;
  // Slack around each row. A 21-message exchange (device-flow) has to stay under
  // the 1350 px a 12 px label may occupy on a 1600x900 slide.
  const afterHeader = 24;
  const aboveLabel = 4;
  const afterRow = 12;
  let y = headerBottom + afterHeader;

  interface MessageRow {
    eventIndex: number;
    y: number;
  }
  const rows: MessageRow[] = [];
  const activations: { name: string; start: number; end: number; depth: number }[] = [];
  const openActivations = new Map<string, { start: number; depth: number }[]>();
  let lastMessageY: number | null = null;
  const roots: Frame[] = [];
  const frameStack: Frame[] = [];
  let pendingClose: Frame | null = null;

  const finishFrame = (frame: Frame): void => {
    frame.bottom = y;
    y += 14;
  };

  parsed.events.forEach((event, index) => {
    if (
      pendingClose &&
      !(event.kind === "blockStart" && (event.type === "else" || event.type === "and"))
    ) {
      finishFrame(pendingClose);
      pendingClose = null;
    }
    switch (event.kind) {
      case "message": {
        const label = messageLabels[index] ?? "";
        const isSelf = event.from === event.to;
        y += label && !isSelf ? labelHeight(label) + aboveLabel : 8;
        rows.push({ eventIndex: index, y });
        for (const frame of frameStack) {
          frame.participants.add(event.from);
          frame.participants.add(event.to);
          frame.messages.push(index);
        }
        lastMessageY = y;
        y += isSelf ? 22 + afterRow : afterRow;
        break;
      }
      case "activate": {
        const stack = openActivations.get(event.name) ?? [];
        stack.push({ start: lastMessageY ?? y, depth: stack.length });
        openActivations.set(event.name, stack);
        break;
      }
      case "deactivate": {
        const open = openActivations.get(event.name)?.pop();
        if (open)
          activations.push({
            name: event.name,
            start: open.start,
            end: Math.max(open.start + 16, (lastMessageY ?? y) + 8),
            depth: open.depth,
          });
        break;
      }
      case "blockStart": {
        if ((event.type === "else" || event.type === "and") && pendingClose) {
          const frame: Frame = pendingClose;
          pendingClose = null;
          y += 8;
          frame.sections.push({
            y,
            label: numbered(numbers[index], event.props.label ?? event.type)!,
          });
          y += 24;
          frameStack.push(frame);
          break;
        }
        const number = numbers[index];
        const frame: Frame = {
          type: event.type,
          props: event.props,
          ...(number ? { number } : {}),
          top: y,
          bottom: y,
          participants: new Set(),
          sections: [],
          messages: [],
          depth: frameStack.length,
          children: [],
        };
        (frameStack[frameStack.length - 1]?.children ?? roots).push(frame);
        frameStack.push(frame);
        y += 30;
        break;
      }
      case "blockEnd": {
        const frame = frameStack.pop();
        if (!frame) break;
        y += 10;
        if (
          frame.type === "alt" ||
          frame.type === "par" ||
          frame.type === "else" ||
          frame.type === "and"
        )
          pendingClose = frame;
        else finishFrame(frame);
        break;
      }
      default: {
        const exhaustive: never = event;
        throw new Error(`unknown event ${JSON.stringify(exhaustive)}`);
      }
    }
  });
  if (pendingClose) finishFrame(pendingClose);
  for (const frame of frameStack.reverse()) finishFrame(frame);
  for (const [name, stack] of openActivations) {
    for (const open of stack)
      activations.push({
        name,
        start: open.start,
        end: (lastMessageY ?? y) + 8,
        depth: open.depth,
      });
  }
  const bottomY = y + 10;

  const barEdge = (name: string, atY: number, towardRight: boolean): number => {
    const cx = centers[columnIndex.get(name)!]!;
    const active = activations.filter(
      (bar) => bar.name === name && bar.start <= atY && atY <= bar.end,
    );
    if (active.length === 0) return cx;
    const depth = Math.max(...active.map((bar) => bar.depth));
    const offset = depth * (BAR_WIDTH / 2);
    return towardRight ? cx + offset + BAR_WIDTH / 2 : cx + offset - BAR_WIDTH / 2;
  };

  const elements: DiagramElement[] = [];
  if (title)
    elements.push({
      tag: "Textbox",
      id: "title",
      text: title,
      x: left,
      y: 24,
      fontSize: 20,
      fontWeight: 700,
    });

  const frameSpan = (frame: Frame): { left: number; right: number } => {
    const childSpans = frame.children.map(frameSpan);
    const xs = [...frame.participants].map((name) => centers[columnIndex.get(name)!]!);
    let lo = xs.length ? Math.min(...xs) - 70 : left;
    let hi = xs.length ? Math.max(...xs) + 70 : centers[centers.length - 1]! + 70;
    // The title and section labels are drawn inside the frame. A self-message
    // label hangs past its lifeline, so the frame has to cover that too.
    const titleWidth = measureText(frameHeading(frame), 12, 600) + 36;
    hi = Math.max(hi, lo + titleWidth);
    for (const section of frame.sections)
      hi = Math.max(hi, lo + measureText(section.label, 12, 500) + 36);
    for (const index of frame.messages) {
      const event = parsed.events[index];
      if (!event || event.kind !== "message" || event.from !== event.to) continue;
      const cx = centers[columnIndex.get(event.from)!]!;
      hi = Math.max(hi, cx + SELF_LOOP + labelWidth(messageLabels[index] ?? "") + 36);
    }
    for (const span of childSpans) {
      lo = Math.min(lo, span.left - 12);
      hi = Math.max(hi, span.right + 12);
    }
    frame.left = lo;
    frame.right = hi;
    return { left: lo, right: hi };
  };
  roots.forEach(frameSpan);
  let frameCount = 0;
  const emitFrame = (frame: Frame): void => {
    const id = `frame-${++frameCount}`;
    const raw = resolveColor(frame.props.color) ?? DEFAULT_STROKE;
    const color = nearestMappableColor(raw);
    const group: GroupElement = {
      tag: "Group",
      id,
      x: frame.left!,
      y: frame.top,
      width: frame.right! - frame.left!,
      height: frame.bottom - frame.top,
      title: {
        text: frameHeading(frame),
        color: nearestMappableText(raw),
        fontSize: 12,
        ...(frame.props.icon ? { icon: frame.props.icon } : {}),
      },
      titleStyle: "tab",
      color,
      bgColor: nearestMappableFill(tint(raw, 0.95)),
      borderStyle: "solid",
      borderWidth: 1.2,
    };
    elements.push(group);
    frame.sections.forEach((section, index) => {
      elements.push({
        tag: "Divider",
        id: `${id}-section-${index + 1}`,
        start: [frame.left!, section.y],
        end: [frame.right!, section.y],
        color,
        lineStyle: "dashed",
        lineWidth: 1.2,
        label: section.label,
      });
    });
    frame.children.forEach(emitFrame);
  };
  roots.forEach(emitFrame);

  // Headers repeat under the last message so long diagrams stay readable at the bottom.
  const footerTop = bottomY + 6;
  participants.forEach((participant, i) => {
    const cx = centers[i]!;
    const raw = resolveColor(participant.props.color) ?? DEFAULT_STROKE;
    const color = nearestMappableColor(raw);
    const mode = participant.props.colorMode ?? parsed.colorMode;
    const bold = mode === "bold";
    const link = linkOf(participant.props);
    const header = (id: string, top: number): DiagramElement => ({
      tag: "Shape",
      id,
      shape: "rounded",
      x: cx - headerWidths[i]! / 2,
      y: top,
      width: headerWidths[i]!,
      height: headerHeight,
      color,
      bgColor: mode === "outline" ? "transparent" : bold ? color : nearestMappableFill(tint(raw, 0.88)),
      ...(participant.props.icon
        ? { icon: participant.props.icon, iconColor: bold ? "#FFFFFF" : color }
        : {}),
      texts: [
        {
          text: headerTexts[i]!,
          fontSize: HEADER_FONT,
          fontWeight: HEADER_WEIGHT,
          ...(bold ? { color: "#FFFFFF" } : {}),
        },
      ],
      ...(link ? { link } : {}),
    });
    elements.push(header(participant.id, headerTop), header(`${participant.id}-footer`, footerTop));
    elements.push({
      tag: "Divider",
      id: `${participant.id}-lifeline`,
      start: [cx, headerBottom],
      end: [cx, footerTop],
      // A tint of the participant color is not a house color, so a brand leaves it
      // in place and checkBrand reports it. Snap to a house stroke every brand maps.
      color: nearestMappableColor(tint(raw, 0.35)),
      lineStyle: "dashed",
      lineWidth: 1.2,
    });
  });

  activations.forEach((bar, index) => {
    const participant = parsed.participants.get(bar.name)!;
    const cx = centers[columnIndex.get(bar.name)!]!;
    const raw = resolveColor(participant.props.color) ?? DEFAULT_STROKE;
    elements.push({
      tag: "Shape",
      id: `${participant.id}-active-${index + 1}`,
      shape: "rectangle",
      x: cx - BAR_WIDTH / 2 + bar.depth * (BAR_WIDTH / 2),
      y: bar.start,
      width: BAR_WIDTH,
      height: bar.end - bar.start,
      color: nearestMappableColor(raw),
      bgColor: nearestMappableFill(tint(raw, 0.82)),
      borderWidth: 1.2,
      obstacle: false,
    });
  });

  // Center the label in the gap next to the sender. A label centered on the
  // whole arrow sits on every lifeline the message skips.
  const messageLabelX = (x1: number, x2: number, from: string, to: string): number => {
    const a = columnIndex.get(from)!;
    const b = columnIndex.get(to)!;
    const next = a + (b >= a ? 1 : -1);
    const lo = Math.min(x1, x2);
    const hi = Math.max(x1, x2);
    if (next < 0 || next >= centers.length || hi - lo < 24) return (x1 + x2) / 2;
    const mid = (centers[a]! + centers[next]!) / 2;
    const pad = Math.min(16, (hi - lo) / 4);
    return Math.min(hi - pad, Math.max(lo + pad, mid));
  };

  rows.forEach((row, index) => {
    const event = parsed.events[row.eventIndex] as Extract<Event, { kind: "message" }>;
    const label = messageLabels[row.eventIndex];
    const from = parsed.participants.get(event.from)!;
    const to = parsed.participants.get(event.to)!;
    const base = {
      tag: "Relationship" as const,
      id: `m${index + 1}`,
      from: from.id,
      to: to.id,
      lineStyle: event.style.dotted ? ("dashed" as const) : ("solid" as const),
      lineWidth: 1.5,
      startArrowhead: event.style.startArrow ? "triangle" : "none",
      endArrowhead: event.style.endArrow ? "triangle" : "none",
      ...(event.color ? { color: event.color } : {}),
      ...(label ? { label } : {}),
    };
    let relationship: RelationshipElement;
    if (event.from === event.to) {
      const x = barEdge(event.from, row.y, true);
      relationship = {
        ...base,
        points: [
          { x, y: row.y },
          { x: x + SELF_LOOP, y: row.y },
          { x: x + SELF_LOOP, y: row.y + 22 },
          { x, y: row.y + 22 },
        ],
        ...(label
          ? { labelPosition: { x: x + SELF_LOOP + 10 + labelWidth(label) / 2, y: row.y + 11 } }
          : {}),
      };
    } else {
      const rightward = columnIndex.get(event.to)! > columnIndex.get(event.from)!;
      const x1 = barEdge(event.from, row.y, rightward);
      const x2 = barEdge(event.to, row.y, !rightward);
      relationship = {
        ...base,
        points: [
          { x: x1, y: row.y },
          { x: x2, y: row.y },
        ],
        ...(label
          ? {
              labelPosition: {
                x: messageLabelX(x1, x2, event.from, event.to),
                y: row.y - labelHeight(label) / 2 - 3,
              },
            }
          : {}),
      };
    }
    elements.push(relationship);
  });

  if (parsed.legend) {
    // Self-message labels hang right of the last lifeline, past the points that bound the content.
    const bounds = contentBounds(elements);
    bounds.right = Math.max(bounds.right, (centers[centers.length - 1] ?? left) + Math.max(trailing, 120));
    bounds.top = headerTop;
    return {
      ...(title ? { title } : {}),
      layout: { mode: "fixed" },
      routing: { mode: "preserve" },
      source: { tool: "eraser", syntax: "sequence" },
      elements: placeLegend(elements, parsed.legend, { bounds, margin: { left, top: headerTop } }),
    };
  }

  return {
    ...(title ? { title } : {}),
    layout: { mode: "fixed" },
    routing: { mode: "preserve" },
    source: { tool: "eraser", syntax: "sequence" },
    elements,
  };
}
