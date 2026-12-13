import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { tempDir } from "../testFixtures.js";
import {
  cloudIconSlugs,
  cloudShortNames,
  didYouMean,
  explainMissingIcon,
  listIcons,
  resolveIcon,
  suggestIcons,
} from "./registry.js";
import { scopeIds } from "./svg.js";

describe("resolveIcon", () => {
  it.each([
    ["aws-eks", "aws:amazon-elastic-kubernetes-service"],
    ["aws-application-load-balancer", "aws:elastic-load-balancing-application-load-balancer"],
    ["aws-route-53-resolver", "aws:amazon-route-53-resolver"],
    ["aws-cloud", "aws:group-aws-cloud"],
    ["aws:kms", "aws:aws-key-management-service"],
    ["gcp-kubernetes-engine", "gcp:gke"],
    ["gcp-cloud-build", "gcp:cloud-build"],
    ["gcp-sql", "gcp:cloud-sql"],
    ["azure-key-vault", "azure:key-vaults"],
    ["azure:virtual-machine", "azure:virtual-machine"],
    ["lock", "lucide:lock"],
    ["check-square", "lucide:check-square"],
    ["tool", "lucide:wrench"],
    ["planetscale", "brand:planetscale"],
    ["temporal", "brand:temporal"],
    ["slack", "brand:slack"],
    ["gcp-cloud", "brand:googlecloud"],
    ["aws", "aws:group-aws-cloud-logo"],
    ["azure", "azure:azure-a"],
    ["kafka", "brand:apachekafka"],
  ])("resolves %s to %s", (reference, expected) => {
    expect(resolveIcon(reference)?.ref).toBe(expected);
  });

  it("returns null for unknown names", () => {
    expect(resolveIcon("definitely-not-an-icon")).toBeNull();
    expect(resolveIcon("aws:definitely-not-an-icon")).toBeNull();
  });

  it("paints lucide icons with strokes and brand marks with their color", () => {
    expect(resolveIcon("lock")?.paint).toEqual({ mode: "stroke" });
    expect(resolveIcon("brand:datadog")?.paint).toEqual({ mode: "fill", defaultColor: "#632CA6" });
    expect(resolveIcon("aws-s3")?.paint).toEqual({ mode: "native" });
  });

  it("loads custom svg and png files relative to the diagram", () => {
    const dir = tempDir("icons");
    writeFileSync(
      join(dir, "logo.svg"),
      '<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>',
    );
    writeFileSync(join(dir, "logo.png"), Buffer.from("89504e470d0a1a0a", "hex"));
    expect(resolveIcon("file:logo.svg", { baseDir: dir })).toMatchObject({
      viewBox: "0 0 10 10",
      provider: "file",
    });
    expect(resolveIcon("file:logo.png", { baseDir: dir })?.body).toContain(
      "data:image/png;base64,",
    );
    expect(resolveIcon("file:missing.svg", { baseDir: dir })).toBeNull();
  });

  it("refuses file icons outside the diagram's folder", () => {
    const root = tempDir("confine");
    const base = join(root, "diagrams");
    mkdirSync(join(base, "icons"), { recursive: true });
    const svg = '<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>';
    writeFileSync(join(root, "secret.svg"), svg);
    writeFileSync(join(base, "icons", "logo.svg"), svg);
    symlinkSync(join(root, "secret.svg"), join(base, "linked.svg"));
    symlinkSync(root, join(base, "up"));

    expect(resolveIcon("file:icons/logo.svg", { baseDir: base })?.viewBox).toBe("0 0 10 10");
    expect(resolveIcon("file:icons/../icons/logo.svg", { baseDir: base })).not.toBeNull();
    for (const reference of [
      "../secret.svg",
      "icons/../../secret.svg",
      join(root, "secret.svg"),
      "linked.svg",
      "up/secret.svg",
    ]) {
      expect(resolveIcon(`file:${reference}`, { baseDir: base }), reference).toBeNull();
    }
    expect(explainMissingIcon("file:../secret.svg", { baseDir: base })).toBe(
      `icon file "../secret.svg", which is outside the diagram's folder ${base}`,
    );
    expect(explainMissingIcon("file:linked.svg", { baseDir: base })).toBe(
      `icon file "linked.svg", which is outside the diagram's folder ${base}`,
    );
    expect(explainMissingIcon(`file:${join(root, "secret.svg")}`, { baseDir: base })).toBe(
      `icon file "${join(root, "secret.svg")}", but icon paths must be relative to the diagram file`,
    );
  });

  it("treats an unreadable svg as missing and reads single-quoted attributes", () => {
    const dir = tempDir("icons");
    writeFileSync(join(dir, "broken.svg"), "<svg><path d='M0 0'/>");
    writeFileSync(
      join(dir, "quoted.svg"),
      "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12'><path d='M0 0h12v12z'/></svg>",
    );
    expect(resolveIcon("file:broken.svg", { baseDir: dir })).toBeNull();
    expect(resolveIcon("data:image/svg+xml,%E0%A4%A")).toBeNull();
    expect(resolveIcon("file:quoted.svg", { baseDir: dir })?.viewBox).toBe("0 0 12 12");
  });

  it("strips scripts, event handlers, and outside links from custom svgs", () => {
    const dir = tempDir("icons");
    writeFileSync(
      join(dir, "hostile.svg"),
      '<svg viewBox="0 0 10 10" onload="alert(1)"><script>alert(2)</script>' +
        '<rect width="10" height="10" onclick="alert(3)" fill="url(https://example.com/x.svg#p)"/>' +
        '<image href="file:///etc/hosts" width="5" height="5"/><a xlink:href="javascript:alert(4)"><circle r="2"/></a>' +
        "<foreignObject><div>html</div></foreignObject></svg>",
    );
    const body = resolveIcon("file:hostile.svg", { baseDir: dir })!.body;
    expect(body).not.toMatch(/script|onload|onclick|https:|file:|javascript:|foreignObject/i);
    expect(body).toContain("<rect");
  });

  it("drops editor markup whose namespaces were declared on the dropped root", () => {
    const dir = tempDir("icons");
    writeFileSync(
      join(dir, "inkscape.svg"),
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ' +
        'xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd" ' +
        'xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" ' +
        'xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" viewBox="0 0 24 24">' +
        '<sodipodi:namedview id="view" inkscape:zoom="8"><inkscape:page width="24" height="24"/></sodipodi:namedview>' +
        "<sodipodi:guide position='0,0'/>" +
        "<metadata><rdf:RDF><rdf:Description/></rdf:RDF></metadata>" +
        '<defs><circle id="dot" cx="12" cy="12" r="10"/></defs>' +
        '<g inkscape:label="Layer 1" xmlns:x="urn:x"><use xlink:href="#dot" sodipodi:nodetypes="c"/>' +
        '<text xml:space="preserve" x="2" y="20">A:B</text></g></svg>',
    );
    const body = resolveIcon("file:inkscape.svg", { baseDir: dir })!.body;
    expect(body).not.toMatch(/sodipodi|inkscape|rdf:|metadata|xmlns/);
    expect(body).toContain('<use xlink:href="#dot"/>');
    expect(body).toContain('<text xml:space="preserve" x="2" y="20">A:B</text>');
    expect(body).toContain('<circle id="dot"');
  });

  it("scopes ids referenced with quoted url() and single-quoted hrefs", () => {
    const body = "<defs><linearGradient id='g'/></defs><rect fill=\"url('#g')\"/><use href='#g'/>";
    const scoped = scopeIds(body, "i1");
    expect(scoped).toContain('id="i1-g"');
    expect(scoped).toContain("url(#i1-g)");
    expect(scoped).toContain('href="#i1-g"');
  });

  it("points every short name at an icon that exists", () => {
    for (const provider of ["aws", "gcp", "azure"] as const) {
      const slugs = new Set(cloudIconSlugs(provider));
      for (const [short, slug] of Object.entries(cloudShortNames(provider))) {
        expect(slugs.has(slug), `${provider}:${short} -> ${slug}`).toBe(true);
      }
    }
  });
});

describe("listIcons", () => {
  it("searches every provider", () => {
    const refs = listIcons("kubernetes").map((icon) => icon.ref);
    expect(refs).toContain("aws:amazon-elastic-kubernetes-service");
    expect(refs).toContain("gcp:google-kubernetes-engine");
    expect(refs).toContain("azure:kubernetes-services");
    expect(refs).toContain("brand:kubernetes");
  });

  it("matches every word of a multi-word query", () => {
    const refs = listIcons("application load balancer").map((icon) => icon.ref);
    expect(refs).toContain("aws:elastic-load-balancing-application-load-balancer");
    expect(refs).not.toContain("aws:elastic-load-balancing-network-load-balancer");
  });

  it("lists exact name matches before partial ones", () => {
    expect(listIcons("lock")[0]?.ref).toBe("lucide:lock");
  });

  it("returns a new list each call, so a caller cannot empty the catalog", () => {
    const all = listIcons();
    const count = all.length;
    all.length = 0;
    expect(listIcons()).toHaveLength(count);
  });
});

describe("suggestIcons", () => {
  it.each([
    ["aws:lamda", ["aws:lambda"]],
    ["aws-lamda", ["aws:lambda"]],
    ["aws:secret-manager", ["aws:secrets-manager"]],
    ["azure:key-valt", ["azure:key-vault"]],
    ["gcp:cloud-rn", ["gcp:cloud-run"]],
    ["brand:githb", ["brand:github"]],
    ["brand:slcak", ["brand:slack"]],
    ["lucide:shield-chek", ["lucide:shield-check"]],
    ["githab", ["brand:github", "brand:gitlab"]],
    ["kubernets", ["brand:kubernetes"]],
  ])("suggests only the nearest names for %s, within the icon set it names", (typo, expected) => {
    expect(resolveIcon(typo)).toBeNull();
    expect(suggestIcons(typo)).toEqual(expected);
  });

  it("finds names in icon sets that bare names do not search", () => {
    expect(resolveIcon("bigquery")).toBeNull();
    expect(suggestIcons("bigquery")).toEqual(["gcp:bigquery"]);
  });

  it("falls back to names containing every word, and suggests nothing for names near no icon", () => {
    expect(suggestIcons("aws:sqs-queue")).toEqual(["aws:sqs"]);
    expect(suggestIcons("qqqqzzzz")).toEqual([]);
    expect(suggestIcons("ingest-worker")).toEqual([]);
  });

  it("still finds names one swap or one letter away in length", () => {
    expect(suggestIcons("lucide:lcok")).toEqual(["lucide:lock"]);
    expect(suggestIcons("aws:lambdaa")).toEqual(["aws:lambda"]);
    expect(suggestIcons("aws:lamba")).toEqual(["aws:lambda"]);
  });

  it("repeats a cached answer for the same reference without sharing it", () => {
    const first = suggestIcons("brand:stirpe");
    expect(first).toEqual(["brand:stripe"]);
    first.push("brand:changed");
    expect(suggestIcons(" Brand:Stirpe ")).toEqual(["brand:stripe"]);
  });

  it("phrases one, two, or three suggestions as a question", () => {
    expect(didYouMean(["a"])).toBe("did you mean a?");
    expect(didYouMean(["a", "b"])).toBe("did you mean a or b?");
    expect(didYouMean(["a", "b", "c"])).toBe("did you mean a, b, or c?");
  });
});

describe("explainMissingIcon", () => {
  it.each([
    ["aws:lamda", 'unknown icon "aws:lamda"; did you mean aws:lambda?'],
    ["qqqqzzzz", 'unknown icon "qqqqzzzz" (search with `diagram-kit icons <words>`)'],
    [
      "nope:thing",
      'icon "nope:thing", but "nope:" is not an icon set (use aws:, gcp:, azure:, brand:, lucide:, or file:)',
    ],
    [
      "File:logo.gif",
      'icon "File:logo.gif", but "File:" is not an icon set (use aws:, gcp:, azure:, brand:, lucide:, or file:)',
    ],
    [
      "https://example.com/logo.svg",
      'icon "https://example.com/logo.svg", but icons are never downloaded; save the image beside the diagram and use file:<path>',
    ],
    ["file:broken.svg", 'icon file "broken.svg", which is not a readable SVG'],
    ["file:logo.gif", 'icon file "logo.gif", which is not an SVG, PNG, JPEG, or WebP image'],
    ["data:image/svg+xml,%E0%A4%A", "an inline SVG icon that cannot be read"],
    ["data:image/gif;base64,R0lGOD", "an inline icon that is not an SVG, PNG, JPEG, or WebP image"],
  ])("explains %s", (reference, expected) => {
    const dir = tempDir("explain");
    writeFileSync(join(dir, "broken.svg"), "<svg><path d='M0 0'/>");
    writeFileSync(join(dir, "logo.gif"), "GIF89a");
    expect(resolveIcon(reference, { baseDir: dir })).toBeNull();
    expect(explainMissingIcon(reference, { baseDir: dir })).toBe(expected);
  });

  it("names the path it looked for a missing file at", () => {
    const dir = tempDir("explain");
    expect(explainMissingIcon("file:icons/logo.svg", { baseDir: dir })).toBe(
      `icon file "icons/logo.svg", which is not at ${join(dir, "icons/logo.svg")}`,
    );
  });
});
