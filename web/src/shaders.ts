// GLSL for the spore cloud (ADR 012).
//
// Points and edge lines share one placement function, so a line's two ends move
// exactly with the spores they connect. `driftAt` and `Placement.rest` in
// cloud/placement.ts mirror `drift` and `placeAt` here for picking and labels —
// change one, change the other.

export const COMMON = /* glsl */ `
uniform float uTime;       // seconds of drift; frozen while motion is off
uniform float uIntro;      // 0 → 1 while the spores fly in from the outside
uniform float uDrift;      // drift amplitude in world units; 0 = at rest
uniform float uYear;       // spores created after this year are hidden
uniform float uPull;       // 0 = pipeline position, 1 = centre of the laws it is linked to
uniform float uSpread;     // scales the whole cloud around its centre
uniform float uDepth;      // share of the z axis kept: 1 = full 3D, 0 = flat (setView in cloud.ts)
uniform float uFlat;       // 0 = x/y of the 3D cloud, 1 = x/y of the pipeline's flat map
uniform float uSaturation; // 1 = colours as the pipeline made them
uniform float uFog;        // how fast light fades with distance from the camera; 0 = not at all

attribute vec3 aStart;
attribute vec3 aHome;      // centre of the linked laws (its own position if it has none)
attribute vec4 aFlat;      // flat map: xy = position, zw = centre of the linked laws
attribute float aSeed;
attribute float aYear;
attribute vec3 aColor;

varying vec3 vColor;

vec3 drift(float s, float t) {
  return vec3(sin(t * .31 + s * 6.283), sin(t * .27 + s * 12.1 + 1.7), sin(t * .23 + s * 19.3 + 4.1))
    + .5 * vec3(sin(t * .11 + s * 31.), sin(t * .13 + s * 47.), sin(t * .09 + s * 71.));
}

vec3 placeAt(vec3 start, vec3 rest, vec3 home, vec4 onMap, float seed) {
  float e = clamp(uIntro * 1.5 - seed * .5, 0., 1.);
  e = e * e * (3. - 2. * e);
  vec3 p = mix(rest, home, uPull);
  // 2D and 2.5D: the laws move to their place on the flat map, where they
  // do not cover each other, and the depth is pressed (almost) flat
  p.xy = mix(p.xy, mix(onMap.xy, onMap.zw, uPull), uFlat);
  p *= uSpread;
  vec3 d = drift(seed, uTime) * uDrift;
  p.z *= uDepth;
  d.z *= uDepth;
  return mix(start, p, e) + d;
}

vec3 place() {
  return placeAt(aStart, position, aHome, aFlat, aSeed);
}

vec3 tint(vec3 c) {
  return max(mix(vec3(dot(c, vec3(.299, .587, .114))), c, uSaturation), 0.);
}

float fog(float depth) {
  return exp(-uFog * depth / 300.);
}
`

export const POINT_VERTEX = /* glsl */ `
${COMMON}
uniform float uPx;            // world size → pixels at distance 1
uniform float uSize;          // scales every spore
uniform float uSizeContrast;  // 0 = all the same size, 1 = as the pipeline sized them
uniform float uPulse;
uniform float uSelected;      // 1 while a spore is selected
attribute float aSize;
attribute float aDim;         // 1 = normal, <1 = dimmed, >1 = selected
varying float vLight;

void main() {
  vec4 mv = modelViewMatrix * vec4(place(), 1.);
  gl_Position = projectionMatrix * mv;
  float visible = step(aYear, uYear);
  float pulse = 1. + uPulse * sin(uTime * 1.3 + aSeed * 40.) * step(.01, uDrift);
  float px = pow(aSize, uSizeContrast) * uSize * pulse * (.75 + .25 * min(aDim, 1.6)) * uPx / max(-mv.z, 1.);
  gl_PointSize = visible * clamp(px, 2., 240.);
  vColor = tint(aColor);
  // the selected spore and its neighbours stay bright however deep they sit
  vLight = min(aDim, 1.3) * mix(fog(-mv.z), 1., uSelected * step(1., aDim));
}
`

export const POINT_FRAGMENT = /* glsl */ `
uniform float uGlow;
uniform float uHalo;
uniform float uBall;   // 0 = glowing light, 1 = solid ball (setBall in looks/classic.ts)
varying vec3 vColor;
varying float vLight;

// A ball fills this share of the point's square — about what reads as the
// body of the light, so switching styles does not change the apparent sizes.
const float BALL = .55;

void main() {
  vec2 q = vec2(gl_PointCoord.x, 1. - gl_PointCoord.y) * 2. - 1.;
  float d = length(q);
  if (d > 1.) discard;
  if (uBall > .5) {
    // The disc read as a sphere seen head-on: its normal follows from where
    // on the disc the pixel sits. One light from the upper left, a little
    // fill light so the dark side keeps its colour.
    float r = d / BALL;
    if (r > 1.) discard;
    vec3 n = vec3(q / BALL, sqrt(1. - r * r));
    vec3 light = normalize(vec3(-.45, .55, .7));
    float diffuse = max(dot(n, light), 0.);
    float shine = pow(max(dot(n, normalize(light + vec3(0., 0., 1.))), 0.), 28.);
    vec3 c = vColor * (.3 + .8 * diffuse) + shine * .35;
    gl_FragColor = vec4(c * min(vLight, 1.15) * uGlow, 1. - smoothstep(.93, 1., r));
    return;
  }
  float core = smoothstep(.42, .12, d);
  float halo = exp(-d * d * 3.2) * .55 * uHalo;
  float a = (core * .6 + halo * .6) * (1. - smoothstep(.8, 1., d));
  gl_FragColor = vec4((vColor + core * .2) * a * vLight * uGlow, 1.);
}
`

// Each reference is a thin quad, not a GL line: GL lines are one pixel wide on
// almost every device. The quad is widened in screen space, so "Dicke" is in
// pixels at any zoom.
export const LINE_VERTEX = /* glsl */ `
${COMMON}
uniform float uSelected;   // 1 while a spore is selected
uniform float uLine;       // brightness of the resting web
uniform float uLit;        // brightness of the selected spore's edges
uniform float uLineWidth;  // device pixels
uniform vec2 uViewport;    // device pixels
attribute vec3 aOther;       // the far end of this reference …
attribute vec3 aOtherStart;
attribute vec3 aOtherHome;
attribute vec4 aOtherFlat;
attribute float aOtherSeed;
attribute float aSide;     // which edge of the quad: -1 / +1
attribute float aLit;      // 1 on the edges of the selected spore
varying float vAlpha;
varying float vSide;

void main() {
  vec4 a = modelViewMatrix * vec4(place(), 1.);
  vec4 b = modelViewMatrix * vec4(placeAt(aOtherStart, aOther, aOtherHome, aOtherFlat, aOtherSeed), 1.);
  float depth = -a.z;
  // An end behind the camera has no meaningful screen position: cut the
  // segment at the near plane first.
  const float near = -1.01;
  if (a.z > near && b.z < near) a = mix(b, a, (near - b.z) / (a.z - b.z));
  if (b.z > near && a.z < near) b = mix(a, b, (near - a.z) / (b.z - a.z));
  vec4 ca = projectionMatrix * a;
  vec4 cb = projectionMatrix * b;
  vec2 along = (cb.xy / cb.w - ca.xy / ca.w) * uViewport;
  float len = length(along);
  vec2 normal = len > 1e-4 ? vec2(-along.y, along.x) / len : vec2(0.);
  float width = max(uLineWidth * mix(1., 1.5, aLit), 1.);
  ca.xy += normal * aSide * width / uViewport * ca.w;
  gl_Position = ca;

  vColor = tint(aColor);
  vSide = aSide;
  float rest = mix(.035, .008, uSelected) * uLine * fog(depth);
  vAlpha = step(aYear, uYear) * uIntro * uIntro * uIntro * mix(rest, uLit, aLit);
}
`

export const LINE_FRAGMENT = /* glsl */ `
uniform float uLineWidth;
varying vec3 vColor;
varying float vAlpha;
varying float vSide;

void main() {
  // wide lines fade towards their edges; a one-pixel line stays solid
  float soft = mix(1., 1. - vSide * vSide, clamp(uLineWidth - 1., 0., 1.));
  gl_FragColor = vec4(vColor * vAlpha * soft, 1.);
}
`
