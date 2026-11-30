// Project a folded sheet, then shade the over-under crossings in its local
// coordinates. The grid is generated from vertex IDs and needs no GPU buffers.
const COLUMNS = 30;
const ROWS = 25;
export const WEAVE_VERTEX_COUNT = COLUMNS * ROWS * 6;

export const WEAVE_VERT = /* glsl */ `#version 300 es
precision highp float;

uniform float uProgress;
out vec2 vSheet;
out float vLight;

const ivec2 CORNERS[6] = ivec2[6](
  ivec2(0, 0), ivec2(1, 0), ivec2(0, 1),
  ivec2(1, 0), ivec2(1, 1), ivec2(0, 1)
);

void main() {
  int cell = gl_VertexID / 6;
  ivec2 origin = ivec2(cell % ${COLUMNS}, cell / ${COLUMNS});
  vSheet = vec2(origin + CORNERS[gl_VertexID % 6]) / vec2(${COLUMNS}, ${ROWS}) * 2.0 - 1.0;
  float u = vSheet.x, v = vSheet.y;
  float woven = smoothstep(0.0, .5, uProgress);
  float gaps = smoothstep(.5, 1.0, uProgress);

  float a = 2.6*u - .85*v + .72*woven + .14*gaps;
  float b = 2.1*v + u + .3;
  float c = 2.6*v + 1.8*u;
  float height = .47*sin(a) + .26*cos(b) + .115*sin(c);
  vec2 slope = vec2(1.222*cos(a) - .26*sin(b) + .207*cos(c),
                    -.3995*cos(a) - .546*sin(b) + .299*cos(c));
  vLight = clamp(dot(normalize(vec3(-slope, 1.0)), vec3(.37, .40, .70)), 0.0, 1.0);

  vec2 projected = vec2(1.02*u + .40*v, .25*u - .71*v + .71*height);
  gl_Position = vec4(projected / 1.52, -(height + .30*v) * .5, 1.0);
}
`;

export const WEAVE_FRAG = /* glsl */ `#version 300 es
precision highp float;
precision highp int;

uniform float uProgress;
in vec2 vSheet;
in float vLight;
out vec4 fragColor;

const vec3 WARP[5] = vec3[5](
  vec3(64,130,133), vec3(85,157,153), vec3(99,168,163), vec3(62,125,135), vec3(118,166,159)
);
const vec3 WEFT[5] = vec3[5](
  vec3(178,191,174), vec3(202,202,173), vec3(157,180,172), vec3(214,207,178), vec3(170,193,182)
);

// An 8×8 ordered threshold anchored to the pixels, so a held pose never shimmers.
int bayer2(ivec2 p) {
  int x = p.x & 1, y = p.y & 1;
  return 2 * (x ^ y) + y;
}
float threshold(ivec2 p) {
  return (float(16 * bayer2(p) + 4 * bayer2(p >> 1) + bayer2(p >> 2)) + .5) / 64.0;
}

void main() {
  float woven = smoothstep(0.0, .5, uProgress);
  float gaps = smoothstep(.5, 1.0, uProgress);
  vec2 cell = (vSheet + 1.0) * vec2(9, 7);
  ivec2 thread = ivec2(floor(cell));
  vec2 across = (fract(cell) - .5) / mix(vec2(.32, .34), vec2(.395), woven);
  float row = float(thread.y);

  // During Search the loose weft ends have different lengths. They feed into
  // the warp as the comparison section arrives.
  float looseEnd = -.37 + .18*sin(row*1.79) + .33*cos(row*.82);
  bool hasWeft = abs(across.y) < 1.0 && vSheet.x >= mix(looseEnd, -1.13, woven);
  bool hasWarp = abs(across.x) < 1.0;
  if (!hasWarp && !hasWeft) discard;

  // Open two missing patches for the assessment chapter, through both layers.
  vec2 patchA = abs((vSheet - vec2(.24, -.09)) / vec2(.22, .19));
  vec2 patchB = abs((vSheet - vec2(.63, .42)) / vec2(.13, .12));
  if (min(max(patchA.x, patchA.y), max(patchB.x, patchB.y)) < gaps) discard;

  bool warpOnTop = hasWarp && (!hasWeft || ((thread.x + thread.y) & 1) == 0);
  float width = warpOnTop ? across.x : across.y;
  float along = warpOnTop ? cell.y : cell.x;
  vec3 yarn = warpOnTop ? WARP[thread.x % 5] : WEFT[thread.y % 5];
  if ((warpOnTop && thread.x == 12) || (!warpOnTop && thread.y == 4)) yarn = vec3(234,159,115);

  float curve = sqrt(max(0.0, 1.0 - width*width));
  float fiber = .045*sin(19.0*width) + .04*sin(37.0*width + along*.29);
  float crimp = .5 + .5*cos((along-.5)*3.141593);
  float light = (.27+.74*vLight) * (.55+.45*curve) * (.92+.08*crimp);
  light *= hasWarp && hasWeft ? 1.0 : .90;
  float shade = clamp(floor((light+fiber)*8.0 + threshold(ivec2(gl_FragCoord.xy))) / 8.0, 0.0, 1.12);
  float edge = smoothstep(0.0, .10, 1.0 - abs(width));
  fragColor = vec4(mix(vec3(12,23,29), yarn, shade) / 255.0, edge);
}
`;
