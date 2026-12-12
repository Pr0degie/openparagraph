// "Myzel": a macro photograph of a living fungal colony in dark, damp humus.
//
// A law is a small fruiting body — a matte cap on a stipe — that grows outward
// from the middle of the cloud (in the flat views: up from the map), so the
// colony shows caps from above on the side facing the viewer, gills on the far
// side and little toadstools along its outline. A reference is a cream hypha
// from stipe base to stipe base, with slow nutrient pulses running from the
// citing law to the cited one. Under both lies the felt: one soft puff per
// connected law, summed in a quarter-resolution buffer and shaded like a
// cushion — it gives the colony its body when the single threads are too fine
// to see. Depth of field hangs on `uFocus`: only the slab around the point the
// viewer looks at is distinct, the rest melts into the ground.
//
// Per frame: the felt puffs into a quarter-resolution target, then one scene
// straight onto the canvas — ground + felt (the only full-screen pass), far
// and dimmed bodies, sharp bodies, their soft edges, hyphae, near bodies. The
// ground itself is baked once into a small panorama.

import * as THREE from 'three'
import { COMMON } from '../shaders'
import { lawInstances, quadShape, referenceInstances } from './instances'
import type { LookFactory } from './look'

const SEGMENTS = 8 // quads per hypha
const FELT_SCALE = 0.25 // felt buffer: share of the canvas resolution
const GROUND_SIZE = [1024, 512] as const // baked panorama of the ground

// What both vertex and fragment shaders know: the palette (display values —
// like the classic look there is no colour-space pass) and the air between
// the viewer and the ground.
const SHARED = /* glsl */ `
uniform float uFocus;     // distance to what the viewer looks at
uniform vec2 uViewport;   // device pixels
uniform float uRatio;     // device pixels per CSS pixel

const vec3 LIGHT = vec3(-.3041, .8687, .3909);  // daylight seeping down, in world space
const vec3 DEEP = vec3(.082, .060, .042);       // humus in shadow
const vec3 UMBER = vec3(.205, .150, .100);      // warm soil
const vec3 MOSS = vec3(.165, .175, .100);
const vec3 MIST = vec3(.400, .375, .310);       // damp lit air
const vec3 CREAM = vec3(.930, .895, .800);      // a hypha in the light
const vec3 CREAM_SHADE = vec3(.520, .470, .380);
const vec3 NUTRIENT = vec3(.965, .790, .500);
const vec3 PALE = vec3(.700, .640, .510);       // flesh: stipes, gills, margins

float hash11(float p) { p = fract(p * .1031); p *= p + 33.33; p *= p + p; return fract(p); }
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float noise2(vec2 x) {
  vec2 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
  return mix(mix(hash12(i), hash12(i + vec2(1., 0.)), f.x), mix(hash12(i + vec2(0., 1.)), hash12(i + vec2(1., 1.)), f.x), f.y);
}

// The broad light of the ground in a world direction — what things sink into
// with distance. The baked ground is this, mottled.
vec3 air(vec3 d) {
  float up = d.y * .5 + .5;
  float pool = pow(max(dot(d, LIGHT) * .5 + .5, 0.), 2.6);
  vec3 c = mix(DEEP, UMBER, smoothstep(.05, .8, up));
  return mix(c, MIST, pool * .46);
}
`

// Vertex shaders only (needs COMMON): optics, growth, and the anatomy every
// shader has to agree on — which way a body grows, how long its stipe is.
const OPTICS = /* glsl */ `
uniform float uSize;
uniform float uSizeContrast;

// Circle of confusion in device pixels. Like a real lens the depth of field is
// shallow up close and deep from afar, so the whole colony stays readable.
float coc(float z) {
  float macro = min(1., 46. / uFocus);
  return min(.034 * uViewport.y * abs(z - uFocus) / max(z, 1.) * macro, .045 * uViewport.y);
}
// How far something has sunk into the air: behind the focus the ground closes in.
float hazeAt(float z) {
  float behind = 1. - exp(-max(z - uFocus, 0.) / (.7 * uFocus));
  return 1. - (1. - .86 * behind) * fog(z);
}
// Whatever hangs between the viewer and the focus fades out instead of veiling it.
float nearFade(float z) { return smoothstep(.3, .74, z / uFocus); }
// 0 → 1 while a law's year comes up (the time slider sweeps continuously).
float grown() { return clamp((uYear - aYear) * 2. + 1., 0., 1.); }
// Bodies grow away from the middle of the colony; on the flat map, up from it.
vec3 axisOf(vec3 p, float seed) {
  vec3 jitter = vec3(sin(seed * 91.7), sin(seed * 57.3 + 1.), sin(seed * 33.1 + 2.));
  vec3 radial = normalize(p + jitter * 14. + vec3(0., 1e-3, 0.));
  return normalize(mix(radial, vec3(0., 0., 1.), uFlat * .999));
}
float stipeOf(float seed) { return 1.15 + .55 * fract(seed * 53.7); }  // in cap radii
float radiusOf(float size) { return .29 * pow(size, uSizeContrast) * uSize; }
`

// Fragment shaders: the last touch every pixel gets.
const FINISH = /* glsl */ `
uniform float uExposure;
vec3 finish(vec3 c) {
  vec2 p = gl_FragCoord.xy / uViewport - .5;
  p.x *= min(uViewport.x / uViewport.y, 1.6);
  float edge = smoothstep(.42, 1.05, length(p));
  c = mix(c, c * .5 + DEEP * .35, edge * .6);  // vignette into humus, not into black
  return c * uExposure;
}
`

// ── fruiting bodies ──────────────────────────────────────────────────────────
//
// One quad per law, four times: uPass 0 = what lies behind the sharp bodies
// (out of focus beyond the focal slab, or dimmed by a selection), 1 = the
// sharp bodies (writes depth), 2 = their soft outline, contact shadow and the
// ring, 3 = out of focus in front of the slab, 4 = the selected law, over
// everything.
const BODY_VERTEX = /* glsl */ `
${COMMON}
${SHARED}
${OPTICS}
uniform float uPulse;
uniform float uSelected;
uniform float uPass;
uniform vec3 uLightV;      // LIGHT in view space
attribute vec2 aCorner;
attribute float aSize;
attribute float aDim;
varying vec2 vQ;           // place on the body, in cap radii: x along its axis on screen, 0 = under the cap's middle
varying vec2 vAx;          // the axis seen from the camera: (sideways, towards the viewer)
varying vec3 vLb;          // the light in the body's own frame
varying vec3 vHazeCol;
varying vec4 vP;           // seed, -, radius in px, blur in px
varying vec4 vS;           // opacity, haze, 1 = the selected law, stipe length on screen

const float CAP = .62;     // height of a cap in radii

void main() {
  vec3 p = place();
  vec4 mv = modelViewMatrix * vec4(p, 1.);
  float z = -mv.z;
  float g = grown();
  g = g * g * (3. - 2. * g);
  float chosen = step(1.01, aDim);
  float ghost = 1. - step(1., aDim);           // dimmed while another law is selected
  float present = step(1., aDim) * uSelected;  // the selected law and its neighbours
  float breath = 1. + uPulse * sin(uTime * 1.3 + aSeed * 40.) * step(.01, uDrift);
  float R = radiusOf(aSize) * breath * g * (1. - .18 * ghost + .1 * chosen);
  float ppu = projectionMatrix[1][1] * uViewport.y * .5 / max(z, .1);
  float Rpx = clamp(R * ppu, 1.15 * uRatio, 56. * uRatio);
  R = Rpx / ppu;

  // the selected law is always crisp, its neighbours nearly
  float blur = coc(z) * (1. - chosen) * (1. - .7 * present);
  bool soft = blur > max(1.3 * uRatio, .12 * Rpx);
  bool front = z < uFocus;
  bool mine = uPass < .5 ? (ghost > .5 || (soft && !front))
    : uPass < 2.5 ? (ghost < .5 && !soft && chosen < .5)
    : uPass < 3.5 ? (ghost < .5 && soft && front)
    : chosen > .5;

  vec3 a = normalize(mat3(modelViewMatrix) * axisOf(p, aSeed));
  float s = length(a.xy);
  vec2 u = s > 1e-3 ? a.xy / s : vec2(0., 1.);
  vec2 v = vec2(-u.y, u.x);
  float len = stipeOf(aSeed) * s;

  // The quad: around the cap (which reaches from -B to A along the axis and is
  // centred on the law), longer where the stipe sticks out, wider for blur,
  // contact shadow and ring.
  float A = sqrt(a.z * a.z + CAP * CAP * s * s), B = abs(a.z);
  float shift = (A - B) * .5;
  bool outline = (uPass > 1.5 && uPass < 2.5) || uPass > 3.5;
  float pad = .16 + blur / Rpx + (outline ? .4 : 0.);
  float lo = -max(B, len + .24) - shift - pad;
  float hi = A - shift + pad;
  float wide = 1. + pad;
  if (outline && chosen > .5) { lo = min(lo, -1.8); hi = max(hi, 1.8); wide = 1.8; }
  vec2 q = vec2(mix(lo, hi, aCorner.x * .5 + .5), aCorner.y * wide);
  mv.xy += (u * q.x + v * q.y) * R;
  gl_Position = projectionMatrix * mv;
  // the flat picture stands a little in front of the law, so threads end under the cap
  vec4 lifted = projectionMatrix * vec4(mv.xy, mv.z + R * .6, 1.);
  gl_Position.z = lifted.z / lifted.w * gl_Position.w;
  if (!mine || z < 1.5 || g <= 0.) gl_Position = vec4(2., 2., 2., 1.);

  vQ = vec2(q.x + shift, q.y);
  vAx = vec2(s, a.z);
  vLb = vec3(dot(uLightV, vec3(-a.z * u, s)), dot(uLightV.xy, v), dot(uLightV, a));
  float speck = smoothstep(1.2, 5., Rpx / uRatio);
  vColor = tint(max(mix(vec3(dot(aColor, vec3(.3, .5, .2))) * vec3(1.06, 1., .88), aColor, .62 + .38 * speck + .9 * uFlat * (1. - speck)), 0.));
  float inside = exp(-dot(p, p) / (2. * 90. * 90. * uSpread * uSpread)) * (1. - .8 * uSelected);
  vHazeCol = mix(air(normalize(p - cameraPosition)), vec3(.47, .43, .35), inside * .8);

  float opacity = mix(.74, 1., max(smoothstep(1.2, 3.6, Rpx / uRatio), uFlat));  // specks stay quiet
  if (soft) opacity *= clamp(pow(Rpx / (Rpx + blur), 1.6), .05, 1.) * (front ? .75 * nearFade(z) : .9);
  opacity *= mix(1., (.24 + .76 * aDim) * nearFade(z), ghost);
  float haze = hazeAt(z) * (1. - chosen) * (1. - .8 * present);
  haze = max(haze, ghost * (1. - aDim) * .82);
  opacity *= 1. - .6 * haze * (1. - ghost);
  vP = vec4(aSeed, 0., Rpx, blur);
  vS = vec4(opacity, haze, chosen, len);
}
`

const BODY_FRAGMENT = /* glsl */ `
${SHARED}
${FINISH}
uniform float uPass;
uniform float uTime;
varying vec2 vQ;
varying vec2 vAx;
varying vec3 vLb;
varying vec3 vColor;
varying vec3 vHazeCol;
varying vec4 vP;
varying vec4 vS;

const float CAP = .62;
const float STIPE = .17;                      // half its width, in cap radii
const vec3 AMBIENT = vec3(.41, .36, .30);     // bounce from the ground
const vec3 KEY = vec3(.93, .88, .78);

void main() {
  float s = vAx.x, az = vAx.y, seed = vP.x, Rpx = vP.z, blur = vP.w, len = vS.w;
  float A = sqrt(az * az + CAP * CAP * s * s), B = max(abs(az), .04);
  float big = Rpx / uRatio;
  bool fine = big > 6. && blur < .3 * Rpx && !(uPass > 2.5 && uPass < 3.5);  // what fades out in front needs no detail
  vec2 q = vQ;
  // no cap is a perfect circle
  if (fine) q += .045 * vec2(sin(q.y * 2.3 + seed * 40. + uTime * .3), sin(q.x * 3.1 + seed * 23. - uTime * .23))
    + .018 * vec2(sin(q.y * 6.7 - seed * 11.), sin(q.x * 5.3 + seed * 61.));
  float aa = max(1., blur) / Rpx;

  // the cap: a dome on a round base, seen at any angle — the base's ellipse
  // towards the stipe, the dome's towards the top
  float Ax = q.x > 0. ? A : B;
  vec2 e = vec2(q.x / Ax, q.y);
  float sdCap = (dot(e, e) - 1.) / max(length(vec2(2. * e.x / Ax, 2. * e.y)), .25);
  float covCap = clamp(.5 - sdCap / aa, 0., 1.);
  // the stipe: from under the cap away along the axis, dissolving into the felt
  float along = clamp(-q.x, 0., len);
  float f = along / max(len, .05);
  float rs = STIPE * (1. + .35 * f);
  float sdStipe = length(vec2(q.x + along, q.y)) - rs;
  float covStipe = clamp(.5 - sdStipe / aa, 0., 1.) * min(1., 2. * rs / aa) * (1. - smoothstep(.45, 1., f));
  float cov = max(covCap, covStipe);

  float under = 0., ring = 0.;
  bool rim = uPass > 1.5 && uPass < 2.5;
  if (uPass > .5 && uPass < 1.5 && cov < .5) discard;
  if (rim && cov >= .5) discard;
  if (rim || uPass > 3.5) {
    // seated in the felt: a soft shadow around the foot of everything big enough
    float away = max(min(sdCap, sdStipe + f * .3), 0.);
    under = .3 * exp(-away * 5.5) * smoothstep(3., 10., big);
    if (vS.z > .5) {
      float rho = length(vQ - vec2((A - B) * .5, 0.));
      ring = clamp(1. - abs(rho - 1.6) * Rpx / (1.1 * uRatio), 0., 1.) * .8 + .16 * smoothstep(1.6, 1.05, rho);
    }
  }
  if (cov + under + ring < .004) discard;

  vec3 pale = mix(vColor, PALE, .62);
  bool below = az < 0.;                                     // the viewer looks at the underside
  bool gills = below && dot(vec2(q.x / B, q.y), vec2(q.x / B, q.y)) < 1.;
  vec3 capCol, stipeCol;
  if (fine) {
    float detail = smoothstep(11., 26., big);
    if (gills) {
      vec2 X = vec2(-q.x / az, q.y);                        // the place on the round underside
      float r = length(X);
      float lamellae = 1.;
      if (detail > 0.) {
        float G = floor(34. + 50. * fract(seed * 7.7));
        float turn = atan(X.y, X.x) * G / 6.2832;
        float edge = smoothstep(.3, .9, abs(fract(turn) - .5) * 2.);
        float shorter = smoothstep(.5, .95, abs(fract(turn * 2. + .25) - .5) * 2.) * smoothstep(.5, .65, r) * .8;
        lamellae = mix(1., .5 + .56 * max(edge, shorter), detail * smoothstep(1.2, 3.5, 6.2832 * r * Rpx / G));
      }
      capCol = mix(pale * 1.14, vColor, .2) * lamellae;
      capCol *= .5 + .5 * smoothstep(.1, .45, r);           // deep where the gills meet the stipe
      capCol = mix(capCol, vColor * .82, smoothstep(.86, .96, r));  // the cap's rim, rolled in
      capCol *= AMBIENT * 1.25 + KEY * clamp(.42 - .5 * vLb.z, 0., 1.) * .8;
    } else {
      // where the line of sight meets the dome
      vec3 O = vec3(-az * q.x, q.y, s * q.x / CAP), D = vec3(-s, 0., -az / CAP);
      float a2 = dot(D, D), b = dot(O, D);
      vec3 P = O + (-b - sqrt(max(b * b - a2 * (dot(O, O) - 1.), 0.))) / a2 * D;
      float Z = clamp(P.z, 0., 1.);                         // 0 = margin, 1 = top
      vec3 N = normalize(vec3(P.xy, Z / CAP + .02));
      float mottle = noise2(P.xy * 3.1 + seed * 31.) * .6 + noise2(P.xy * 7.3 - seed * 17.) * .4;
      vec3 pig = vColor * (.8 + .4 * mottle);
      float rr = length(P.xy);
      float margin = smoothstep(.5, 1., rr);
      pig = mix(pig, pale, margin * .45);                   // thin and pale towards the edge
      pig *= 1. - .34 * (1. - smoothstep(.04, .34, rr));    // the umbo: a darker boss
      if (detail > 0.) {
        float th = atan(P.y, P.x);
        float G = floor(44. + 50. * fract(seed * 7.7));
        float striae = smoothstep(.25, .9, .5 + .5 * sin(th * G + 2.5 * noise2(vec2(th * 4., seed * 9.))));
        pig *= 1. - .24 * detail * smoothstep(.55, .95, rr) * striae * smoothstep(1.5, 4., 6.2832 * Rpx / G);  // the gills show through
        pig *= 1. + .18 * detail * (noise2(vec2(th * 14. + seed * 5., Z * 2.5)) - .5);      // radial fibrils
        if (fract(seed * 13.3) < .4) {
          // remnants of the veil on some caps
          vec2 cell = P.xy * (4. + 3. * fract(seed * 3.1)) + seed * 17.;
          vec2 id = floor(cell);
          vec2 o = vec2(hash12(id), hash12(id + 7.7));
          float fleck = smoothstep(.12 + .2 * o.x, .04 + .2 * o.x, length(fract(cell) - .5 - (o - .5) * .45));
          pig = mix(pig, PALE * 1.2, fleck * step(.3, o.y) * (1. - smoothstep(.55, .85, rr)) * .6 * detail);
        }
      }
      float k = clamp(dot(N, vLb) * .55 + .46, 0., 1.);
      k = k * k * (3. - 2. * k);
      capCol = pig * (AMBIENT + KEY * k);
      // matte, like velvet: a dusty sheen where the surface turns away
      float graze = pow(1. - clamp(N.x * s + N.z * az, 0., 1.), 2.5);
      capCol += mix(pig, pale, .6) * graze * (.08 + .3 * k);
      capCol *= .72 + .28 * smoothstep(0., .25, Z);
    }
    float c = clamp(q.y / rs, -1., 1.);
    float k = clamp(.55 + .4 * c * vLb.y, 0., 1.) * (.72 + .28 * sqrt(1. - c * c));
    stipeCol = mix(pale * 1.1, vColor, .15) * (AMBIENT + KEY * k) * (.96 + .04 * sin(c * 11. + seed * 30.));
  } else {
    // small or out of focus: cap, underside, stipe — each one tone
    float k = clamp(vLb.z * .5 + .5, 0., 1.);
    float r2 = dot(e, e);
    capCol = gills
      ? mix(pale, vColor, .25) * (AMBIENT * 1.2 + KEY * clamp(.4 - .5 * vLb.z, 0., 1.) * .8) * .85
      : mix(vColor * (1. - .24 * exp(-r2 * 3.)), pale, smoothstep(.45, 1., r2) * .3) * (AMBIENT + KEY * (.2 + .8 * k));
    stipeCol = mix(pale * 1.1, vColor, .15) * (AMBIENT + KEY * .55);
  }
  stipeCol *= 1. - .3 * f;
  if (!below) stipeCol *= .5 + .5 * smoothstep(B, B + .5, -q.x);  // in the cap's shadow

  vec3 col = below ? mix(capCol, stipeCol, covStipe / max(cov, 1e-3)) : mix(stipeCol, capCol, covCap / max(cov, 1e-3));
  col += NUTRIENT * .1 * vS.z;
  col = mix(col, vHazeCol, vS.y);

  float body = cov * vS.x;
  float alpha = body;
  if (under + ring > 0.) {
    // beneath the body: first the shadow, on it the ring
    float beneath = under + ring * (1. - under);
    vec3 beneathCol = mix(DEEP * .5, mix(CREAM, NUTRIENT, .45), ring / max(beneath, 1e-3));
    alpha = body + beneath * (1. - body);
    col = mix(beneathCol, col, body / max(alpha, 1e-3));
  }
  gl_FragColor = vec4(finish(col), alpha);
}
`

// ── hyphae ───────────────────────────────────────────────────────────────────
// A raw material: three's own preamble declares normal and uv, and with the
// two ends of a reference that is one attribute more than the 16 a vertex
// shader may have.
const HYPHA_VERTEX = /* glsl */ `
precision highp float;
uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;
uniform vec3 cameraPosition;
attribute vec3 position;
${COMMON}
${SHARED}
${OPTICS}
uniform float uSelected;
uniform float uLine;
uniform float uLit;
uniform float uThread;       // the width slider as a factor
uniform vec3 uLightV;
attribute vec3 aOther;
attribute vec3 aOtherStart;
attribute vec3 aOtherHome;
attribute vec4 aOtherFlat;
attribute float aOtherSeed;
attribute vec3 aEnds;        // both laws' sizes; weight: fainter into much-cited laws and over long distances
attribute vec2 aStrip;       // 0 → 1 along, -1 / +1 across
attribute float aLit;
varying vec4 vT;             // px from the centre line, 0 → 1 along, half width in px, share of blur
varying vec4 vU;             // opacity, 1 = lit, haze, light from the side
varying vec3 vPulse;         // pulses per length, phase, sharpness
varying vec3 vHazeCol;
varying float vShade;

void main() {
  // from stipe base to stipe base
  vec3 A = place();
  vec3 B = placeAt(aOtherStart, aOther, aOtherHome, aOtherFlat, aOtherSeed);
  A -= axisOf(A, aSeed) * radiusOf(aEnds.x) * stipeOf(aSeed) * .8;
  B -= axisOf(B, aOtherSeed) * radiusOf(aEnds.y) * stipeOf(aOtherSeed) * .8;
  float se = fract(aSeed * 17.31 + aOtherSeed * 71.73);
  vec3 D = B - A;
  float L = max(length(D), 1e-3);
  vec3 dir = D / L;
  vec3 U = normalize(cross(dir, abs(dir.y) < .9 ? vec3(0., 1., 0.) : vec3(1., 0., 0.)));
  vec3 W = cross(dir, U);
  // a cubic curve whose two handles lean out sideways, swaying a little
  float sway = .22 * sin(uTime * .13 + se * 31.);
  float p1 = se * 6.2832 + sway, p2 = p1 + (hash11(se * 71.) - .5) * 3.2 - sway * .7;
  vec3 o1 = (U * cos(p1) + W * sin(p1)) * L * (.1 + .22 * hash11(se * 13.));
  vec3 o2 = (U * cos(p2) + W * sin(p2)) * L * (.09 + .22 * hash11(se * 29.));
  o1.z *= uDepth;  // on the flat map the threads stay in its plane
  o2.z *= uDepth;
  vec3 C1 = A + D * .33 + o1, C2 = A + D * .67 + o2;
  float t = aStrip.x, r = 1. - t;
  vec3 P = r * r * r * A + 3. * r * r * t * C1 + 3. * r * t * t * C2 + t * t * t * B;
  vec3 T = r * r * (C1 - A) + 2. * r * t * (C2 - C1) + t * t * (B - C2);
  vec4 mv = modelViewMatrix * vec4(P, 1.);
  vec3 Tv = mat3(modelViewMatrix) * T;
  float z = -mv.z;
  // the curve's direction on screen: the derivative of the perspective divide
  vec2 sd = (Tv.xy * mv.z - mv.xy * Tv.z) * vec2(projectionMatrix[0][0], projectionMatrix[1][1]) * uViewport;
  float sl = length(sd);
  vec2 perp = sl > 1e-6 ? vec2(-sd.y, sd.x) / sl : vec2(0., 1.);

  // nutrient: at rest a pulse now and then, in a lit thread a steady train of them
  float period = 4. + 5. * hash11(se * 3.7);
  float beads = max(1., floor(L / 32. + .5));
  vec3 pulse = aLit > .5
    ? vec3(beads, fract(uTime * 8. * beads / L + se), L / (beads * 1.5))
    : vec3(1. / period, fract(uTime * 5.5 / (L * period) + hash11(se * 5.3)), period * L / 3.2);
  float pd = (fract(t * pulse.x - pulse.y) - .5) * pulse.z;
  float swell = exp(-pd * pd);

  // a hypha is thick where it leaves and fine where it arrives
  float world = .15 * (.7 + .6 * hash11(se * 47.)) * mix(1.25, .45, t) * uThread * (1. + .6 * aLit) * (1. + .6 * swell);
  float ppu = projectionMatrix[1][1] * uViewport.y * .5 / max(z, .1);
  float wPx = min(world * ppu, (aLit > .5 ? 1.6 : 4.5) * uRatio * (1. + mix(.5, 1.1, aLit) * swell));  // threads, not ropes
  float least = (.75 * uRatio + .25) * (1. + .25 * aLit);
  float blur = coc(z) * .85 * (1. - aLit);
  float h = (max(wPx, least) + blur) * .5;
  float haze = hazeAt(z);
  // finer than a pixel: fainter instead; out of focus: spread thin, soon gone
  // only around the focus a thread is a thread; elsewhere the felt stands in for it
  float slab = (z - uFocus) / (.5 * uFocus);
  slab = mix(mix(.2, 1., exp(-slab * slab)), 1., uFlat);
  float rest = aEnds.z * .5 * pow(min(wPx / least, 1.), mix(1., .68, uFlat)) * pow(max(wPx, least) / (2. * h), 1.7)
    * slab * nearFade(z) * (1. - .9 * haze) * min(uLine, 4.) * mix(1., .1, uSelected);
  float lit = min(uLit / .6, 2.2) * (.07 + .5 * aEnds.z) * smoothstep(.08, .4, z / uFocus);
  float grow = grown();
  float opacity = mix(rest, lit, aLit) * uIntro * uIntro * uIntro
    * (1. - smoothstep(grow * 1.15 - .15, grow * 1.15, t));  // it grows towards the law it cites

  vec4 clip = projectionMatrix * mv;
  clip.xy += perp * aStrip.y * (h + .75) / uViewport * 2. * clip.w;
  gl_Position = opacity > .002 ? clip : vec4(2., 2., 2., 1.);

  vT = vec4(aStrip.y * (h + .75), t, h, blur / (2. * h));
  // the colony shades itself: threads on its underside lie in its shadow
  float lightAt = mix(.5 + .5 * dot(normalize(P + vec3(0., 1e-3, 0.)), LIGHT), .7, max(uFlat, aLit));
  vU = vec4(opacity, aLit, haze * (1. - aLit), dot(perp, uLightV.xy));
  vShade = mix(.5, 1.04, lightAt);
  vPulse = pulse;
  vHazeCol = air(normalize(P - cameraPosition));
}
`

const HYPHA_FRAGMENT = /* glsl */ `
precision highp float;
${SHARED}
${FINISH}
varying vec4 vT;
varying vec4 vU;
varying vec3 vPulse;
varying vec3 vHazeCol;
varying float vShade;

void main() {
  float d = abs(vT.x), h = vT.z;
  float cov = mix(clamp(h + .5 - d, 0., 1.), 1. - smoothstep(0., h + .5, d), vT.w);
  // a round thread: a lit side, a shaded side
  float n = clamp(vT.x / h, -1., 1.);
  float shade = clamp(.42 + .42 * sqrt(1. - n * n) + .38 * n * vU.w, 0., 1.);
  vec3 col = mix(CREAM_SHADE, CREAM, shade) * vShade;
  float pd = (fract(vT.y * vPulse.x - vPulse.y) - .5) * vPulse.z;
  float pulse = exp(-pd * pd);
  col = mix(col, vec3(.80, .51, .21) * (.8 + .2 * shade), vU.y * .9);  // fed: amber
  col = mix(col, mix(NUTRIENT, vec3(1., .92, .70), vU.y * .7), pulse * .92);
  col = mix(col, vHazeCol, vU.z);
  float alpha = min(vU.x * cov * (1. + mix(1.4, 4.5, vU.y) * pulse), 1.);
  if (alpha < .003) discard;
  gl_FragColor = vec4(finish(col), alpha);
}
`

// ── felt ─────────────────────────────────────────────────────────────────────
// One soft puff per connected law, laid over each other in a small buffer:
// alpha = how much felt, red = how much light that felt gets, green = its haze.
const FELT_VERTEX = /* glsl */ `
${COMMON}
${SHARED}
${OPTICS}
uniform float uLine;
attribute vec2 aCorner;
attribute float aSize;
attribute float aDim;
attribute vec2 aFelt;      // radius, weight
varying vec2 vCorner;
varying vec3 vFelt;

void main() {
  vec3 p = place();
  p -= axisOf(p, aSeed) * radiusOf(aSize) * stipeOf(aSeed) * .8;  // the mycelium is at the foot
  vec4 mv = modelViewMatrix * vec4(p, 1.);
  float z = -mv.z;
  mv.xy += aCorner * aFelt.x * mix(1., uSpread, .7) * mix(1., 2.6, uFlat);
  float ghost = 1. - step(1., aDim);
  float amount = aFelt.y * grown() * uIntro * uIntro * smoothstep(.12, .6, z / uFocus)
    * (1. - .7 * ghost) * sqrt(min(uLine, 2.)) * mix(1., 1.1, uFlat);
  gl_Position = amount > 0. && z > 2. ? projectionMatrix * mv : vec4(2., 2., 2., 1.);
  vCorner = aCorner;
  // the colony shades itself: felt on its upper side lies in the light
  float light = mix(.5 + .5 * dot(normalize(p + vec3(0., 1e-3, 0.)), LIGHT), .5, uFlat);
  vFelt = vec3(amount, light, hazeAt(z));
}
`

const FELT_FRAGMENT = /* glsl */ `
varying vec2 vCorner;
varying vec3 vFelt;
void main() {
  float d2 = dot(vCorner, vCorner);
  if (d2 > 1.) discard;
  gl_FragColor = vec4(vFelt.y, vFelt.z, 0., vFelt.x * exp(-d2 * 3.2) * (1. - d2));
}
`

// ── ground ───────────────────────────────────────────────────────────────────
const SCREEN_VERTEX = /* glsl */ `
uniform mat4 uInvProj;
attribute vec2 aCorner;
varying vec3 vDir;
varying vec2 vUv;
void main() {
  vec4 view = uInvProj * vec4(aCorner, 1., 1.);
  vDir = transpose(mat3(viewMatrix)) * (view.xyz / view.w);
  vUv = aCorner * .5 + .5;
  gl_Position = vec4(aCorner, 0., 1.);
}
`

// Baked once: the ground in every direction, as a panorama.
const BAKE_FRAGMENT = /* glsl */ `
${SHARED}
varying vec2 vUv;
float hash13(vec3 p3) { p3 = fract(p3 * .1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
float noise3(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
  return mix(mix(mix(hash13(i), hash13(i + vec3(1., 0., 0.)), f.x), mix(hash13(i + vec3(0., 1., 0.)), hash13(i + vec3(1., 1., 0.)), f.x), f.y),
             mix(mix(hash13(i + vec3(0., 0., 1.)), hash13(i + vec3(1., 0., 1.)), f.x), mix(hash13(i + vec3(0., 1., 1.)), hash13(i + vec3(1., 1., 1.)), f.x), f.y), f.z);
}
float fbm(vec3 p) {
  return .5 * noise3(p) + .25 * noise3(p * 2.03 + 7.1) + .125 * noise3(p * 4.1 - 3.3) + .0625 * noise3(p * 8.3 + 1.9) + .0625 * noise3(p * 16.7 - 5.);
}
void main() {
  float lon = (vUv.x - .5) * 6.28319, lat = (vUv.y - .5) * 3.14159;
  vec3 d = vec3(cos(lat) * cos(lon), sin(lat), cos(lat) * sin(lon));
  // warped, so the clods and hollows have organic outlines
  vec3 w = d + .35 * vec3(fbm(d * 1.7 + 11.), fbm(d * 1.7 + 23.), fbm(d * 1.7 + 37.));
  float clods = fbm(w * 1.5 + 3.1);
  float mottle = fbm(w * 4.6 - 1.7);
  float crumbs = fbm(d * 13. + 9.2);
  vec3 c = air(d) * (.5 + 1.2 * smoothstep(.1, .9, clods));
  c = mix(c, MOSS * (.55 + 1.1 * mottle), smoothstep(.46, .72, mottle) * smoothstep(.35, .6, clods) * .6);
  c *= .84 + .34 * crumbs;
  // old roots and dead threads, far out of focus
  float roots = pow(1. - abs(2. * fbm(w * 2.9 + 5.) - 1.), 7.);
  c += MIST * roots * .07;
  gl_FragColor = vec4(c, 1.);
}
`

const GROUND_FRAGMENT = /* glsl */ `
${SHARED}
${FINISH}
uniform sampler2D uGround;
uniform sampler2D uFelt;
uniform vec2 uFeltTexel;
uniform vec3 uLightV;
uniform float uTime;
uniform float uHalo;
uniform float uFlat;
varying vec3 vDir;
varying vec2 vUv;

void main() {
  vec3 d = normalize(vDir);
  vec3 c = texture2D(uGround, vec2(atan(d.z, d.x) * .159155 + .5, asin(clamp(d.y, -1., 1.)) * .318310 + .5)).rgb;

  vec4 felt = texture2D(uFelt, vUv);
  float amount = felt.a;
  if (amount > .003) {
    float light = felt.r / amount, haze = felt.g / amount;
    // the felt as a cushion: where it thickens towards the light it is shaded, where it falls away it is lit
    vec2 slope = vec2(
      texture2D(uFelt, vUv + vec2(uFeltTexel.x * 2., 0.)).a - texture2D(uFelt, vUv - vec2(uFeltTexel.x * 2., 0.)).a,
      texture2D(uFelt, vUv + vec2(0., uFeltTexel.y * 2.)).a - texture2D(uFelt, vUv - vec2(0., uFeltTexel.y * 2.)).a);
    float relief = -dot(slope, uLightV.xy) * .02 / uFeltTexel.y;
    float tone = clamp(-.12 + 1.05 * light + relief + .1 * amount, 0., 1.);
    vec3 feltCol = mix(vec3(.165, .15, .11), vec3(.62, .575, .47), tone);
    feltCol = mix(feltCol, c * 1.5 + MIST * .12, haze * .7);
    c = mix(c, feltCol, smoothstep(0., .8, amount) * mix(.8, .55, uFlat) * min(uHalo, 1.25));
  }

  float grain = hash12(gl_FragCoord.xy + fract(uTime * 7.13) * 371.) + hash12(gl_FragCoord.xy * 1.7 - fract(uTime * 3.7) * 113.) - 1.;
  c += grain * .022 * (1. - .5 * c);
  gl_FragColor = vec4(finish(c), 1.);
}
`

/** A field's signal colour as a natural pigment: verdigris, lichen, madder, slate … (r, g, b in 0 – 1). */
function pigment(r: number, g: number, b: number, seed: number): [number, number, number] {
  const max = Math.max(r, g, b), min = Math.min(r, g, b)
  const l = (max + min) / 2, spread = max - min
  const s = spread === 0 ? 0 : spread / (1 - Math.abs(2 * l - 1) || 1)
  let hue = 0
  if (spread !== 0) {
    if (max === r) hue = ((g - b) / spread + 6) % 6
    else if (max === g) hue = (b - r) / spread + 2
    else hue = (r - g) / spread + 4
    hue *= 60
  }
  // pure blue and violet do not grow anywhere: nudge them towards slate and madder
  if (hue > 200 && hue < 250) hue -= 12
  if (hue > 260 && hue < 320) hue += 8
  hue = (((hue + (seed - 0.5) * 12) % 360) + 360) % 360
  const ns = Math.min(0.44, s * 0.36 + 0.03) * (0.85 + 0.3 * seed)
  const nl = 0.4 + (l - 0.5) * 0.2 + (seed - 0.5) * 0.09
  const c = (1 - Math.abs(2 * nl - 1)) * ns
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1))
  const m = nl - c / 2
  const [pr, pg, pb] = hue < 60 ? [c, x, 0] : hue < 120 ? [x, c, 0] : hue < 180 ? [0, c, x]
    : hue < 240 ? [0, x, c] : hue < 300 ? [x, 0, c] : [c, 0, x]
  // a little of the same ochre in everything, so the colours belong to one place
  return [(pr + m) * 0.9 + 0.058, (pg + m) * 0.9 + 0.046, (pb + m) * 0.9 + 0.032]
}

export const create: LookFactory = (host) => {
  const { renderer, camera, data } = host
  const n = data.seed.length
  const pairs = data.edgePairs
  let ratio = 1

  const uniforms = {
    ...host.uniforms,
    uRatio: { value: 1 },
    uExposure: { value: 1 },
    uThread: { value: 1 },
    uLightV: { value: new THREE.Vector3() },
    uInvProj: { value: camera.projectionMatrixInverse },
    uGround: { value: null as THREE.Texture | null },
    uFelt: { value: null as THREE.Texture | null },
    uFeltTexel: { value: new THREE.Vector2(1, 1) },
  }
  const light = new THREE.Vector3(-0.3041, 0.8687, 0.3909) // LIGHT in the shaders

  // The felt adds up many faint puffs: half floats where the device can render
  // to them, else eight bits (coarser, still a cushion).
  const floats = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float')
  const feltTarget = new THREE.WebGLRenderTarget(4, 4, {
    type: floats ? THREE.HalfFloatType : THREE.UnsignedByteType,
    depthBuffer: false,
  })
  const groundTarget = new THREE.WebGLRenderTarget(GROUND_SIZE[0], GROUND_SIZE[1], { depthBuffer: false })
  groundTarget.texture.wrapS = THREE.RepeatWrapping
  uniforms.uFelt.value = feltTarget.texture
  uniforms.uGround.value = groundTarget.texture

  const materials: THREE.ShaderMaterial[] = []
  const material = (
    vertexShader: string,
    fragmentShader: string,
    options: THREE.ShaderMaterialParameters = {},
    extra: Record<string, THREE.IUniform> = {},
    raw = false,
  ) => {
    const made = new (raw ? THREE.RawShaderMaterial : THREE.ShaderMaterial)({
      uniforms: { ...uniforms, ...extra },
      vertexShader,
      fragmentShader,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide, // quads are turned in the vertex shader
      ...options,
    })
    materials.push(made)
    return made
  }
  const scene = new THREE.Scene()
  const add = (to: THREE.Scene, geometry: THREE.BufferGeometry, made: THREE.Material, order: number) => {
    const mesh = new THREE.Mesh(geometry, made)
    mesh.frustumCulled = false // everything moves in the shaders
    mesh.renderOrder = order
    to.add(mesh)
  }

  // ── ground: baked now, looked up every frame ───────────────────────────────
  const screen = quadShape()
  const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  {
    const bake = new THREE.ShaderMaterial({
      uniforms: { uInvProj: { value: new THREE.Matrix4() } },
      vertexShader: SCREEN_VERTEX,
      fragmentShader: BAKE_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    })
    const bakeScene = new THREE.Scene()
    add(bakeScene, screen, bake, 0)
    renderer.setRenderTarget(groundTarget)
    renderer.render(bakeScene, ortho)
    renderer.setRenderTarget(null)
    bake.dispose()
  }
  add(scene, screen, material(SCREEN_VERTEX, GROUND_FRAGMENT, { transparent: false }), 0)

  // ── laws ───────────────────────────────────────────────────────────────────
  const laws = lawInstances(quadShape(), host)
  const pigments = new Float32Array(n * 3)
  const felt = new Float32Array(n * 2)
  for (let i = 0; i < n; i++) {
    pigments.set(pigment(data.color[i * 3], data.color[i * 3 + 1], data.color[i * 3 + 2], data.seed[i]), i * 3)
    const links = data.spores[i].cites.length + data.spores[i].citedBy.length
    felt[i * 2] = Math.min(30, 7 + 1.7 * Math.sqrt(links))
    felt[i * 2 + 1] = 0.05 * (1 - Math.exp(-links / 4))
  }
  laws.geometry.setAttribute('aColor', new THREE.InstancedBufferAttribute(pigments, 3))
  laws.geometry.setAttribute('aFelt', new THREE.InstancedBufferAttribute(felt, 2))
  const bodies = (pass: number, order: number, options: THREE.ShaderMaterialParameters) =>
    add(scene, laws.geometry, material(BODY_VERTEX, BODY_FRAGMENT, options, { uPass: { value: pass } }), order)
  bodies(0, 1, {})
  bodies(1, 2, { depthTest: true, depthWrite: true })
  bodies(2, 3, { depthTest: true })
  bodies(3, 5, { depthTest: true })
  bodies(4, 6, {})

  const feltScene = new THREE.Scene()
  add(feltScene, laws.geometry, material(FELT_VERTEX, FELT_FRAGMENT), 0)

  // ── references ─────────────────────────────────────────────────────────────
  // A vertex shader has 16 attributes at most and the two ends of a reference
  // take 11 of them: the strip's two coordinates share one, sizes and weight another.
  const strip = new THREE.BufferGeometry()
  const stripAt = new Float32Array((SEGMENTS + 1) * 4)
  const stripIndex: number[] = []
  for (let k = 0; k <= SEGMENTS; k++) {
    stripAt.set([k / SEGMENTS, -1, k / SEGMENTS, 1], k * 4)
    if (k < SEGMENTS) stripIndex.push(k * 2, k * 2 + 1, k * 2 + 2, k * 2 + 2, k * 2 + 1, k * 2 + 3)
  }
  strip.setAttribute('aStrip', new THREE.BufferAttribute(stripAt, 2))
  strip.setIndex(stripIndex)
  const references = referenceInstances(strip, host)
  const m = pairs.length / 2
  const ends = new Float32Array(m * 3)
  for (let k = 0; k < m; k++) {
    const s = pairs[k * 2] * 3, t = pairs[k * 2 + 1] * 3
    const length = Math.hypot(data.pos[s] - data.pos[t], data.pos[s + 1] - data.pos[t + 1], data.pos[s + 2] - data.pos[t + 2])
    // a law cited a thousand times would drown in its own threads
    const crowd = Math.min(1, 3.2 / Math.sqrt(data.spores[pairs[k * 2 + 1]].citedBy.length + 1))
    ends.set([data.size[pairs[k * 2]], data.size[pairs[k * 2 + 1]], crowd * (0.25 + 0.75 * Math.exp(-length / 55))], k * 3)
  }
  references.geometry.deleteAttribute('aSizes')
  references.geometry.setAttribute('aEnds', new THREE.InstancedBufferAttribute(ends, 3))
  add(scene, references.geometry, material(HYPHA_VERTEX, HYPHA_FRAGMENT, { depthTest: true }, {}, true), 4)

  return {
    theme: 'dark',
    render() {
      camera.updateMatrixWorld()
      uniforms.uLightV.value.copy(light).transformDirection(camera.matrixWorldInverse)
      uniforms.uThread.value = host.uniforms.uLineWidth.value / (ratio * host.defaults.lineWidth)
      uniforms.uExposure.value = (host.uniforms.uGlow.value / host.defaults.glow) ** 0.6

      renderer.autoClear = true
      renderer.setRenderTarget(feltTarget)
      renderer.setClearColor(0x000000, 0)
      renderer.render(feltScene, camera)
      renderer.setRenderTarget(null)
      renderer.setClearColor(0x1a130d, 1)
      renderer.render(scene, camera)
    },
    resize(width, height, pixelRatio) {
      ratio = pixelRatio
      uniforms.uRatio.value = pixelRatio
      const w = Math.max(2, Math.round(width * pixelRatio * FELT_SCALE))
      const h = Math.max(2, Math.round(height * pixelRatio * FELT_SCALE))
      feltTarget.setSize(w, h)
      uniforms.uFeltTexel.value.set(1 / w, 1 / h)
    },
    selectionChanged() {
      laws.dim.needsUpdate = true
      references.lit.needsUpdate = true
    },
    dispose() {
      laws.geometry.dispose()
      references.geometry.dispose()
      screen.dispose()
      for (const made of materials) made.dispose()
      feltTarget.dispose()
      groundTarget.dispose()
    },
  }
}
