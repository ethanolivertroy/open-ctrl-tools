# diagram-kit

Architecture and data-flow diagrams as code. A diagram is a JSON file; the
CLI lays it out, routes the connectors, checks the result, and writes SVG,
PNG, or PDF. Mermaid, Graphviz DOT, DBML, and PlantUML files and Vega-Lite
chart specs render too, with a choice of drawing [engines](#engines). Everything runs locally: icons and fonts ship in this package, and there
is no network call and no SaaS account, so diagram content never leaves the
machine.

It works as a local, offline alternative to SaaS diagramming tools such as
Eraser. Eraser freeform diagrams import with their positions and routes intact,
and Eraser's cloud architecture, flow chart, sequence, entity-relationship,
BPMN, and attack-tree diagram-as-code syntaxes import and lay out locally.
Mermaid flowcharts and sequence diagrams import, Structurizr DSL (C4)
workspaces import one view at a time without Java, incident timelines import
from YAML, JSON, a Slack export, or a PagerDuty log, and draw.io files import
and export.

## Quick start

Run these from the `diagram-kit` directory (or link `bin/diagram-kit` onto your
`PATH`).

```bash
npm ci                                                     # once per checkout
./bin/diagram-kit init /tmp/payments.json                  # fictional starter; replace every element
./bin/diagram-kit render /tmp/payments.json --strict       # writes /tmp/payments.png next to it
./bin/diagram-kit check /tmp/payments.json                 # overlaps, bad references, unknown icons
```

`diagram-kit` is not on your `PATH` unless you put it there. The rest of
this README writes `diagram-kit` for `./bin/diagram-kit`; the script follows
symlinks, so you can link it onto your `PATH`. `init` prints the render
command with the path that works from your current directory.

`render` options: `-o` output path (`.png`, `.svg`, or `.pdf`, `.drawio` with
`--engine drawio`, or a directory for several inputs), `-f png`, `-f svg`,
`-f pdf`, or `-f drawio` when `-o` is a directory or left out (the default is
the engine's first format: PNG, or `.drawio` for `drawio`),
`--engine` (see [Engines](#engines); default `native`),
`--scale` PNG density (greater than 0 and at most 8; default 2, and 3
matches Eraser's top export quality),
`--transparent`, `--reroute` (ignore stored routes), `--strict` (warnings
fail the run), `-q` (print errors only).

### While you edit

```bash
diagram-kit watch /tmp/payments.json -o /tmp/payments.svg
```

`watch` takes the same options as `render` except `--strict`. It renders
once, then rewrites the output file every time you save the JSON, and runs
until you press Ctrl-C. It opens no viewer and serves no preview; open the
output file yourself. If the first render fails (a missing file, bad JSON,
an invalid diagram), it prints the error and exits 1 instead of watching.
Scripts and agents should use `render --strict`, which exits.

## Engines

An engine is what turns the source into a picture or a file. Pick one per
command with `--engine <name>`; `diagram-kit engines` lists them and whether
each is installed, and `diagram-kit engines <name>` shows what one reads and
writes.

| Engine | Reads | Writes | Use it when |
| --- | --- | --- | --- |
| `native` (default) | diagram JSON; Mermaid flowchart and sequence | PNG, SVG, PDF | You need GRC metadata, `check --for-audit`, layout checks, `diff`, `--reroute`, or audit sidecars. These work on diagram-kit's JSON model, which `native` builds in full. |
| `pele` | 32 Mermaid kinds, including flowchart, sequence, C4, state, class, ER, gantt, and pie | PNG, SVG, PDF | You have Mermaid source and want it drawn as written, including kinds `native` does not import. |
| `drawio` | diagram JSON; Mermaid flowchart and sequence; `.drawio` | `.drawio` (default), PNG, SVG, PDF | Someone will edit the result by hand in draw.io, or you have a `.drawio` file to draw. |
| `graphviz` | Graphviz DOT (`.dot`, `.gv`) | PNG, SVG, PDF | A tool wrote DOT: pytm (`--dfd`) and Threagile data flows, `terraform graph`, Structurizr exports, dependency and call graphs, state machines. |
| `d2` | D2 (`.d2`) | PNG, SVG, PDF | You have D2 source, or want nested containers (accounts, VPCs, trust boundaries), a sequence diagram, or SQL tables laid out by dagre, ELK, or TALA. Optional install. |
| `dbml` | DBML (`.dbml`) | PNG, SVG, PDF | You have a database schema or data inventory in DBML and want an entity-relationship diagram with the personal-data columns marked. |
| `plantuml` | PlantUML (`.puml`, `.plantuml`) | PNG, SVG, PDF | You have PlantUML source, or want detailed sequence diagrams or C4 drawn from the bundled C4-PlantUML library. Needs `java` on `PATH`. |
| `vega` | Vega-Lite (`.vl.json`) and Vega (`.vg.json`) specs with inline data | PNG, SVG, PDF | The picture is a chart: a findings trend, an SLA burn-down, control coverage over time, a Gantt-style remediation timeline, bars, or a heatmap. |

```bash
diagram-kit render flow.mmd --engine pele -o flow.svg
diagram-kit render c4.mmd --engine pele -o c4.pdf --brand northwind
diagram-kit check flow.mmd --engine pele      # reports whether each file compiles
diagram-kit render payments.json --engine drawio            # writes payments.drawio
diagram-kit render vendor.drawio --engine drawio -o vendor.svg
diagram-kit render tm.dot --engine graphviz -o tm.pdf --brand northwind
terraform graph > infra.dot && diagram-kit render infra.dot --engine graphviz
diagram-kit render examples/d2/payroll-dfd.d2 --engine d2 --layout elk
diagram-kit render examples/dbml/hr-data-inventory.dbml --engine dbml -o hr.png
diagram-kit render access-review.puml --engine plantuml -o access-review.svg
diagram-kit render evidence-c4.puml --engine plantuml -o evidence-c4.pdf --brand northwind
diagram-kit render examples/charts/sla-burndown.vl.json --engine vega -o burndown.pdf
```

`--layout <name>` picks the layout algorithm on an engine that has several
(`diagram-kit engines <name>` lists them); on any other engine it is refused.
Graphviz takes its layout from the graph's `layout` attribute instead.

Structurizr DSL is an importer, not an engine: `render`, `check`, `diff`, and
`export-drawio` read a `.dsl` file directly by importing one view into
diagram-kit JSON in memory (see
[Importing Structurizr DSL](#importing-structurizr-dsl-c4)). An engine that
reads DOT, D2, or PlantUML instead gets the view in that language, so
`render workspace.dsl --view Containers --engine graphviz` draws it with
Graphviz, `--engine d2` with D2, and `--engine plantuml` with PlantUML.
`diagram-kit importers` lists every importer and the command that
runs it.

Features an engine lacks are refused, not skipped. `check --for-audit`,
`render --audit-sidecar`, `--reroute`, `check --page`, `diff`, and
`export-drawio` with `--engine pele`, `graphviz`, `d2`, `plantuml`, or `vega`
exit 1 and name the engines that have the feature; `diff` and `export-drawio`
on a `.puml` file say it has to be redrawn as diagram JSON. `check` on
`pele`, `graphviz`, `d2`, `plantuml`, or `vega` prints a note that the engine
has no layout checks and reports only whether each file compiles. A Mermaid kind `native` cannot
import (`pie`, `C4Context`) fails with a caret under the header and the hint
`try --engine pele`. Asking `native` or `pele` for `.drawio` output, or
`native` to draw a `.drawio` file, says to use `--engine drawio`; `native` on
a `.dot` or `.gv` file says to use `--engine graphviz`, on a `.d2` file
`--engine d2`, on a `.puml` or `.plantuml` file `--engine plantuml`, and on
a `.vl.json` or `.vg.json` file `--engine vega`.
A `.dbml` file without `--engine dbml` says to use it, and the `dbml`
engine refuses the same model-only features as `pele`.

**draw.io** is the [`export-drawio`](#exporting-to-drawio) writer and the
[`import-drawio`](#importing-from-drawio) reader behind one engine; draw.io
itself does not run here. diagram-kit lays the diagram out, applies
`--brand`, and writes positions draw.io keeps when the file is opened. It has
layout checks, `--reroute`, and `check --page`, but not `check --for-audit`,
audit sidecars, or `diff`, because GRC audit metadata does not survive the
round trip through draw.io. Drawing a `.drawio` as SVG, PNG, or PDF goes
through the importer, so stencil shapes come out as plain boxes; rewriting a
`.drawio` as `.drawio` prints a note that styling the importer does not read
is dropped. For a diagram drawn by hand in draw.io from the start, edit the
`.drawio` file directly in diagrams.net or the draw.io desktop app.

**DBML** draws [DBML](https://dbml.dbdiagram.io/docs/), dbdiagram.io's schema
language, with
[`@softwaretechnik/dbml-renderer`](https://github.com/softwaretechnik-berlin/dbml-renderer)
1.0.31 (ISC licensed), an optional dependency pinned to that exact version. It
parses and checks the schema, writes Graphviz DOT, and lays it out with the
Graphviz WebAssembly build that package bundles, all in-process with no
network access. On top of the renderer's tables and references it adds:

- **PII columns.** A column tagged `[pii]` or `[pii: 'contact']`, or with a
  note that starts with `PII` (`note: 'PII: free text'`), gets a tinted row and
  a `PII` badge with its category. A legend above the diagram counts them.
- **Table notes** (`Note: 'Owner: People Ops. Retention: 7 years.'`) as a
  footer row, which is where a data inventory keeps owner and retention.
- The DBML `Project` note (or name) as the title, `TableGroup`s as shaded
  groups, enums as small tables, and a `--brand` profile's colors.

Table `url` settings are dropped with a note, since rendered output makes no
network references. Names with `<`, `>`, `&`, `"`, or `\` are refused because
the renderer cannot escape them. A DBML syntax error prints the line, column,
and a caret. Input over 512 KB or 200 tables is refused; split a large schema
by `TableGroup`. Three fictional data inventories are in
[`examples/dbml/`](examples/dbml/). A DBML render is a picture of the schema,
not a GRC artifact: it has no banner, `audit` block, or citations. For a
privacy map with data-flow metadata, build diagram-kit JSON on `native`.

**Pele** is [Pele](https://pele.run/) 1.9.0, MIT licensed, installed as an
optional dependency pinned to that exact version. It runs in-process with no
network access. `npm ci` installs it; if it is missing or a different
version, `diagram-kit engines` says so and `--engine pele` fails with the
install command. It measures text with the bundled Inter, so boxes fit their
labels in every format, and a `--brand` profile sets its colors. Mermaid
errors print the line, column, and a caret, the same as `native`. Input over
the Mermaid limits in [Importing Mermaid](#importing-mermaid) is refused
before Pele sees it, and Pele's `--syntax` flag is ignored with a note
because the diagram header names the kind.

**Graphviz** is Graphviz 16 compiled to WebAssembly, from
[`@hpcc-js/wasm-graphviz`](https://github.com/hpcc-systems/hpcc-js-wasm)
1.30.0 (Apache-2.0; Graphviz itself is EPL), installed as an optional
dependency pinned to that exact version. The WebAssembly ships inside the
package, so nothing is downloaded and no `dot` binary is needed. It reads
DOT, the format pytm, Threagile, `terraform graph`, and Structurizr write,
from `.dot` and `.gv` files with `--engine graphviz`. The graph's `layout`
attribute picks the Graphviz layout (`dot` by default; `neato`, `fdp`,
`sfdp`, `circo`, `twopi`, `osage`, and `patchwork` also work).

- Fonts: Graphviz only knows the metrics of a few fonts, so text is laid out
  as Helvetica at 10% over its size, which covers Inter's wider letters, and
  drawn in Inter at the size the file asked for. Boxes fit their labels in
  every format.
- Colors: attributes the file leaves unset take the house theme (or the
  `--brand` theme), and a filled node with no `fillcolor` gets a light fill.
  With `--brand`, every color maps to the brand palette, and text that was
  readable stays readable.
- Notes, not failures: an `image`, `shapefile`, `stylesheet`, or `imagepath`
  is not loaded; a second graph in the file is not drawn; the file's own
  `bgcolor` gives way to the theme background, or to none with
  `--transparent`; an unknown `layout` falls back to `dot`.
- Errors: a DOT syntax error names the line (`DOT syntax error in line 3 near
  '['`). Files over 2 MB or graphs over 5,000 nodes and edges are refused
  before layout, because Graphviz would take minutes.
- Accessibility: the SVG gets a `<title>` from the graph's `label` (or its
  name) and a `<desc>` listing the nodes and edges, which the PNG and PDF
  carry as their title and description.

Worked files are in [examples/graphviz/](examples/graphviz/): a pytm-style
data flow, a `terraform graph` dependency graph, and a hand-written state
machine.

**D2** is [D2](https://d2lang.com/) 0.9.0 through the `@d2lang/d2` 0.1.34
WASM build (MPL-2.0), pinned to that exact version. It is about 92 MB, so
`npm ci` does not install it: run `npm run install-d2` in `diagram-kit`,
which installs it without saving it to `package.json` (a later `npm ci`
removes it again). Until then `diagram-kit engines` shows it as not
installed and `--engine d2` fails with that command. D2 runs in a worker
thread with `fetch`, `XMLHttpRequest`, `WebSocket`, and `EventSource`
disabled and no file system, and a call that runs past 60 seconds is
stopped.

- Layouts: `dagre` (default), `elk`, and `tala`, all offline. `--layout`
  overrides the file's `vars.d2-config.layout-engine`. TALA has been open
  source and part of D2 since 0.9.0 (MPL-2.0, in the same WASM build), so it
  needs no license key and adds no watermark.
- Icons: D2 would fetch an icon URL in a browser; diagram-kit never does.
  An `icon:` must be a bundled icon (`aws:lambda`, `gcp:cloud-run`,
  `azure:...`, `brand:okta`, `lucide:lock`), a local file (`./icon.svg` or
  `file:./icon.svg`, inside the diagram's directory), or a `data:` image. A
  URL icon fails the render and names the alternatives.
- Imports: relative `@file` and `...@file` imports load `.d2` files from the
  diagram's directory and below, up to 64 files of 1 MB each. A path that
  leaves the directory, including through a symbolic link, is refused.
- Brand: `--brand` replaces D2's theme colors with the profile's text, line,
  frame, and canvas colors, and its other slots with the nearest palette
  color that keeps text readable. A color the source sets itself is kept and
  named in a note. Without `--brand` the file's own `theme-id` is used.
- Output: text is measured and drawn with the bundled Inter, bold and
  semibold faces keep their weight, and labels on connections get a chip in
  the color behind them instead of D2's mask, so the PDF stays vector.
  Sketch mode is turned off with a note, and only the root board is drawn
  (layers, scenarios, and steps are noted). PNG and PDF metadata carry a
  description listing the shapes and connections.
- D2 errors print the line and column. `check` reports only whether each
  file compiles.

Examples are in `examples/d2/`.

**PlantUML** is the MIT-licensed `plantuml-mit` jar, version 1.2026.9, run
on a local JVM. It is enabled only when `java` (11 or newer) is on `PATH`
and the jar is in `vendor/plantuml/` (git-ignored). Fetch it
once per checkout; the script downloads it from Maven Central and refuses a
file whose SHA-256 is not the pinned one:

```bash
npm run fetch-plantuml
```

Set `DIAGRAM_KIT_PLANTUML_JAR` to keep the jar somewhere else; it still has
to match the checksum. Without Java or the jar, `diagram-kit engines` says
which is missing and how to get it, `--engine plantuml` fails with the same
message, and the PlantUML tests skip.

Each render starts a fresh JVM with `PLANTUML_SECURITY_PROFILE=SANDBOX` and
a minimal environment, so a diagram cannot read local files, URLs, or
environment variables. `!include` of a file or URL, `!includeurl`, remote
themes, and external images are refused before Java starts, naming the line.
The standard library inside the jar stays available offline, including
C4-PlantUML (`!include <C4/C4_Container>`), AWS, Azure, Kubernetes, and
Archimate. Layout uses Smetana, PlantUML's built-in port of Graphviz, so
no `dot` binary is needed. A file without `@startuml` is wrapped in one; one diagram per file, and
`@startditaa` is refused because it has no SVG output. PlantUML errors print
the line in your file. The SVG loses its embedded source
(`<?plantuml-src?>`), metadata, and source line numbers; its `title` becomes
the SVG `<title>` and the PDF title. `--brand` moves every color onto the
brand palette while keeping white text on dark boxes at 4.5:1 and lines at
3:1 against the background.

**Vega-Lite** is [Vega-Lite](https://vega.github.io/vega-lite/) 6.5.0 and
[Vega](https://vega.github.io/vega/) 6.4.0, BSD licensed, installed as
optional dependencies pinned to those versions and reported like Pele's
when missing. A `.vl.json` file is a Vega-Lite spec and a `.vg.json` file
is a Vega spec; a `$schema` naming the other one wins. They render in
process with no DOM, canvas, or browser. The data has to be inline, in
`data.values` or top-level `datasets`: a spec that names a `url` or `href`
anywhere outside its data rows (remote or local data, image marks, links)
is refused before Vega runs, and Vega's loader refuses every fetch and file
read as a second guard. Text is measured with the bundled Inter, so labels
and legends are placed for the font they are drawn with. `--brand` sets the
axis, title, and legend colors, the series palette, and the color ramp, and
recolors house colors in the spec; explicit colors off the brand palette
are reported as `brand-off-palette`, and Vega-Lite's own warnings as
`chart-warning`. The PDF is vector with selectable text; a gradient legend
or a clipped mark layer (`"clip": true`) is drawn into it as a small image.
The spec's title becomes the SVG title and its `description` the SVG and
PDF description. `examples/charts/` has a findings trend, an SLA burn-down,
control coverage over time, and a Gantt-style remediation timeline, all
with fictional data.

### What every external engine's output goes through

An engine that draws with an outside renderer, such as `pele`, `graphviz`, or `plantuml`, returns SVG
written for browsers. Before it is
saved or converted, one shared step rewrites it into SVG that resvg (PNG) and
the PDF writer draw the same way a browser would:

- `<style>` rules are applied to the elements they select, and CSS custom
  properties (`var(--x)`) are replaced with their values. Hover and other
  interactive rules are dropped.
- `<marker>` arrowheads are drawn as shapes at each path's ends and corners.
- Every font family is mapped to the bundled Inter stack, and `@font-face`
  rules and embedded fonts are removed.
- Scripts, event handlers, animation, HTML labels (`foreignObject`),
  `<metadata>`, comments, and processing instructions are removed, which
  strips embedded copies of the source such as PlantUML's `plantuml-src`.
- References to anything outside the file (`http:`, `file:`, relative paths,
  `url(...)` that is not `#id`) are removed. Only `#id` links and embedded
  PNG, JPEG, GIF, and WebP images stay.
- The root gets a pixel `width` and `height` from its `viewBox`.
- SVG over 32 MiB is refused.

PDF is vector when the PDF writer can read the result. When it cannot, the
PDF page is drawn as an image instead and the render prints a note saying
so. The PDF writer reads CDATA sections and stops after 20 seconds with an
error rather than hanging.

## File format

```json
{
  "title": "Payments data flow",
  "layout": { "mode": "auto", "direction": "right" },
  "elements": [
    { "tag": "Icon", "id": "api", "icon": "aws:ecs", "texts": [{ "text": "API" }, { "text": "ECS service" }] },
    { "tag": "Group", "id": "vpc", "title": "VPC", "icon": "aws:group-virtual-private-cloud-vpc", "color": "#8C4FFF" },
    { "tag": "Icon", "id": "db", "icon": "aws:aurora", "containerId": "vpc", "texts": [{ "text": "Aurora" }] },
    { "tag": "Relationship", "id": "e1", "from": "api", "to": "db", "label": "SQL over TLS" }
  ]
}
```

`diagram-kit schema` prints the full JSON Schema. The format is a superset of
Eraser's freeform element list.

| Element | What it draws | Key fields |
| --- | --- | --- |
| `Icon` | An icon with a title and subtitles under it | `icon`, `size` (48), `texts`, `labelWidth`, `color` (monochrome icons) |
| `Group` | A titled frame around other elements, or a lane of a process flow | `title` (string or `{ text, color, fontSize, icon }`), `icon`, `color`, `bgColor`, `borderStyle`, `titleStyle` (`plain`, `tab`, or `lane`), `titleBgColor` (fill behind a tab or a lane's title) |
| `Shape` | A box with text, optionally with an icon | `shape` (rectangle, rounded, pill, oval, ellipse, diamond, cylinder, hexagon, parallelogram, document, note, datastore, trapezoid, triangle, star; `datastore` is the data flow diagram store, ruled only at the top and bottom), `texts`, `icon`, `vAlign`, `textPosition` (`below` puts the text under the shape, as on a BPMN start or end event), `labelWidth` (wrap width of text drawn `below`; defaults to the shape's width) |
| `Textbox` | Free text; a line that starts with a Markdown heading marker (`# `) is bold | `text`, `fontSize`, `fontWeight`, `hAlign`, `width`, `wrap`, `color`, `bgColor` |
| `Divider` | A line with a centered label, such as a trust boundary or a legend's sample flow | `start`, `end`, `label`, `color`, `lineStyle`, `lineWidth`, `startArrowhead`/`endArrowhead` (unset or `none` for no head, otherwise as on `Relationship`) |
| `Relationship` | A connector | `from`, `to`, `fromPort`/`toPort` (left, right, top, bottom, auto), `label`, `color`, `lineStyle`, `lineWidth`, `startArrowhead`/`endArrowhead` (`none`, `open` for an open chevron, `one` or `many` for crow's-foot cardinality, `text:<label>` for a short label beside the end such as `text:N`, or anything else for a filled arrow), `points`, `labelPosition` |

Every element can sit inside a group with `containerId`. Coordinates are
absolute canvas pixels, also for elements inside groups. A group without
`width` and `height` fits around its children, with room for its title, so it
needs no `x` or `y` either; given ones stay its top-left corner unless a child
sits above or left of them. Set `"obstacle": false` on an icon, shape, or text
box that connectors may cross, such as a background band or an activation bar.

A group with `"titleStyle": "lane"` is a swimlane. Its title reads bottom to
top in a header strip down its left edge, filled with `titleBgColor`, and
`bgColor` fills the rest. The strip is at least 40 px wide and widens when
the title wraps at the lane's height. Lanes in the same container, or all at
the top level, share the widest strip among them, so their dividers line up.
When the shared strip would cover a lane's placed children, everything in that
lane moves right by the width the strip gained, with its stored routes.
A lane without a `height` grows to keep its title on one line. When every
top-level group in an auto layout flowing `right` or `left` is a lane, or a
pool holding only lanes, the lanes stack top to bottom in file order at one
shared width. Their tasks keep the column the flow gives them, so a hand-off
to another lane still runs forward. Any other mix places a lane like any
other group, by its connections, so stack those lanes with fixed coordinates.

### Layout

- `layout.mode: "auto"` (or any node without `x`/`y`, other than a group that
  fits around its children) runs a layered layout (ELK) with groups as nested
  containers. `direction` is `right`, `down`, `left`, or `up`; `nodeSpacing`
  and `layerSpacing` tune the gaps. Connectors that leave the same side of an
  icon each get their own port, so they stay separate lines. A group is never
  narrower than its title wrapped at the group's `width` (200 by default), and
  children narrower than that are centered under the title.
  A divider's `start` and `end` only set its direction there: it goes in the
  widest free gap between the columns (or rows) of its container's content,
  spans that content, and its label sits where no connector crosses it.
  Dividers sharing a container take separate gaps in the order written.
- `layout.mode: "fixed"` uses the coordinates in the file. Connectors are
  routed orthogonally around every icon, label, shape, and group title, and
  connectors that share a side of a node are spread apart.
- Connectors end on the outline a shape draws, so they meet the sides of a
  diamond, triangle, or star and the curve of an oval or cylinder instead of
  stopping at the box around it.
- `routing.mode: "preserve"` keeps the `points` stored on a relationship and
  routes only the rest. Imports from Eraser use this so they render the route
  that was approved there. Pass `--reroute` to discard stored routes.
- Labels sit on the clearest straight run of their connector unless
  `labelPosition` pins them.

### Theme

`theme` sets `background`, `textColor`, `mutedTextColor`, `lineColor`,
`groupColor`, and `fontScale`. Text uses the bundled Inter faces, so output is
identical on every machine. Inter covers Latin, Greek, Cyrillic, arrows, and
marks such as ✓ ✗ • ★ ⚠; characters it lacks, such as emoji and CJK, render
as empty boxes in a PNG, and `check` names them.

On a dark `background`, theme colors the file leaves unset switch to light
text, lines, and frames, so a dark page needs only `"background"`. Colors the
file sets are kept, and `check` reports any that are too dark to read. Text
without its own color is matched to what it is painted on: shape, textbox, and
icon text takes the theme's text color when that reads on its fill or its
container's, and the page color otherwise, so a pastel shape on a dark page
keeps dark text. A group title without its own color takes the frame's color
when that reads as text on what is behind it, then the first theme color that
does.

### Brand profiles

Diagrams use the house style unless a brand is asked for. `--brand <id>` on
`render`, `check`, and `watch`, or `"brand": "<id>"` in the file, applies a
profile from [`brands/`](brands/): the profile's theme replaces the theme
colors, every house-style color maps to its palette color (`colorMap`), text
in a house color whose palette color is too light for text takes a darker one
(`textColorMap`), connectors in a house color listed in `flowStyles` take that
line style so flow classes that share a palette color still differ, and SVGs
use the profile's font stack, which names a brand font only once it is bundled
(layout and PNGs use the bundled Inter). The
check then warns about `brand-off-palette` colors, `brand-wordmark`
misspellings of the brand name, `brand-logo` marks the profile keeps out of
diagrams, `brand-contrast` theme colors or connectors below the WCAG minimum
on the background, and `brand-indistinct` connectors that share a line style
but whose colors are too close to tell apart with normal vision or simulated
protanopia, deuteranopia, or tritanopia.
`--brand none` renders the house look even when the file names a brand.

```bash
diagram-kit brands                     # list profiles
diagram-kit brands northwind           # palette, fonts, naming, logo rules, sources
diagram-kit render /tmp/payments.json --brand northwind -o /tmp/payments.northwind.png
```

`northwind` is a fictional example profile marked `provisional` to demonstrate
the schema and provisional-profile notice. Add your own organization's profile
as a JSON file in [`brands/`](brands/) (see `BrandSchema` in `src/brand.ts`
for the schema).

### GRC metadata

Optional fields record what a diagram claims so `check` can verify it and
`diff` can report it. None of them changes the picture.

| Field | On | Meaning |
| --- | --- | --- |
| `audit` | the diagram | `type` (`data-flow`, `threat-model`, `boundary`, `network`, `process`, `attack-tree`), `classification`, `status` (`draft` or `approved`), `owner`, `approver`, `lastVerified`, `expires`, `sources`, `citations`, and `mappings` (framework criteria per control ID, as in `common-controls.csv`) |
| `role` | any node or connector | What a dashed or boundary element is: `trust-boundary`, `authorization-boundary` (groups only), `inherited`, `out-of-scope`, `external`, or `unverified`, so a dash never has to mean two things |
| `dataClass`, `protection`, `protocol` | `Relationship` | The house style's data class (`customer-content`, `personal`, `credentials`, `telemetry`, `public`), the in-transit protection, and the protocol a source states |
| `controlIds`, `evidence` | `Shape` | Controls a step operates, and the exhibit an artifact stands for (`{ "exhibit", "source": "<path to the control's exhibits.md>", "verified": "YYYY-MM-DD" }`) |
| `hostId` | any node | The shape a control tag labels. Layout keeps the tag's offset from that shape, and check requires the tag's control ID to be in the host's `controlIds` |
| `citations` | the diagram's `audit`, or any node or connector | `{ "path", "lines": "N-M", "quote" }`; `path` is relative to the repository root |

```bash
diagram-kit check diagram.json --for-audit     # also fail drafts, missing approvers, expired reviews
diagram-kit render diagram.json --audit-sidecar   # also write diagram.audit.json
diagram-kit diff old.json new.json             # added, removed, and changed elements by id
diagram-kit diff old.json new.json --markdown # the same change log, for an evidence pack
diagram-kit diff old.json new.json --json --exit-code
diagram-kit diff old.drawio new.drawio --page 2 # compare one draw.io page
```

`diff` matches elements by `id` and ignores coordinates, sizes, routes, and
fonts, so a re-layout shows no changes and an auditor sees only what the
diagram now says differently. `--markdown` prints that change log with
headings an evidence pack can file. Keep ids stable across edits; a renamed id
reads as one element removed and another added. It also reads `.drawio` files.
An id the author chose (it starts with a letter and is already a slug, such as
`api`) is kept, so relabeling that cell is a label change. draw.io's own
numeric ids are still derived from the label. A file with several pages is
compared page by page, in order, and a change is labeled with its page.
`--page` compares one page, by number (from 1) or by name.

`render --audit-sidecar` writes `<picture>.audit.json` beside the picture:
one record per element that carries a role, control, evidence item, citation,
data class, or host binding, and the controls that record claims against
`controls/common-controls.csv` (with the criteria each maps to, and any ID the
register does not know). `renderDiagram` returns the same object as `auditPack`.

## Icons

| Reference | Source |
| --- | --- |
| `aws:<slug>` and short names such as `aws:eks`, `aws:alb`, `aws:kms` | AWS Architecture Icons: services, resources, groups, categories |
| `gcp:<slug>`, `gcp:gke`, `gcp:sql` | Google Cloud product, core product, and category icons |
| `azure:<slug>`, `azure:key-vault`, `azure:aks` | Azure architecture icons |
| `brand:<slug>` | Simple Icons brand marks, plus bundled marks for brands Simple Icons dropped (Slack, OpenAI) |
| `lucide:<name>` | Lucide line icons |
| `file:<path>` | Your own SVG, PNG, JPEG, or WebP, relative to the diagram file and inside its folder |
| `data:image/svg+xml;base64,...` | An image embedded in the diagram file (draw.io imports use this) |

Unprefixed Eraser names also work: `aws-eks`, `gcp-cloud-run`,
`azure-key-vault`, `planetscale`, `lock`. Search with
`diagram-kit icons <query>`. Pass the words you want. An empty query is an
error: it is not a search, and it does not dump the catalog. Every word must
appear in the name or the description, so `identity provider` matches nothing
even when each word would; the message then lists a few hits for each word.
A search or an icon reference that finds nothing comes back with the closest
bundled names, such as `did you mean aws:lambda?` for `aws:lamda`, and exits
1. `icons` prints at most 50 results (`-n` changes that) and says on stderr
when it showed fewer than matched.

`data:` icons put base64 into the diagram file, and PNG, JPEG, and WebP
icons put it into the rendered SVG. Secret scanners often flag long base64
runs as possible key material, so keep both out of committed diagrams: use a
bundled icon or a vector SVG file instead.

## Checks

`check` and `render` report:

- Errors: duplicate ids, unknown `containerId`, icons that do not resolve
  (with the closest bundled names for a misspelling, or the path tried for a
  missing `file:` icon), relationships pointing at missing elements.
- Warnings: elements spilling out of their group, overlapping elements (a
  small shape pinned across a corner of a bigger one, such as a control ID tag
  on a task, is fine while it leaves that shape's text and icon clear), text
  that does not fit its shape (with a size that fits), characters the bundled
  font cannot draw, group titles covered by
  children, connectors drawn through elements or group titles, connectors
  drawn on top of each other, a divider drawn through a node
  (`divider-through-node`), overlapping labels, a label that covers its own
  arrowhead or leaves under 20 px of its connector showing
  (`label-hides-edge`), connectors that fell back to
  a direct elbow, lanes sitting side by side instead of stacked as rows
  (`lanes-not-stacked`), a diagram so wide (`too-wide`, 1600 px column) or tall
  (`too-tall`, 1600x900 slide) that its text shows under 8 px, and
  `low-contrast`: text under the WCAG 2.1 minimum on what
  it is painted on (4.5:1, or 3:1 for text at least 24 px, or 18.67 px bold),
  and unlabeled shapes or groups whose outline and fill are both under 3:1
  against what is behind them, or, with no outline, whose fill is. A labeled
  shape is exempt, because its text identifies it.
- `check --page letter` (or `a4`) also warns `print-too-small` when the
  diagram, fitted to that paper in either orientation inside 0.75 in margins,
  prints its smallest text under 6 pt.
- GRC metadata (see [GRC metadata](#grc-metadata)): a classification banner
  that does not match `audit.classification` and `status`, an approved
  diagram with no approver, review dates out of order or more than a year
  apart, a role that contradicts its element or label, control IDs and
  framework mappings missing from `common-controls.csv`, citation quotes no
  longer in the lines they cite, evidence names that match no exhibit, a
  control tag with no `hostId` or whose host does not list that control, and, on
  a `boundary` diagram, anything but one authorization boundary with a
  `protocol` on every connector crossing it are errors. A dashed or dotted
  element with no `role`, a flow colored differently from its `dataClass`, an expired
  review, and evidence verified more than a year ago (or after the diagram's
  `lastVerified`) are warnings (`--for-audit` makes the expiry, and stale
  evidence, an error). A verified date in the future is always an error. Dashes
  that an Eraser import draws as notation do not need a role: sequence return
  messages, BPMN message flows, and optional ERD connectors. A dashed group on
  those diagrams still does.

Errors exit non-zero; `--strict` makes warnings fail too, which is the setting
to use in CI or from an agent loop.

## Accessibility

- **SVG.** The root `<svg>` has `role="img"`, a `<title>` from the diagram's
  `title`, and a `<desc>` that lists the diagram's `description`, each
  connector as "source to target: label", each group with its members, and
  anything no connector reaches. An untitled diagram is named by its `<desc>`.
  Screen readers announce both when the SVG is inline or opened directly.
- **PNG.** The PNG carries the same title and description as `iTXt` text
  chunks (`Title`, `Description`) and its pixel density as `pHYs` (96 dpi
  times `--scale`). Most viewers and Markdown renderers ignore these chunks,
  so still give a PNG alt text where it is used, for example
  `![Payments data flow: the API writes to Aurora over TLS](payments.png)`.
  `describeLayout` returns the description to start from.
- **Text width.** Each line of SVG text is locked to the width it was laid out
  at (`textLength`), so a viewer that substitutes another font still keeps
  text inside its shape.

## Risk heatmap

```bash
diagram-kit risk-heatmap examples/risk/northwind-register.json \
  -o /tmp/northwind-risk.json --render --strict
```

`risk-heatmap` reads a JSON export shaped like Vanta's risk scenarios and writes a likelihood-by-impact grid. It does not call Vanta. Pass a saved `listRiskScenarios` result, or a `GET /v1/risk-scenarios` list with each scenario's `controls` merged from `GET /v1/risk-scenarios/{riskId}/controls`. `controlType` `TREATMENT_PLAN` is the treatment plan. `EXISTING` is a control already in place.

`--scale 3` or `--scale 5` sets the grid. The default is 3 when every score is 1 to 3, and 5 otherwise. Drawing a 5-point register at `--scale 3` folds 1-2 to 1, 3 to 2, and 4-5 to 3. The legend keeps the original scores. `--include-archived` draws archived scenarios. `--title` replaces the title.

An open circle is the inherent score and a filled circle is the residual score. The arrow is the move from one to the other. Risks that share a cell are numbered circles, and the legend names each one with its owner, treatment, linked controls, and both scores. Each cell shows a severity word, the score (likelihood times impact), and a heavier border for a higher band, so color is not the only cue.

[`examples/risk/northwind-register.json`](examples/risk/northwind-register.json) is a fictional 5x5 register. [`examples/risk/harbor-register.json`](examples/risk/harbor-register.json) is a fictional 3x3.

## Attack trees

An attack tree is a goal, AND and OR refinements, and leaf attack steps. A mitigation sits on the step it counters. Control IDs go on that step (`controlIds`) and on a tag beside it (`hostId`). Attack trees do not use flow numbers, trust boundaries, or lifelines. A system context with flows and trust boundaries stays `audit.type: "threat-model"`.

Write the indented syntax, or a JSON document with `goal` and `children`. `import-attack-tree` also reads an OWASP pytm dump (`python <model>.py --json out.json`) and an OWASP Threat Dragon model (v1 or v2, File > Save or Download). Both are files. Do not pass credentials. The same syntax is `import-eraser --syntax attack-tree`.

```
goal Take over a paid shopper account
  or Steal the session
    leaf Replay a stolen cookie [skill: low, cost: $, likelihood: high]
      mitigate Require a fresh login [AM-002]
```

`skill`, `cost`, and `likelihood` are `low`, `med`, or `high` (`medium` and `critical` are accepted). Cost may also be `$`, `$$`, or `$$$`. A control ID belongs on the `mitigate` line, as `AM-002` or `control: AM-002`. Direction is `auto` (top to bottom, or left to right when that keeps the type readable), `down`, or `right`. The worked example is `examples/attack-tree/`. The shop in it is fictional.

```bash
diagram-kit import-attack-tree tree.txt -o tree.json --render
diagram-kit import-attack-tree pytm.json --direction right -o tree.json
diagram-kit import-eraser tree.txt --syntax attack-tree -o tree.json
```

## Control coverage

Two commands build a diagram from a file. Neither one calls an API. Fetch the export first (Vanta's `listControls`, tests, and evidence tools, or `common-controls.csv`) and pass the file in.

```bash
diagram-kit control-coverage examples/fixtures/northwind-controls.json -o /tmp/coverage.json
diagram-kit framework-crosswalk examples/fixtures/northwind-crosswalk.yaml -o /tmp/crosswalk.json
diagram-kit render /tmp/coverage.json --strict
```

The heatmap groups controls by section and marks each one evidenced, stale, missing, or not applicable. Freshness is the audit pack's rule: a verified date within 366 days is fresh, and a date after `asOf` is refused. The crosswalk places each control against SOC 2 TSC, ISO 27001, and NIST 800-53 (the FedRAMP catalog). A cell with no requirement says Not mapped.

Color repeats the classification-chip outline (solid, dashed, dotted, double rule). The status or the requirement is also written on the cell. The Northwind files are fictional.

## Importing from Eraser

```bash
# Freeform diagrams: save get_diagram output (with includeFreeformDefinition)
diagram-kit import-eraser eraser-export.json -o diagram.json --render

# Diagram-as-code
diagram-kit import-eraser architecture.txt --syntax cloud-architecture -o diagram.json
diagram-kit import-eraser flow.txt --syntax flowchart -o diagram.json
diagram-kit import-eraser checkout.txt --syntax sequence -o diagram.json
diagram-kit import-eraser schema.txt --syntax erd -o diagram.json
diagram-kit import-eraser intake.txt --syntax bpmn -o diagram.json
diagram-kit import-eraser tree.txt --syntax attack-tree -o diagram.json
```

A diagram-as-code JSON export (with `code` and `diagramType`) picks its
syntax from `diagramType`, so `--syntax` is only needed for a plain text
file.

Freeform imports keep ids, coordinates, colors, routes, and label positions.
Eraser sets text in a narrower face, so imports carry `theme.fontScale: 0.86`
to keep text inside the boxes it was placed in. Cloud architecture and flow
chart imports support nodes, nested groups, `icon`, `color`, `label`, and
`shape` properties, every connector (`>`, `<`, `<>`, `-`, `--`, `-->`),
branching and chained connections, `direction`, `colorMode`, and legends, and
use auto layout. Sequence imports support participants with properties,
messages (including self messages), `activate`/`deactivate`, `loop`, `alt` /
`else`, `opt`, `par` / `and`, and `break` blocks, `autoNumber`, and legends,
and produce a fixed layout. `autoNumber nested` numbers hierarchically: a
block and each of its `else` or `and` sections take the next number at their
own level, and the messages inside count from there, so a loop numbered 16
holds 16.1, an `alt` at 16.2 holds 16.2.1, and the next message after the
loop is 17. Block titles and section dividers carry their numbers.

Entity-relationship imports draw each entity as a header over one row per
attribute, with the name in one cell and the type and `pk`, `fk`, or `uk`
in the other, so a relationship joins the exact attribute rows it names. They
support quoted names, entity `icon`, `color`, and `label` properties, every
cardinality (`>` many to one, `<` one to many, `-` one to one, `<>` many to
many), entity-level relationships, entities and attributes named only in a
relationship, `colorMode`, and `notation` (`chen` labels the ends 1, N, and
M, the default; `crows-feet` draws crow's feet). Entities sit in columns with
the many side left of the one side.

BPMN imports draw pools as lanes stacked top to bottom with their lanes
inside (brackets nested deeper than a lane are flattened into it), and flow
objects in columns ranked along the connections, so the process reads left to
right. Activities are rounded boxes; `type: event` draws a circle with its
label below, heavy when nothing flows out of it (an end event) and double
weight when flow passes through it; `type: gateway` draws a diamond.
Comma-separated lists define several objects at once, so quote a name that
contains a comma. Dotted connectors (`-->`) are message flows, drawn dashed
with an open head. Objects named only in a connection sit below the pools.

Each syntax has a worked example in [`examples/eraser/`](examples/eraser/),
and the tests check all of them with the layout checker:

- [`device-flow.sequence.txt`](examples/eraser/device-flow.sequence.txt):
  the OAuth device authorization grant with `autoNumber nested`.
- [`access-review.erd.txt`](examples/eraser/access-review.erd.txt): the data
  model behind an access review, in crow's-foot notation.
- [`incident-response.bpmn.txt`](examples/eraser/incident-response.bpmn.txt):
  a fictional incident-handling workflow, one lane per role.

```bash
diagram-kit import-eraser examples/eraser/incident-response.bpmn.txt \
  --syntax bpmn -o /tmp/ir.json
diagram-kit render /tmp/ir.json --strict
```

Mermaid is not an Eraser syntax. `import-eraser` on a `.mmd` file exits 1
and names `import-mermaid` (see [Importing Mermaid](#importing-mermaid)). Do
not pass `--syntax` to a Mermaid file: it is rejected. See
[examples/importing.md](examples/importing.md).

`check --for-audit` fails a draft, a missing approver, and an expired review
on purpose. Leave `audit.status` as `draft` until a person approves the
diagram. Do not set `approved` to make the check pass.

The importers follow the syntax references in
[eraserlabs/eraser-io](https://github.com/eraserlabs/eraser-io/tree/30d6f3679f597eeae67bacab5ee733c863686177/skills/eraser-diagrams/references)
(MIT License, Copyright (c) 2026 Eraser). They are written from those
references and copy no text or code from them, and importing makes no call to
Eraser.

Diagram-as-code is also a quick way to author a sequence diagram from
scratch: write the Eraser syntax, import it, and edit the JSON if you need
to.

## Importing Mermaid

```bash
diagram-kit import-mermaid examples/mermaid/access-review.mmd \
  -o /tmp/review.json --render
diagram-kit import-mermaid examples/mermaid/device-check.mmd \
  --syntax sequence -o /tmp/device.json
```

To draw Mermaid without importing it, render the `.mmd` file directly:
`render flow.mmd` imports it in memory with the `native` engine, and
`render flow.mmd --engine pele` draws any kind Pele supports. See
[Engines](#engines).

`import-mermaid` reads a `flowchart` or `graph` (directions `TD`, `TB`, `BT`,
`LR`, `RL`) and a `sequenceDiagram`. Flowcharts become shapes and groups with
automatic layout. Sequence diagrams become the same fixed layout as an Eraser
sequence: participants, dashed lifelines, messages, activation bars, and
`loop` / `alt` / `opt` frames. A file with no header needs `--syntax
flowchart` or `--syntax sequence`.

Subgraph titles, node shapes (`[]`, `()`, `{}`, `([])`, `(())`, `[()]`),
edge labels, `classDef` / `:::class`, and `style` fills and strokes are kept.
`%%{init}` directives, click handlers other than an http, https, or mailto
link, and diagram types other than flowchart and sequence are refused or
ignored and named in `source.notes`. Lifeline colors are house colors a brand
profile can recolor, so `check --brand northwind` does not report them as
off-palette.

Input larger than 1 MiB, longer than 5,000 lines, or with a line over 4,000
characters is rejected before it is parsed. A flowchart stops at 2,000 nodes
and 4,000 connectors.

## Importing Structurizr DSL (C4)

```bash
diagram-kit import-structurizr examples/structurizr/evidence-vault.dsl --list-views
diagram-kit import-structurizr examples/structurizr/evidence-vault.dsl \
  --view Containers -o /tmp/vault.json --render
diagram-kit render examples/structurizr/evidence-vault.dsl --view Context -o /tmp/context.svg
diagram-kit diff old.dsl new.dsl --view Containers --markdown
diagram-kit import-structurizr workspace.dsl --view Containers --emit plantuml   # writes workspace.puml
```

A [Structurizr DSL](https://docs.structurizr.com/dsl) workspace is a C4 model
with several views. The parser is local TypeScript; no Java, Structurizr CLI,
or network access is needed. Each command works on one view, picked with
`--view` by key or by the number `--list-views` prints (default: the first).
`render`, `check`, `watch`, `diff`, and `export-drawio` take a `.dsl` file and
`--view` directly; `import-structurizr` writes the view as diagram JSON you
can keep editing. `watch` also re-renders when a file the workspace includes
or extends changes.

What it reads: `workspace` (including `workspace extends` of a local file),
`model`, `person`, `softwareSystem`, `container`, `component`, `element`,
`group` (nested), relationships (`->`, `this`, implied relationships, and
relationship blocks), `tags`, `description`, `technology`, `url`,
`properties`, `!identifiers flat|hierarchical`, `!const` / `!var`, and
`!include` of local files. Views: `systemLandscape`, `systemContext`,
`container`, and `component`, with `include` / `exclude` (`*`, identifiers,
`element.tag==`, `element.type==`), `autoLayout` direction, `title`, and
`description`. With no `views` block it draws a landscape of the whole model.
Element and relationship `styles` set fill, text color, stroke, border,
shape (`Cylinder`, `Person`, `Hexagon`, and the rest map to the nearest
diagram-kit shape), and dashed lines. `import-structurizr --ignore-styles`
leaves them out so the house look applies, and `render` or `check` with
`--brand` leaves them out so the brand profile's colors apply.

How it maps to the GRC model:

- A container or component view draws its scope as a boundary group with the
  elements inside; relationships between nested elements are lifted to the
  elements the view shows, as Structurizr does.
- The tags `External`, `Trust Boundary`, `Authorization Boundary`,
  `Inherited`, `Out of Scope`, and `Unverified`, or a `role` property, set the
  element's GRC role. A group whose name contains "trust boundary" or
  "authorization boundary" becomes that boundary.
- Properties `controlIds` (like `AM-006`) on elements and `dataClass` on
  relationships carry over; workspace properties `classification`, `owner`,
  `audit.type`, `sources`, `lastVerified`, and `expires` fill `audit`. An
  import is always `status: draft`, because approval is a person's call.

Deployment views and nodes, dynamic, filtered, custom, and image views,
archetypes, `!docs`, `!adrs`, `!script`, and `!plugin` are skipped and named in
`source.notes` (printed as `note:` lines). Themes are not fetched; copy their
colors into a `styles` block. Icon URLs and `url` values other than http,
https, or mailto are dropped. `!include` reads only files inside the
workspace's directory: URLs, absolute paths, and paths that leave the
directory (including through a symbolic link) are refused.

`--emit dot|d2|plantuml` writes the same view as Graphviz DOT, D2, or
C4-PlantUML (`!include <C4/C4_Container>` from PlantUML's bundled standard
library) instead of diagram JSON, for an engine or tool that reads those
languages. A registered engine that reads DOT, D2, or PlantUML but not
diagram JSON gets that text when it renders a `.dsl` file.

A workspace and its includes are capped at 2 MiB, 20,000 lines, 4,000
characters per line, 2,000 elements, 4,000 relationships, 32 levels of
nesting, and 8 levels of includes.

## Importing an incident timeline

```bash
diagram-kit import-incident examples/incidents/checkout-outage.timeline.yaml \
  -o /tmp/checkout.json --render --strict
diagram-kit import-incident examples/incidents/checkout-outage.slack.json \
  --kind slack --timezone America/Los_Angeles -o /tmp/slack.json
diagram-kit import-incident examples/incidents/checkout-outage.pagerduty.json \
  --kind pagerduty --timezone America/Los_Angeles -o /tmp/pagerduty.json
```

`import-incident` reads a timeline file (YAML or JSON) or a saved Slack
channel export or PagerDuty `log_entries` payload. It draws responder
swimlanes, milestone marks (`detected`, `declared`, `mitigated`,
`resolved`), and derived durations such as time to detect and time to
mitigate. A quiet gap longer than `breakAfter` (default 45 minutes) collapses
to an axis break labeled with the omitted duration. Durations still use the
real instants.

`timezone` is a canonical IANA name and is required on a timeline file. A
timestamp with `Z` or a numeric offset is an absolute instant. A timestamp
with no offset is wall time in that zone, and a wall time the zone skips or
repeats is rejected until an offset is written. Slack and PagerDuty instants
are absolute; pass `--timezone` to name the axis, or the import prints UTC
and says so. The command never calls Slack or PagerDuty. The file format and
how to save an export are in
[`examples/incidents/README.md`](examples/incidents/README.md). The worked
example is fictional.

## Privacy map

```bash
diagram-kit import-privacy-map examples/fixtures/privacy-inventory.json \
  -o /tmp/privacy.json --render --strict
diagram-kit import-privacy-map examples/fixtures/privacy-inventory.json \
  --view subprocessors -o /tmp/subprocessors.json --render --strict
```

`import-privacy-map` reads a JSON file shaped like Vanta's data inventory:
controllers, controller processing activities (Article 30(1)), processor
categories of processing (Article 30(2)), and data-processing vendors. A list
may be a bare array or a page object with `results`. The fictional worked
file is `examples/fixtures/privacy-inventory.json`.

The default view is three columns: where each data category lives, the
Article 30 record (purpose, legal basis, retention, security), and the
recipient. `--view subprocessors` is one row per vendor. Chips use the four
classification levels (PUBLIC, INTERNAL, CONFIDENTIAL, CUSTOMER-SHAREABLE).
A dashed line, with `role: "external"`, leaves the establishment's region.
EEA countries count as one region, so Ireland to Germany is not a transfer.
The line color is the strictest data class on that hop.

Nothing is fetched. To draw a real inventory, call the Vanta MCP tools
(`listDataControllers`, `listControllerProcessingActivities`,
`getControllerProcessingActivityDetails`,
`getProcessorCategoryOfProcessingDetails`, `listDataProcessingVendors` with
`fetchMode: fetchAll`), save the JSON, and pass that file.
`check --for-audit` fails the draft on purpose. Do not set `approved` to make
it pass. Custom fields are named in `source.notes` and are not drawn.

## Access graph

Who can reach a resource, from files an agent already fetched. Okta is a JSON
bundle of groups, group members, apps, and app group assignments. AWS is the
JSON from `aws iam get-account-authorization-details`, once per account.
diagram-kit does not call either API. A worked example is
[`examples/access-graph/`](examples/access-graph/).

```bash
diagram-kit access-graph \
  --aws examples/access-graph/prod.iam.json \
  --aws examples/access-graph/audit.iam.json \
  --okta examples/access-graph/okta.json \
  --target arn:aws:s3:::northwind-payments-ledger \
  -o /tmp/access-graph.json \
  --render --strict
```

`--target` may be repeated. Leave it off to draw admins and cross-account
trusts instead of every grant. `--expand-users` keeps every person when many
share one path. `--include-service-linked` draws service-linked roles, which
are omitted by default.

The picture is confidential and stays a draft, because it shows account ids
and role names. Do not set `audit.status` to `approved` to satisfy
`check --for-audit`. Legend colors are access-path colors, not data-class
colors. This diagram shows effective access paths and does not replace a
documented access-review operating procedure.

Out of scope, and named in `source.notes`: resource-based policies, SCPs,
session policies, conditional denies, service principals in a trust policy,
and AWS managed policies with no built-in summary. A condition other than a
SAML audience check is dotted and marked unverified. Escalation is one hop.
`iam:PassRole` counts only together with a launch action. A comma in an IAM
role name can split Okta's `roleArn,samlProviderArn` pair.

## Importing from draw.io

```bash
diagram-kit import-drawio architecture.drawio -o diagram.json --render
```

`import-drawio` reads `.drawio` files from diagrams.net, the draw.io desktop
app, and anything else that writes the format, compressed or not. Containers
and swimlanes become groups, and a swimlane turned on its side
(`horizontal=0`) becomes a lane with its header and body fills. Image cells
become icons, shapes and groups keep their fill and border color, width, and
dashes, text keeps its color, size, and bold, and edges keep their ports,
waypoints, labels, and open or filled arrowheads. An edge that is not
attached to a shape at both ends, such as a legend's sample flow, becomes a
`Divider` with the same heads. A label draw.io sets below a shape, as on BPMN
start and end events, stays below it. Lucide, AWS, and brand images map back
to the bundled icons by name; any other image is embedded in the JSON as a
`data:` icon so the file stays self-contained.
Stencil shapes such as draw.io's AWS shapes import as plain boxes with their
labels.

Library diagrams have no images, so they import without `data:` icons. For
any other file, count them before you commit the JSON or its SVG, without
printing them, and replace each with a bundled icon:

```bash
grep -c 'data:image' diagram.json
```

Eraser can export every diagram type to draw.io (`export_diagram` with
`format: "drawio"` in the Eraser MCP, or the export menu in the app), so this
is also the way to convert an Eraser diagram when its freeform source isn't
available. The importer recognizes Eraser's exports and applies the same font
scale as `import-eraser`.

## Exporting to draw.io

```bash
diagram-kit export-drawio diagram.json -o diagram.drawio
diagram-kit render flow.mmd --engine drawio -o flow.drawio   # Mermaid flowchart or sequence too
```

`export-drawio` writes uncompressed draw.io XML. It lays the diagram out
first when nodes have no coordinates, then stores those positions. Each
connector's ends become draw.io connection points and its bends become
waypoints, and shapes and groups with no `color` get the outline color
diagram-kit draws them with, so the file opens looking like the render. diagrams.net
opens the file, and `import-drawio` reads it back: shapes, groups, icons,
labels, ports, and arrowheads, including heads draw.io has no name for
(`text:N` and the diagram-kit shape). A label is escaped, a style value that
is not a short token is rejected, and a NUL byte is rejected. Export stops at
5,000 elements.

## ATT&CK coverage

`attack-heatmap` draws Enterprise tactic columns. Each technique is a cell colored by detection coverage: gray for none, amber for partial, green for full. The word on the cell repeats the color, so the picture still reads in black and white. Sub-techniques are indented under the parent. `--subtechniques auto` leaves them open when the picture still fits, and collapses them (the parent shows `+N`) when opening them would make the text too small. `--fit print` keeps the picture readable on US Letter. `--fit screen` keeps it readable in a doc column.

Coverage comes from a detections file. A rule names technique IDs and a level (`none`, `partial`, `full`) or a score from 0 to 100. Several rules on one technique use the highest score. A parent with no rule of its own takes a rollup of the sub-techniques in view: full only when every one of them is full. `--platform Linux` keeps techniques that list that platform. `AWS`, `GCP`, and `Azure` also match ATT&CK's `IaaS` platform, which is the name the current Enterprise matrix uses for those clouds.

The bundled matrix is a small Enterprise subset (`fixtures/attack-enterprise-subset.json`). Pass `--matrix` with your own matrix JSON, or a STIX 2.1 bundle from [MITRE ATT&CK](https://attack.mitre.org/), to use a different slice. Do not vendor the full multi-megabyte dataset. The subset, the layer export, and the drawing all carry MITRE's copyright notice and license sentence. See [`NOTICE`](NOTICE) and [`assets/NOTICE.md`](assets/NOTICE.md).

```bash
diagram-kit attack-heatmap \
  --detections examples/attack-detections.json \
  --platform Linux --fit print --page letter \
  -o /tmp/heatmap.json --png /tmp/heatmap.png

diagram-kit export-attack-layer \
  --detections examples/attack-detections.json \
  -o /tmp/layer.json

diagram-kit import-attack-layer /tmp/layer.json \
  --subtechniques expanded -o /tmp/from-layer.json
```

`export-attack-layer` writes Navigator layer format 4.5 (`versions.layer` is `"4.5"`), which Navigator 5 reads. `import-attack-layer` reads a 4.x layer. A disabled technique is left out. A technique with a color and no score uses that color when it is one of the three coverage fills.

## Infrastructure inventory

`import-infra` draws a confidential authorization boundary from a file you
already saved. It does not run Terraform, call AWS, or open Neo4j, and the
file must not contain credentials.

```bash
diagram-kit import-infra payments.tf.json --name "Northwind Payments" --render --strict
diagram-kit drift payments.tf.diagram.json payments.tf.json
diagram-kit drift payments.tf.diagram.json payments.tf.json --markdown
```

`drift` compares the diagram with the inventory by element id and ignores
layout, using the same diff as `diagram-kit diff`. It prints added, removed,
and changed components as text, or as markdown with `--markdown`, or as JSON
with `--json`. Exit code 1 means they differ. Keep the ids `import-infra`
wrote (`vpc:`, `lb:`, `db:`, `ext:`, `edge:`, and the rest); a diagram without
those ids reports every inventory component as added. Labels are numbered
`I1`, `I2`, and so on for the picture. Drift ignores that number, so adding
one path does not mark every later path as changed. If a saved boundary
later has no path across it, drift reports the missing crossings instead of
refusing the file. A security group rule that names its own group is not drawn.

`--kind boundary` (the default when any path crosses the boundary) folds
subnets into public and private bands. `--kind network` draws each subnet.
A subnet is public when it auto-assigns public addresses or a route sends
`0.0.0.0/0` to an internet gateway, including a standalone `aws_route`.
A subnet with no association uses the VPC main route table
(`aws_default_route_table`, `aws_main_route_table_association`, or a Config
association with `main: true`).
Arrows come from inline security group rules, `aws_security_group_rule`,
`aws_vpc_security_group_ingress_rule`, `aws_vpc_security_group_egress_rule`,
listeners on internet-facing load balancers, public databases, and VPC
peering. Peering is drawn when either VPC is in the export. A VPC with no
region of its own takes one from its subnets. A rule with many outside
sources keeps every source. Member-to-member fan-out still folds onto the
security group once it would draw more than eight pairs. Allow-all egress (`0.0.0.0/0` on every protocol) is counted and not
drawn. Well-known listener and engine names are used when the export states
them (`HTTPS` on a listener, `PostgreSQL` on a postgres instance). Other
rules stay `TCP/port`.

The fictional fixtures in
[`examples/fixtures/infra/`](examples/fixtures/infra/) are the three shapes
below. They are not a real account.

**Terraform.** On a machine that already has the state:

```bash
terraform show -json > /tmp/inventory.json
terraform show -json plan.tfplan > /tmp/inventory.json
```

Both `values.root_module` (including child modules) and a version-4 state
file (`resources[].instances[].attributes`) are read. `terraform graph` is
only resource addresses, with no CIDRs or security group rules, so it is not
the input.

**AWS Config.** From an already-authenticated shell, or by saving the JSON
from a read-only AWS Config tool:

```bash
aws configservice select-resource-config \
  --expression "SELECT resourceType, resourceId, resourceName, awsRegion, arn, configuration WHERE resourceType IN ('AWS::EC2::VPC','AWS::EC2::Subnet','AWS::EC2::SecurityGroup','AWS::EC2::RouteTable','AWS::ElasticLoadBalancingV2::LoadBalancer','AWS::ElasticLoadBalancingV2::Listener','AWS::RDS::DBInstance','AWS::RDS::DBCluster','AWS::RDS::DBSubnetGroup','AWS::DynamoDB::Table','AWS::EC2::Instance','AWS::ECS::Service')" \
  --output json > /tmp/inventory.json
```

`Results` may be a list of JSON strings. A `configurationItems` array works
too.

**Cartography.** This importer does not connect to the graph. Export or
reshape the subgraph to `{ "nodes", "relationships" }`. A node has `id`,
`labels` (or `label`), and `properties`. Membership relationships are
`MEMBER_OF_AWS_VPC`, `MEMBER_OF_EC2_SUBNET`, and
`MEMBER_OF_EC2_SECURITY_GROUP`. Security group rules are `ingress` and
`egress` arrays on the group (`protocol`, `from_port`, `to_port`, `cidrs`,
`security_groups`), because a live permission graph has no single shape to
guess. Load balancer `listeners` are `{ "protocol", "port" }` on the node.

inframap's idea of dropping IAM noise is the same cut this importer makes:
VPCs, subnets, security groups, load balancers, databases, the EC2 and ECS
workloads those groups attach to, and the external endpoints the rules name.

## Working with GRC diagrams

- **Keep source next to renders.** Commit the diagram JSON source beside any
  rendered SVG, PNG, or PDF so later changes can run `diagram-kit diff` and
  re-render deterministically.
- **Control register validation.** When a repository has a control register at
  `controls/common-controls.csv` (configurable via `CONTROLS_CSV` in
  `src/audit.ts`), `check` and `render --audit-sidecar` validate `controlIds`
  and `audit.mappings` against it automatically.
- **Drafts stay drafts until reviewed.** Leave `audit.status` as `draft` until
  a human approver signs off; `check --for-audit` enforces approval, owners,
  citations, and review expiration.

## Library use

From an ES module run with tsx, as the CLI is, import the package source by
path:

```ts
import { renderDiagram, renderWithEngine } from "./src/index.ts";

const { svg, png, issues } = await renderDiagram(json, { format: "png", scale: 2 });
const c4 = await renderWithEngine("pele", { kind: "mermaid", text }, { format: "pdf" });
const { drawio } = await renderWithEngine("drawio", { kind: "diagram", value: json });
const dfd = await renderWithEngine("graphviz", { kind: "text", language: "dot", text: dot }, { format: "png" });
const seq = await renderWithEngine("plantuml", { kind: "text", language: "plantuml", text: puml }, { format: "svg" });
const chart = await renderWithEngine("vega", { kind: "text", language: "vega-lite", text: spec }, { format: "pdf" });
```

`renderWithEngine(id, source, options)` takes a source of `{ kind: "diagram",
value }`, `{ kind: "mermaid", text }`, or `{ kind: "text", language, text }`
and returns `svg`, `png`, `pdf`, or `drawio` when asked, `width`, `height`,
`issues`, `notes`, and, from `native` and `drawio`, the full `renderDiagram`
result as `model`. `listEngines`, `getEngine`, `enginesFor`, `enginesWriting`,
`languageFor`, `registerEngine`, `defineSvgEngine`, and `normalizeSvg` are
exported too.

`layoutDiagram`, `renderSvg`, `svgToPng`, `checkLayout`, `describeLayout`,
`importEraser`, `importEraserCode`, `importAttackTree`, `importDrawio`, `importMermaid`, `buildAccessGraph`, `attackHeatmap`,
`exportAttackLayer`, `resolveIcon`, `listIcons`, `checkAudit`, `diffDiagrams`, `formatDiff`, `buildControlCoverage`, and `buildFrameworkCrosswalk` are exported for finer control.

`importStructurizr(code, { view })` returns one view of a Structurizr
workspace as a diagram, `listStructurizrViews` lists the views, and
`exportStructurizrSource(code, "dot" | "d2" | "plantuml")` writes one as text.
They read `!include` only through an `include` callback; `importStructurizrFile`
supplies one limited to the workspace's directory. `IMPORTERS` is the list
`diagram-kit importers` prints.

## Development

```bash
npm ci
npm run check   # TypeScript
npm test        # vitest, including CLI integration tests (PDF tests use poppler: pdftotext, pdfinfo, pdftoppm)
npm run coverage  # the same tests with a v8 line and branch report in coverage/
```

`package-lock.json` pins every dependency. Change dependencies with npm 11 or
later: npm 10 stops with `Cannot read properties of null (reading 'edgesOut')`
while resolving vitest's optional peer dependencies. `npm ci` works with
either. If `npm install` stops with that error on npm 10, run npm 11 through
npx instead:

```bash
npx npm@11 install <package>
```

### Adding an engine

An engine that turns text into SVG is one file in `src/engines/` plus a test.
`defineSvgEngine` does the rest: the size cap, the shared normalization, the
background, PNG, and PDF with the page-image fallback.

```ts
export const d2Engine = defineSvgEngine({
  id: "d2",
  name: "D2",
  summary: "D2, for software architecture diagrams.",
  inputs: ["text"],
  languages: [{ id: "d2", name: "D2", extensions: [".d2"] }],
  status: async () => ({ available: true, version: "…" }),
  async draw(source, { fontFamily }) {
    if (source.kind !== "text") throw new EngineInputError("d2", "the d2 engine draws D2 only");
    return { svg: await drawD2(source.text, fontFamily) };
  },
});
```

Register it at the bottom of `src/engines/registry.ts`. The declared
extensions route `render arch.d2` to `{ kind: "text", language: "d2" }`,
and `render arch.d2` without `--engine` names the engine that draws it.
An engine with several layout algorithms lists them in `layouts`, default
first; `renderWithEngine` refuses any other `--layout`, and `draw` gets the
chosen one, the diagram's directory (`baseDir`), and whether the background
is painted.
Set `pdf: "raster"` if the engine's SVG is known not to convert to vector
PDF. Pin a new dependency to an exact version, make it optional if it is
large or native, and have `status()` report a missing or wrong version
instead of throwing. `src/engines/svgEngine.test.ts` shows the tests to copy,
and `src/engines/graphviz.ts` is a complete engine with an optional
WebAssembly package.

An engine that writes a file format of its own implements `DiagramEngine`
directly and lists that format in `formats`, default first;
`src/engines/drawio.ts` is the example.

## Updating the vendored icons

AWS, Google Cloud, and Azure publish new icon packages a few times a year.
Download and unzip the package, then rebuild the bundled set from
`diagram-kit/`:

```bash
npm run vendor-icons -- aws /path/to/Icon-package_MMDDYYYY
npm run vendor-icons -- gcp /path/to/google-cloud-legacy-icons /path/to/core-products-icons /path/to/category-icons
npm run vendor-icons -- azure /path/to/Azure_Public_Service_Icons
```

## License and notices

MIT License (see the repository root [`LICENSE`](../../LICENSE)). Bundled fonts,
the MITRE ATT&CK subset fixture, and third-party cloud/brand icon notices are
documented in [`NOTICE`](NOTICE) and [`assets/NOTICE.md`](assets/NOTICE.md).
```

Sources and terms for every bundled asset are in
[`assets/NOTICE.md`](assets/NOTICE.md).
