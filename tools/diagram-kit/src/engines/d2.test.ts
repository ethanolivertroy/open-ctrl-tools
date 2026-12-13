import { mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, describe, expect, it } from "vitest";

import { loadBrand } from "../brand.js";
import { contrastRatio } from "../contrast.js";
import {
  D2_LAYOUTS,
  D2_VERSION,
  createD2Engine,
  d2ErrorMessage,
  d2IconReference,
  d2ThemeOverrides,
  describeD2,
} from "./d2.js";
import { renderWithEngine } from "./registry.js";
import { EngineInputError, EngineUnavailableError } from "./types.js";

const d2 = (text: string) => ({ kind: "text", language: "d2", text }) as const;

describe("d2IconReference", () => {
  it("accepts bundled icons, local files, and data images", () => {
    expect(d2IconReference("aws:lambda")).toEqual({ ok: true, ref: "aws:lambda" });
    expect(d2IconReference("lucide:lock")).toEqual({ ok: true, ref: "lucide:lock" });
    expect(d2IconReference("./icons/vault.svg")).toEqual({ ok: true, ref: "file:./icons/vault.svg" });
    expect(d2IconReference("file:./icons/vault.svg")).toEqual({ ok: true, ref: "file:./icons/vault.svg" });
    expect(d2IconReference("data:image/png;base64,AA==").ok).toBe(true);
  });

  it("refuses anything that would be fetched", () => {
    for (const reference of [
      "https://icons.terrastruct.com/aws/lambda.svg",
      "http://example.com/x.svg",
      "//cdn.example.com/x.svg",
      "ftp://example.com/x.svg",
      "wss://example.com/x",
      "file://server/share/x.svg",
    ]) {
      const lookup = d2IconReference(reference);
      expect(lookup.ok, reference).toBe(false);
      expect(!lookup.ok && lookup.reason).toMatch(/does not fetch anything/);
    }
    expect(d2IconReference("javascript:alert(1)")).toMatchObject({ ok: false, reason: expect.stringMatching(/uses "javascript:"/) });
  });
});

describe("d2ErrorMessage", () => {
  it("names the line and column for the entry file and keeps imported file names", () => {
    const raw = JSON.stringify([
      { range: "index.d2,0:13:13-0:14:14", errmsg: "index.d2:1:14: maps must be terminated with }" },
      { range: "lib/x.d2,1:0:0-1:1:1", errmsg: "lib/x.d2:2:1: unexpected text" },
    ]);
    expect(d2ErrorMessage(raw)).toBe("line 1, column 14: maps must be terminated with }\nlib/x.d2:2:1: unexpected text");
    expect(d2ErrorMessage("plain failure")).toBe("plain failure");
  });
});

describe("d2ThemeOverrides", () => {
  it("maps every D2 theme slot to the brand's palette and keeps text readable", () => {
    const brand = loadBrand("northwind");
    const overrides = d2ThemeOverrides(brand);
    const palette = new Set(Object.values(brand.palette).map((entry) => entry.hex));
    for (const [slot, color] of Object.entries(overrides)) {
      if (["N1", "N2", "N7", "B1", "B2"].includes(slot)) continue;
      expect(palette.has(color), `${slot} ${color}`).toBe(true);
    }
    expect(overrides).toMatchObject({ N1: brand.theme.textColor, N7: brand.theme.background, B1: brand.theme.lineColor });
    for (const slot of ["B3", "B4", "B5", "B6", "N4", "N5", "N6"])
      expect(contrastRatio(overrides[slot]!, brand.theme.textColor), slot).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(overrides.AA2!, brand.theme.background)).toBeGreaterThanOrEqual(4.5);
  });
});

describe("describeD2", () => {
  it("lists shapes by label and connections with their labels", () => {
    const text = describeD2({
      shapes: [
        { id: "user", label: "Employee" },
        { id: "corp.api", label: "API\ngateway" },
      ],
      connections: [{ src: "user", dst: "corp.api", label: "HTTPS" }],
    });
    expect(text).toBe("2 shapes: Employee, API gateway. Connections: Employee to API gateway (HTTPS).");
    expect(describeD2({})).toBe("");
  });
});

/**
 * A stand-in for the D2 package: an empty WASM module and a `wasm_exec.js`
 * whose Go program installs a fake `d2` global. It exercises the worker,
 * network lockdown, imports, and timeouts without the 92 MB package.
 */
function fakeD2(version = D2_VERSION): { dir: string; version: string } {
  const dir = mkdtempSync(join(tmpdir(), "fake-d2-"));
  writeFileSync(join(dir, "d2.wasm"), Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]));
  writeFileSync(
    join(dir, "wasm_exec.js"),
    `
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 60"><svg class="d2-1 d2-svg" width="120" height="60" viewBox="0 0 120 60"><rect x="0" y="0" width="120" height="60" fill="#FFFFFF"/><style type="text/css"><![CDATA[.d2-1 .fill-B6{fill:#F7F8FE}]]></style><rect class="shape fill-B6" x="10" y="10" width="40" height="40"/><image href="aws:lambda" x="60" y="10" width="40" height="40"/></svg></svg>';
const ok = (diagram) => JSON.stringify({ data: { diagram, renderOptions: { pad: 100 } } });
const fail = (errmsg) => JSON.stringify({ error: { message: JSON.stringify([{ errmsg }]) } });
globalThis.Go = class {
  constructor() { this.importObject = {}; }
  run() {
    globalThis.d2 = {
      compile(json) {
        const { fs } = JSON.parse(json);
        const text = fs["index.d2"];
        if (text === "hang") for (;;) {}
        if (text.startsWith("probe ")) {
          const url = text.slice(6);
          fetch(url).then(() => { globalThis.fetchResult = "fetched"; }, (error) => { globalThis.fetchResult = error.message; });
          const out = [];
          for (const make of [() => new XMLHttpRequest(), () => new WebSocket(url.replace("http", "ws")), () => new EventSource(url)]) {
            try { make(); out.push("made"); } catch (error) { out.push(error.message); }
          }
          out.push("fs:" + typeof globalThis.fs);
          return ok({ shapes: [{ id: "probe", label: out.join("|") }] });
        }
        if (text === "report") return ok({ shapes: [{ id: "report", label: String(globalThis.fetchResult) }] });
        if (text.startsWith("import ")) {
          const name = text.slice(7).trim();
          if (!(name in fs)) return fail('index.d2:1:1: failed to import "' + name + '": file does not exist');
          return ok({ shapes: [{ id: "imported", label: fs[name].trim() }] });
        }
        return ok({ shapes: [{ id: "a", label: "A" }], connections: [] });
      },
      render(json) {
        const label = (JSON.parse(json).diagram.shapes?.[0]?.label ?? "").replace(/[<&]/g, "");
        return JSON.stringify({ data: Buffer.from(SVG.replace("</svg></svg>", '<text x="5" y="55">' + label + "</text></svg></svg>")).toString("base64") });
      },
    };
  }
};
`,
  );
  return { dir, version };
}

describe("the d2 engine runtime (with a stand-in D2)", () => {
  const fake = fakeD2();
  const engine = createD2Engine({ locate: () => fake, timeoutMs: 1500 });
  afterAll(() => engine.dispose());

  it("reports the install command when the package is missing, and refuses a version it is not pinned to", async () => {
    const missing = createD2Engine({
      locate: () => {
        throw new EngineUnavailableError("d2", 'the optional "@d2lang/d2" package is not installed; run `npm run install-d2`');
      },
    });
    expect(await missing.status()).toEqual({
      available: false,
      reason: 'the optional "@d2lang/d2" package is not installed; run `npm run install-d2`',
    });
    await expect(missing.render(d2("a"))).rejects.toThrow(EngineUnavailableError);
    const drifted = createD2Engine({ locate: () => fakeD2("0.1.35") });
    expect(await drifted.status()).toMatchObject({
      available: false,
      reason: expect.stringMatching(/pinned to @d2lang\/d2 0\.1\.34 but 0\.1\.35 is installed; run `npm run install-d2`/),
    });
    expect(await engine.status()).toEqual({ available: true, version: D2_VERSION });
  });

  it("draws through the D2 pass and the shared normalize, inlining the bundled icon", async () => {
    const result = await engine.render(d2("a"), { format: "pdf" });
    expect(result.engine).toBe("d2");
    expect(result.svg).not.toMatch(/<style|CDATA|aws:lambda|<image/);
    expect(result.svg).toContain('fill="#F7F8FE"');
    expect(result.pdf!.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(result.notes).toEqual([]);
  });

  it("runs D2 with fetch, XMLHttpRequest, WebSocket, and EventSource disabled", async () => {
    let hits = 0;
    const server = createServer((_request, response) => {
      hits++;
      response.end("x");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/icon.svg`;
    const offline = "the D2 engine runs offline; network access is disabled";
    try {
      // The stand-in draws what each network API did inside the worker as the shape's label.
      const probe = await engine.render(d2(`probe ${url}`), { format: "svg" });
      expect(probe.svg).toContain(`>${offline}|${offline}|${offline}|fs:undefined</text>`);
      await new Promise((resolve) => setTimeout(resolve, 100));
      const report = await engine.render(d2("report"), { format: "svg" });
      expect(report.svg).toContain(`>${offline}</text>`);
      expect(hits).toBe(0);
    } finally {
      server.close();
    }
  });

  it("loads imports from the diagram's directory and refuses ones outside it", async () => {
    const root = mkdtempSync(join(tmpdir(), "d2-imports-"));
    const outside = mkdtempSync(join(tmpdir(), "d2-outside-"));
    mkdirSync(join(root, "lib"));
    writeFileSync(join(root, "lib", "net.d2"), "network\n");
    writeFileSync(join(outside, "secret.d2"), "secret\n");
    symlinkSync(join(outside, "secret.d2"), join(root, "lib", "link.d2"));
    await expect(engine.render(d2("import lib/net.d2"), { baseDir: root, format: "svg" })).resolves.toMatchObject({ engine: "d2" });
    await expect(engine.render(d2("import ../secret.d2"), { baseDir: root })).rejects.toThrow(/outside the diagram's directory/);
    await expect(engine.render(d2("import lib/link.d2"), { baseDir: root })).rejects.toThrow(/links outside the diagram's directory/);
    await expect(engine.render(d2("import lib/none.d2"), { baseDir: root })).rejects.toThrow(/does not exist next to the diagram/);
    await expect(engine.render(d2("import lib/net.d2"))).rejects.toThrow(/needs the diagram to be read from a file/);
  });

  it("stops a D2 call that runs past the timeout and starts a fresh worker for the next one", async () => {
    await expect(engine.render(d2("hang"))).rejects.toThrow(/longer than 2 s and was stopped/);
    await expect(engine.render(d2("a"), { format: "svg" })).resolves.toMatchObject({ engine: "d2" });
  });
});

const installed = (() => {
  try {
    createRequire(import.meta.url).resolve("@d2lang/d2");
    return true;
  } catch {
    return false;
  }
})();

describe.skipIf(!installed)("the d2 engine (with @d2lang/d2 installed)", () => {
  const arch = `direction: right
user: Employee {shape: person}
corp: Corp VPC {
  api: API gateway
  db: HR DB {shape: cylinder}
  api -> db: TLS
}
idp: Okta
user -> corp.api: HTTPS
corp.api -> idp: OIDC
`;

  it("lays out with dagre, ELK, and TALA, and lets --layout override the file's layout-engine", async () => {
    const sizes = new Set<string>();
    for (const layout of D2_LAYOUTS) {
      const result = await renderWithEngine("d2", d2(arch), { format: "svg", layout });
      sizes.add(`${result.width}x${result.height}`);
      expect(result.svg).not.toMatch(/<style|<mask|<marker|CDATA/);
    }
    expect(sizes.size).toBe(3);
    const fromFile = await renderWithEngine("d2", d2(`vars: {d2-config: {layout-engine: elk}}\n${arch}`), { format: "svg" });
    const elk = await renderWithEngine("d2", d2(arch), { format: "svg", layout: "elk" });
    expect([fromFile.width, fromFile.height]).toEqual([elk.width, elk.height]);
  });

  it("draws TALA with no license text or watermark: the same elements as dagre, and only the diagram's labels", async () => {
    const tags = (svg: string) =>
      [...svg.matchAll(/<([a-zA-Z]+)[\s>/]/g)].reduce<Record<string, number>>((counts, [, tag]) => {
        counts[tag!] = (counts[tag!] ?? 0) + 1;
        return counts;
      }, {});
    const tala = await renderWithEngine("d2", d2(arch), { format: "svg", layout: "tala" });
    const dagre = await renderWithEngine("d2", d2(arch), { format: "svg", layout: "dagre" });
    expect(tags(tala.svg)).toEqual(tags(dagre.svg));
    expect(tala.svg).not.toMatch(/licen[cs]e|watermark|terrastruct|tala/i);
    const labels = [...tala.svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map(([, text]) => text);
    expect(labels.length).toBeGreaterThan(0);
    for (const label of labels) expect(arch).toContain(label);
    expect(tala.notes).toEqual([]);
  });

  it("writes a vector PDF with real text for a sequence diagram and an ERD", async () => {
    const sequence = "shape: sequence_diagram\nuser: Employee\napp: App\nuser -> app: GET /payroll\napp -> user: 200 OK";
    const erd = "users: {shape: sql_table; id: int {constraint: primary_key}}\ngrants: {shape: sql_table; user_id: int {constraint: foreign_key}}\ngrants.user_id -> users.id";
    for (const text of [sequence, erd]) {
      const result = await renderWithEngine("d2", d2(text), { format: "pdf" });
      expect(result.pdf!.includes(Buffer.from("/Subtype /Image"))).toBe(false);
      expect(result.pdf!.includes(Buffer.from("/FontFile2"))).toBe(true);
      expect(result.notes).toEqual([]);
    }
  });

  it("reports D2 syntax errors by line and column", async () => {
    await expect(renderWithEngine("d2", d2("a -> b: oops {\n"))).rejects.toThrow(
      new EngineInputError("d2", "line 1, column 14: maps must be terminated with }"),
    );
  });

  it("refuses remote icons before drawing and inlines bundled and local ones", async () => {
    await expect(renderWithEngine("d2", d2("a: {icon: https://icons.terrastruct.com/aws/lambda.svg}"))).rejects.toThrow(
      /a: icon "https:\/\/icons\.terrastruct\.com\/aws\/lambda\.svg" is a URL, and diagram-kit does not fetch anything/,
    );
    await expect(renderWithEngine("d2", d2('a: {icon: "//cdn.example.com/x.svg"}'))).rejects.toThrow(/does not fetch anything/);
    await expect(renderWithEngine("d2", d2("a: {icon: aws:not-a-real-icon}"))).rejects.toThrow(/^a: /);
    const dir = mkdtempSync(join(tmpdir(), "d2-icon-"));
    writeFileSync(join(dir, "vault.svg"), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="#123456"/></svg>');
    const result = await renderWithEngine("d2", d2("fn: {icon: aws:lambda}\nv: Vault {icon: ./vault.svg}\nfn -> v"), {
      baseDir: dir,
      format: "png",
    });
    expect(result.svg).not.toMatch(/<image|aws:lambda|vault\.svg/);
    expect(result.svg).toContain('fill="#123456"');
  });

  it("follows relative imports inside the diagram's directory", async () => {
    const dir = mkdtempSync(join(tmpdir(), "d2-real-imports-"));
    mkdirSync(join(dir, "lib"));
    writeFileSync(join(dir, "lib", "net.d2"), "edge: Edge proxy\n");
    const result = await renderWithEngine("d2", d2("...@lib/net\napp -> edge"), { baseDir: dir, format: "svg" });
    expect(result.svg).toContain(">Edge proxy</text>");
    await expect(renderWithEngine("d2", d2("x: @../outside"), { baseDir: dir })).rejects.toThrow(/outside the diagram's directory/);
  });

  it("draws in a brand's palette and names colors the source sets outside it", async () => {
    const brand = loadBrand("northwind");
    const palette = new Set(Object.values(brand.palette).map((entry) => entry.hex));
    const plain = await renderWithEngine("d2", d2(arch), { format: "svg", brand: "northwind" });
    expect(plain.notes).toEqual([]);
    for (const [, color] of plain.svg.matchAll(/\s(?:fill|stroke)="(#[0-9A-F]{6})"/g))
      expect(palette.has(color!) || Object.values(brand.theme).includes(color!), color).toBe(true);
    const red = await renderWithEngine("d2", d2('a: {style.fill: "#dc2626"}'), { format: "svg", brand: "northwind" });
    expect(red.notes).toEqual(["1 color is not in the Northwind palette: #DC2626"]);
  });

  it("notes what it does not draw: other boards and sketch mode", async () => {
    const result = await renderWithEngine("d2", d2("vars: {d2-config: {sketch: true}}\na -> b\nlayers: {detail: {c -> d}}"), {
      format: "svg",
    });
    expect(result.notes).toEqual([
      "drew the root board only; D2 layers are not drawn",
      "D2 sketch mode is off: its hand-drawn strokes use filters PDF cannot draw",
    ]);
  });

  it("draws every example in examples/d2 with no notes", async () => {
    const dir = fileURLToPath(new URL("../../examples/d2/", import.meta.url));
    const files = readdirSync(dir).filter((name) => name.endsWith(".d2"));
    expect(files.length).toBeGreaterThanOrEqual(3);
    for (const name of files) {
      const result = await renderWithEngine("d2", d2(readFileSync(join(dir, name), "utf8")), { baseDir: dir, format: "svg" });
      expect(result.notes, name).toEqual([]);
    }
  });

  it("leaves the background out for --transparent", async () => {
    const result = await renderWithEngine("d2", d2("a -> b"), { format: "svg", background: false });
    expect(result.svg).not.toMatch(/fill="#FFFFFF"/);
  });
});
