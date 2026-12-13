import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { checkLayout } from "./check.js";
import {
  deriveDurations,
  detectIncidentKind,
  formatClock,
  formatDuration,
  importIncidentText,
  importPagerDutyLog,
  importSlackExport,
  layoutIncidentTimeline,
  parseIncidentTimelineText,
  parseTimestamp,
} from "./incidentTimeline.js";
import { layoutDiagram } from "./layout.js";
import { renderDiagram } from "./index.js";
import type { DiagramElement } from "./schema.js";

const examples = join(dirname(fileURLToPath(import.meta.url)), "..", "examples", "incidents");
const read = (name: string): string => readFileSync(join(examples, name), "utf8");

function texts(elements: DiagramElement[]): string[] {
  return elements.flatMap((element) => {
    switch (element.tag) {
      case "Textbox":
        return [element.text];
      case "Shape":
        return [...(element.texts ?? []).map((text) => text.text), element.text ?? ""].filter(Boolean);
      case "Group":
        return [typeof element.title === "string" ? element.title : (element.title?.text ?? "")];
      case "Divider":
        return element.label ? [element.label] : [];
      case "Icon":
      case "Relationship":
        return [];
      default: {
        const exhaustive: never = element;
        throw new Error(`unknown element ${JSON.stringify(exhaustive)}`);
      }
    }
  });
}

function elementBox(element: DiagramElement): { x: number; y: number } | undefined {
  if (element.tag === "Shape" || element.tag === "Textbox" || element.tag === "Group") {
    return { x: element.x ?? 0, y: element.y ?? 0 };
  }
  return undefined;
}

describe("incident timeline timestamps", () => {
  it("reads a naive time in the declared zone and keeps an offset as an instant", () => {
    const zone = "America/Los_Angeles";
    const naive = parseTimestamp("2026-03-14T02:14:00", zone);
    const zoned = parseTimestamp("2026-03-14T02:14:00-07:00", zone);
    const utc = parseTimestamp("2026-03-14T09:14:00Z", zone);
    expect(naive).toBe(zoned);
    expect(naive).toBe(utc);
    expect(formatClock(naive, zone)).toBe("02:14");
    expect(formatClock(parseTimestamp("2026-03-14T02:14:00-05:00", zone), zone)).toBe("00:14");
  });

  it("rejects a skipped hour and a repeated hour unless the offset is written out", () => {
    expect(() => parseTimestamp("2026-03-08T02:30:00", "America/Los_Angeles")).toThrow(/does not occur/);
    expect(() => parseTimestamp("2026-11-01T01:30:00", "America/Los_Angeles")).toThrow(/happens twice/);
    expect(parseTimestamp("2026-03-08T02:30:00-08:00", "America/Los_Angeles")).toBeTypeOf("number");
  });

  it("rejects an unknown zone and an abbreviation that hides the real zone", () => {
    expect(() =>
      parseIncidentTimelineText(
        "title: X\ntimezone: Not/AZone\nevents:\n  - at: 2026-03-14T02:14:00Z\n    lane: triage\n    label: hi\n",
      ),
    ).toThrow(/IANA/);
    expect(() =>
      parseIncidentTimelineText(
        "title: X\ntimezone: PST\nevents:\n  - at: 2026-03-14T02:14:00Z\n    lane: triage\n    label: hi\n",
      ),
    ).toThrow(/America\/Los_Angeles/);
  });
});

describe("incident timeline input", () => {
  const yaml = read("checkout-outage.timeline.yaml");

  it("reads the YAML fixture and the same document as JSON", () => {
    const fromYaml = parseIncidentTimelineText(yaml);
    const fromJson = parseIncidentTimelineText(
      JSON.stringify({
        title: fromYaml.title,
        timezone: fromYaml.timezone,
        severity: fromYaml.severity,
        startedAt: fromYaml.startedAt,
        breakAfter: "45m",
        milestones: fromYaml.milestones,
        events: fromYaml.events,
      }),
    );
    expect(fromJson.events.map((event) => event.at)).toEqual(fromYaml.events.map((event) => event.at));
    expect(fromYaml.lanes.map((lane) => lane.id)).toEqual([
      "detection",
      "triage",
      "comms",
      "mitigation",
      "recovery",
    ]);
    expect(fromYaml.breakAfterMs).toBe(45 * 60 * 1000);
    const bare = parseIncidentTimelineText(
      'title: Bare\ntimezone: UTC\nbreakAfter: 45\nmilestones:\n  detected: "2026-03-14T00:00:00Z"\n',
    );
    expect(bare.breakAfterMs).toBe(45 * 60 * 1000);
    const sameColumn = parseIncidentTimelineText(`title: Same column
timezone: UTC
lanes:
- id: detection
  label: Detection
events:
- at: "2026-03-14T09:00:00Z"
  lane: detection
  label: Page
milestones:
  detected: "2026-03-14T09:00:00Z"
`);
    expect(sameColumn.lanes.map((lane) => lane.id)).toEqual(["detection"]);
    expect(sameColumn.events).toHaveLength(1);
    expect(sameColumn.events[0]?.label).toBe("Page");
    expect(sameColumn.milestones.detected).toBe("2026-03-14T09:00:00Z");
    expect(importIncidentText(yaml, { title: "Renamed outage" }).title).toBe("Renamed outage");
  });

  it("derives time to detect and time to mitigate from the milestones", () => {
    const spans = deriveDurations(parseIncidentTimelineText(yaml));
    const byLabel = Object.fromEntries(spans.map((span) => [span.label, span.text]));
    expect(byLabel["Time to detect"]).toBe("3m");
    expect(byLabel["Time to declare"]).toBe("8m");
    expect(byLabel["Time to mitigate"]).toBe("2h 56m");
    expect(byLabel["Time to resolve"]).toBe("4h 26m");
    expect(byLabel["Time to recover"]).toBe("1h 30m");
  });

  it("omits time to detect when impact start is absent and rejects a negative span", () => {
    const open = parseIncidentTimelineText(
      "title: Open\ntimezone: UTC\nmilestones:\n  detected: 2026-03-14T09:14:00Z\n  mitigated: 2026-03-14T10:00:00Z\n",
    );
    expect(deriveDurations(open).map((span) => span.label)).toEqual(["Time to mitigate"]);
    const reversed = parseIncidentTimelineText(
      "title: Reversed\ntimezone: UTC\nstartedAt: 2026-03-14T12:00:00Z\nmilestones:\n  detected: 2026-03-14T09:00:00Z\n",
    );
    expect(() => deriveDurations(reversed)).toThrow(/Time to detect is negative/);
  });
});

describe("incident log importers", () => {
  it("classifies a Slack export and drops the join message", () => {
    expect(detectIncidentKind(JSON.parse(read("checkout-outage.slack.json")))).toBe("slack");
    const timeline = importSlackExport(JSON.parse(read("checkout-outage.slack.json")), {
      timezone: "America/Los_Angeles",
    });
    expect(timeline.title).toBe("Incident channel inc-checkout-0314");
    expect(timeline.events).toHaveLength(7);
    expect(timeline.events.map((event) => event.lane)).toEqual([
      "detection",
      "triage",
      "comms",
      "mitigation",
      "mitigation",
      "comms",
      "recovery",
    ]);
    expect(timeline.milestones.detected).toBe("2026-03-14T09:14:00.000Z");
    expect(timeline.milestones.declared).toBe("2026-03-14T09:22:00.000Z");
    expect(timeline.milestones.mitigated).toBe("2026-03-14T12:10:00.000Z");
    expect(timeline.milestones.resolved).toBe("2026-03-14T13:40:00.000Z");
    expect(timeline.events[1]?.actor).toBe("Ada");
    const shown = texts(layoutIncidentTimeline(timeline).elements).join("\n");
    expect(shown).toContain("PagerDuty: page:");
    expect(shown).not.toContain("PagerDuty: PagerDuty");
    expect(shown).toContain("Ada: declares SEV-1");
    expect(timeline.notes.join(" ")).toMatch(/America\/Los_Angeles/);
    expect(deriveDurations(timeline).some((span) => span.label === "Time to detect")).toBe(false);
  });

  it("reads a PagerDuty log and does not treat created_at as impact start", () => {
    expect(detectIncidentKind(JSON.parse(read("checkout-outage.pagerduty.json")))).toBe("pagerduty");
    const timeline = importPagerDutyLog(JSON.parse(read("checkout-outage.pagerduty.json")), {
      timezone: "America/Los_Angeles",
    });
    expect(timeline.title).toBe("Checkout API outage");
    expect(timeline.severity).toBe("high");
    expect(timeline.events[0]?.lane).toBe("detection");
    expect(timeline.events[0]?.milestone).toBe("detected");
    expect(timeline.events.find((event) => event.milestone === "resolved")?.lane).toBe("recovery");
    expect(timeline.events.find((event) => event.label.includes("Status page"))?.lane).toBe("comms");
    expect(timeline.milestones.mitigated).toBe("2026-03-14T12:10:00.000Z");
    expect(timeline.startedAt).toBeUndefined();
    expect(timeline.notes.join(" ")).toMatch(/Time to detect is omitted/);
  });

  it("detects kind from the file when the caller does not pass one", () => {
    const timeline = importIncidentText(read("checkout-outage.timeline.yaml"));
    expect(timeline.origin).toBe("timeline");
    expect(timeline.severity).toBe("SEV-1");
  });
});

describe("incident timeline layout", () => {
  const timeline = parseIncidentTimelineText(read("checkout-outage.timeline.yaml"));

  it("collapses the long quiet stretches and keeps the real durations", () => {
    const diagram = layoutIncidentTimeline(timeline);
    const again = layoutIncidentTimeline(timeline);
    expect(JSON.stringify(again)).toBe(JSON.stringify(diagram));
    const shown = texts(diagram.elements);
    expect(shown).toContain("Time to detect 3m");
    expect(shown).toContain("Time to mitigate 2h 56m");
    expect(shown.some((text) => text.includes("America/Los_Angeles") && text.includes("UTC-07:00"))).toBe(true);
    expect(shown).toContain("2h 22m omitted");
    expect(shown).toContain("1h 18m omitted");
    const cards = diagram.elements.filter(
      (element) => element.tag === "Shape" && element.shape === "rounded",
    );
    const at = (label: string): number => {
      const card = cards.find(
        (element) => element.tag === "Shape" && element.texts?.some((text) => text.text.includes(label)),
      );
      return elementBox(card!)!.x;
    };
    const during = at("Rollback of checkout-api") ;
    const after = at("Rollback finished");
    expect(after - during).toBeLessThan(220);
    expect(formatDuration(142 * 60 * 1000)).toBe("2h 22m");
  });

  it("packs lane cards in time order when the file lists a later event first", () => {
    const reversed = parseIncidentTimelineText(`title: Reversed
timezone: UTC
breakAfter: 24h
events:
  - at: "2026-03-14T12:00:00Z"
    lane: triage
    label: Later note
  - at: "2026-03-14T09:00:00Z"
    lane: triage
    label: Earlier note
  - at: "2026-03-14T09:01:00Z"
    lane: detection
    label: Nearby page
`);
    const cards = layoutIncidentTimeline(reversed).elements.filter(
      (element) => element.tag === "Shape" && element.shape === "rounded",
    );
    const box = (label: string) => {
      const card = cards.find(
        (element) => element.tag === "Shape" && element.texts?.some((text) => text.text.includes(label)),
      );
      return elementBox(card!);
    };
    expect(box("Earlier note")!.y).toBe(box("Later note")!.y);
    expect(box("Later note")!.x).toBeGreaterThan(box("Earlier note")!.x);
  });

  it("keeps the impact mark an oval when it shares a tick with a milestone", () => {
    const timeline = parseIncidentTimelineText(`title: Shared
timezone: UTC
startedAt: "2026-03-14T09:00:00Z"
milestones:
  detected: "2026-03-14T09:00:00Z"
  resolved: "2026-03-14T11:00:00Z"
events:
  - at: "2026-03-14T09:00:00Z"
    lane: detection
    label: Page
`);
    const marks = layoutIncidentTimeline(timeline).elements.filter(
      (element) => element.tag === "Shape" && (element.shape === "oval" || element.shape === "diamond"),
    );
    expect(marks.filter((element) => element.tag === "Shape" && element.shape === "oval")).toHaveLength(1);
    expect(marks.filter((element) => element.tag === "Shape" && element.shape === "diamond")).toHaveLength(1);
    expect(texts(layoutIncidentTimeline(timeline).elements).join("\n")).toContain("impact · detected");
  });

  it("names both offsets when the span crosses a clock change", () => {
    const crossed = parseIncidentTimelineText(`title: Clock change
timezone: America/Los_Angeles
events:
  - at: "2026-03-08T01:30:00-08:00"
    lane: detection
    label: Page before the change
  - at: "2026-03-08T03:30:00-07:00"
    lane: triage
    label: Still investigating after the change
`);
    const shown = texts(layoutIncidentTimeline(crossed).elements).join("\n");
    expect(shown).toContain("UTC-08:00");
    expect(shown).toContain("UTC-07:00");
    expect(shown).toContain("PST");
    expect(shown).toContain("PDT");
  });

  it("renders the fixture with no layout warnings", async () => {
    const diagram = layoutIncidentTimeline(timeline);
    const layout = await layoutDiagram(diagram);
    expect(checkLayout(diagram, layout)).toEqual([]);
    const rendered = await renderDiagram(diagram, { format: "png" });
    expect(rendered.issues).toEqual([]);
    expect(rendered.png?.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    const pdf = await renderDiagram(diagram, { format: "pdf" });
    expect(pdf.pdf?.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(rendered.svg).toContain("Checkout API outage");
    expect(rendered.svg).toContain("Time to detect 3m");
  });
});
