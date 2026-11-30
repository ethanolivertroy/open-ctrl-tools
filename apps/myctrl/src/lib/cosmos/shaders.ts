// A single triangle covers the viewport. All three scenes share the same sky,
// film grain and exposure, so scrubbing backwards reproduces the same frame.
export const FULLSCREEN_VERT = /* glsl */ `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const FLIGHT_FRAG = /* glsl */ `#version 300 es
precision highp float;
precision highp int;

uniform vec2 uSize;
uniform float uProgress;
uniform bool uLight;
uniform bool uMonochrome;
out vec4 fragColor;

float square(float x) { return x * x; }

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
             mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y);
}

// Ordered 8×8 Bayer threshold in screen pixels. No time or camera offset.
int bayer2(ivec2 p) {
  int x = p.x & 1, y = p.y & 1;
  return 2 * (x ^ y) + y;
}
float threshold(ivec2 p) {
  return (float(16 * bayer2(p) + 4 * bayer2(p >> 1) + bayer2(p >> 2)) + .5) / 64.0;
}

void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  uv.y = 1.0 - uv.y;
  float aspect = uSize.x / uSize.y;
  float portrait = 1.0 - smoothstep(.75, 1.35, aspect);
  float lift = smoothstep(0.0, .5, uProgress);
  float orbit = smoothstep(.5, 1.0, uProgress);

  // The view tips up during ascent, then down along the planet's limb.
  float bend = uv.x - .56;
  float horizon = .746 + .30 * lift - mix(.40, .72, portrait) * orbit
                + (.34 * bend * bend + .11 * bend) * min(aspect, 2.0);
  float altitude = horizon - uv.y;
  float sunX = mix(.72, .66, portrait);
  float glow = exp(-square((uv.x - sunX) * min(aspect, 2.1) * 3.5));
  vec2 cloudUV = uv * vec2(aspect * 8.0, 16.0);
  cloudUV += vec2(lift * .6, orbit * .4);
  float cloud = .55 * noise(cloudUV) + .31 * noise(cloudUV * 3.1) + .14 * noise(cloudUV * 8.7);
  float warm = glow * exp(-abs(altitude) * 9.0) * (1.0 - orbit);
  float rim = exp(-abs(altitude) * 210.0);
  float tone = .03 + .066 * cloud + .15 * exp(-abs(altitude) * 6.0);
  if (altitude >= 0.0) {
    float star = hash(floor(gl_FragCoord.xy));
    tone += step(.9993, star) * (.22 + .26 * hash(gl_FragCoord.yx)) * smoothstep(.02, .2, altitude);
    tone += warm * (.58 + .28 * cloud) + rim * (.28 + .46 * glow);
    tone += (cloud - .5) * .13 * exp(-altitude * 5.0);
  } else {
    tone = .025 + .055 * cloud + (.26 + .42 * glow) * exp(altitude * 95.0);
  }

  // Backlit exhaust fans out behind a single point of light. Its folds
  // widen with distance from the tip, like smoke in a long exposure.
  float plume = lift * (1.0 - orbit);
  float sunBend = sunX - .56;
  float launchY = .746 + (.34 * sunBend * sunBend + .11 * sunBend) * min(aspect, 2.0);
  vec2 tip = vec2(sunX + mix(.13, .16, portrait) * lift, mix(launchY, mix(.205, .235, portrait), lift));
  float behind = tip.x - uv.x;
  float lengthX = mix(.52, .63, portrait);
  float tail = clamp(behind / lengthX, 0.0, 1.0);
  float path = tip.y + behind * mix(.48 + .80 * behind, .19 + .24 * behind, portrait);
  float spread = .002 + .103 * pow(tail, 1.25);
  float offset = (uv.y - path) / spread + (cloud - .5) * .85;
  float body = exp(-offset * offset * 1.5);
  float folds = .5 + .5 * cos(tail * 19.0 + offset * 4.0 + cloud * 2.8);
  float edge = exp(-square((offset + .72) * 5.0));
  float envelope = plume * step(0.0, behind) * (1.0 - smoothstep(.62, 1.0, tail));
  tone += envelope * ((.31 + .52 * cloud + .32 * folds) * body + .26 * edge);
  warm = max(warm, envelope * body * (1.0 - tail));
  vec2 head = (uv - tip) * vec2(aspect, 1.0);
  float pinpoint = plume * exp(-length(head) * 260.0);
  tone += pinpoint;
  warm = max(warm, pinpoint);

  // A second, finer curve crosses the horizon at orbital altitude.
  float track = mix(1.05 - .56 * uv.x + .37 * bend * bend,
                    .51 - .18 * uv.x + .10 * bend * bend, portrait) - .09 * orbit;
  float along = uv.x - mix(.66, .85, orbit);
  float distanceToTrack = abs(uv.y - track);
  float rail = exp(-distanceToTrack * 300.0);
  tone += orbit * (rail * (.25 + .60 * exp(-along * along * 18.0))
        + .62 * exp(-length(vec2(along * aspect, distanceToTrack)) * 260.0));

  // Leave quiet sky around the text. Portrait layouts have copy below the plume.
  float copyMask = (1.0 - smoothstep(.19, .62, uv.x)) * (1.0 - portrait)
                 + portrait * (1.0 - smoothstep(.0, .21, abs(uv.y - .53)));
  tone *= 1.0 - .48 * copyMask;
  float level = floor(clamp(tone, 0.0, 1.0) * 7.0 + threshold(ivec2(gl_FragCoord.xy))) / 7.0;
  vec3 base = uLight ? vec3(.985, .982, .974) : vec3(.049, .058, .094);
  vec3 cold = uLight ? vec3(.25, .31, .44) : vec3(.79, .84, .96);
  vec3 ember = uLight ? vec3(.57, .28, .12) : vec3(1.0, .79, .53);
  vec3 ink = mix(cold, ember, clamp(warm * 1.65, 0.0, 1.0));
  vec3 color = mix(base, ink, pow(level, 1.28));
  if (uMonochrome) color = vec3(dot(color, vec3(.2126, .7152, .0722)));
  fragColor = vec4(color, 1.0);
}
`;
