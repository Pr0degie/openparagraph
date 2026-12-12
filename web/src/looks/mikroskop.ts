// "Mikroskop": the cloud as a drop of pond water in bright-field transmitted
// light. Every law is a stained single-celled organism, every reference a fine
// strand between two of them. Nothing here emits light — bodies absorb it:
//
//   pass 1  cells and strands add their absorbance (optical density per
//           colour channel) into a half-float target. Adding is
//           order-independent, so nothing has to be sorted.
//   pass 2  the illuminator shines through: ground × exp(-absorbance).
//
// The depth of field is faked per body from its view depth and `uFocus`: away
// from the focal slab a cell grows by its circle of confusion and its stain
// is spread over the larger disc (and bleaches further out). A law's field
// (FNA main group) decides what kind of organism it is.

import * as THREE from 'three'
import { COMMON } from '../shaders'
import { lawInstances, quadShape, referenceInstances } from './instances'
import type { LookFactory } from './look'

/** Segments per strand. The curve is gentle; more would only cost vertices. */
const SEGMENTS = 7
/** Absorbance target: at most this many pixels per CSS pixel (phones have 2–3). */
const MAX_DENSITY = 1.5
/** Without float render targets the absorbance is squeezed into 8 bits by this factor. */
const PACK_8BIT = 0.22

// ── stain ────────────────────────────────────────────────────────────────────

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)

/**
 * The pipeline's colour → what a stain of that hue absorbs at full strength
 * (optical density per channel). A little of every channel is absorbed, which
 * deepens the hue the way real dyes do; then pale hues (yellow-green, cyan)
 * are laid on thicker and dark ones (blue, violet) thinner, so that all nine
 * fields carry about the same weight on the bright ground.
 */
function stainOf(r: number, g: number, b: number): [number, number, number] {
  const od = [r, g, b].map((c) => -Math.log(Math.min(1, Math.max(0.02, toLinear(c)))))
  const peak = Math.max(od[0], od[1], od[2], 0.3)
  for (let c = 0; c < 3; c++) od[c] += 0.13 * peak
  const light = (k: number) =>
    0.2126 * Math.exp(-k * od[0]) + 0.7152 * Math.exp(-k * od[1]) + 0.0722 * Math.exp(-k * od[2])
  let lo = 0.05
  let hi = 8
  for (let step = 0; step < 22; step++) {
    const mid = (lo + hi) / 2
    if (light(mid) > 0.27) lo = mid
    else hi = mid
  }
  const k = lo < 1 ? lo ** 0.45 : lo ** 0.8
  return [Math.min(od[0] * k, 3.2), Math.min(od[1] * k, 3.2), Math.min(od[2] * k, 3.2)]
}

// ── shaders ──────────────────────────────────────────────────────────────────

// Shared by both vertex shaders. Pixel sizes are in pixels of the absorbance
// target; `uUnit` is how many of those make one CSS pixel.
const OPTICS = /* glsl */ `
uniform float uPxR;     // world size → target pixels at distance 1
uniform float uUnit;    // target pixels per CSS pixel
uniform vec2 uRes;      // target size in pixels
uniform float uFocus;
uniform float uSelected;
uniform float uSize;
uniform float uSizeContrast;

const float BODY = .31;        // a cell's radius as a share of the law's size
const float APERTURE = 3.6;    // circle of confusion (CSS px) for |z - focus| = z, focused on the whole cloud
const float REF = 340.;        // … which is this far away
const float APEX = 1.1;        // the closer the focus, the shallower the depth of field
const float FADE_FAR = .95;    // bleaching behind the focal slab, per focus distance
const float FADE_NEAR = 1.3;   // … and in front of it

float h1(float n) { return fract(sin(n * 127.1 + .31) * 43758.5453); }

float confusion(float z) {
  return APERTURE * uUnit * pow(REF / max(uFocus, 8.), APEX) * abs(z - uFocus) / z;
}

float slab(float z) {
  float away = (z - uFocus) / uFocus;
  return exp(-FADE_FAR * max(away, 0.) - FADE_NEAR * max(-away, 0.)) * fog(z);
}

vec3 saturated(vec3 od) {
  return max(mix(vec3(dot(od, vec3(.3, .5, .2))), od, uSaturation), 0.);
}
`

const CELL_VERTEX = /* glsl */ `
${COMMON}
${OPTICS}
uniform float uPulse;
uniform float uHalo;
attribute vec2 aCorner;
attribute float aSize;
attribute float aDim;     // 1 = normal, <1 = dimmed, >1 = selected
attribute vec3 aStain;    // absorbance of this law's stain
attribute vec3 aCell;     // x: family (0 = none, 1…9 = FNA main group), y: how full the cytoplasm is, z: 1 = alone … 0 = in a crowd
varying vec2 vUV;         // in body radii
varying vec4 vOD;         // the stain; a: 1 on the selected law
varying vec4 vA;          // radius in px, blur in radii, ink, detail
varying vec4 vB;          // seed, family, haze, fill
varying vec4 vC;          // quad reach in radii, haze falloff, elongation, liveliness of the outline

const float MIN_R = .95;       // CSS px: smaller cells are drawn this big, a little paler
const float COC_MAX = 42.;     // CSS px: beyond this blur a cell is gone
const float SMALL = 1.35;      // tiny cells are stained this much deeper (they have no area to show it)
const float HAZE = .034;       // stain that has seeped into the water around a cell
const float CLEAR_OUT = 2.3;   // the clearing round the selected law ends this many radii out

void main() {
  vUV = vec2(0.); vOD = vec4(0.); vA = vec4(1., 0., 0., 0.); vB = vec4(0.); vC = vec4(1.);
  gl_Position = vec4(0., 0., 2., 1.);
  vec4 mv = modelViewMatrix * vec4(place(), 1.);
  float z = -mv.z;
  float grown = clamp(uYear - aYear + 1., 0., 1.);
  if (z < 1. || grown <= 0.) return;

  float chosen = uSelected * step(1., aDim);   // the selected law and its neighbours
  float ghost = uSelected - chosen;
  float pulse = 1. + uPulse * sin(uTime * 1.3 + aSeed * 40.) * step(.01, uDrift);
  float world = pow(aSize, uSizeContrast) * uSize * BODY * pulse
    * (.5 + .5 * grown) * (1. - .1 * ghost) * (1. + .08 * step(1.01, aDim));
  float rpx = world * uPxR / z;
  float rEff = max(rpx, MIN_R * uUnit);
  float css = rEff / uUnit;

  // the chosen stay in focus however deep they sit
  float coc = confusion(z) * (1. - chosen);
  float ink = grown * sqrt(rpx / rEff);
  ink *= mix(slab(z), 1., chosen);
  ink *= 1. - smoothstep(.45 * COC_MAX, COC_MAX, coc / uUnit);
  coc = min(coc, COC_MAX * uUnit);
  float blur = coc / rEff;
  // far out of focus a small cell is a breath of colour: not worth its pixels
  ink *= smoothstep(.012, .04, 1. / (1. + blur * blur));
  // … and what is merely soft gives way to what is sharp
  ink *= mix(1., .24, smoothstep(.15, 1.3, blur));
  ink *= mix(1., aDim * .8, ghost);
  ink *= mix(SMALL, 1., smoothstep(1.5, 8., css));
  // in the thick of the cloud every cell gives a little, or the core turns to mud
  // (the big ones stay: they are the landmarks)
  ink *= mix(.5 + .5 * aCell.z, 1., max(max(uFlat, chosen), smoothstep(3., 8., css)));
  float selected = uSelected * step(1.01, aDim);

  float k = aCell.x;
  float h = fract(aSeed * 7.31);
  float e = 1. + .1 * h, amp = .05, reach = 1.2;
  if (k > .5) {
    if (k < 1.5) { e = 1.; amp = .012; reach = 1.68; }            // radiolarian
    else if (k < 2.5) { e = 1.; amp = 0.; reach = 1.12; }         // centric diatom
    else if (k < 3.5) { e = 1.4; amp = 0.; reach = 1.5; }         // pennate diatom
    else if (k < 4.5) { e = 1. + .15 * h; amp = .1; reach = 1.42; } // amoeba
    else if (k < 5.5) { e = 1.; amp = 0.; reach = 1.14; }         // armoured flagellate
    else if (k < 6.5) { e = 1.; amp = .008; reach = 1.1; }        // volvox
    else if (k < 7.5) { e = 1.28; amp = .03; reach = 1.58; }      // ciliate
    else if (k < 8.5) { e = 1.; amp = .012; reach = 1.12; }       // rosette
    else { e = 1.; amp = 0.; reach = 1.1; }                       // spiral shell
  }

  float haze = HAZE * uHalo * (1. - ghost) * smoothstep(36., 9., css) * aCell.y
    * (1. - smoothstep(.4, 2., blur)) * max(uFlat, smoothstep(80., 300., uFocus));
  float sigma = (4.5 * uUnit + 1.5 * rEff) / rEff;
  float R = rEff * reach + coc * 1.2 + 1.5;
  if (haze > .0005) R = max(R, rEff * sigma * 2.4);
  R = max(R, selected * rEff * CLEAR_OUT);
  // a cell the camera is about to dive into dissolves instead of filling the screen
  ink *= 1. - smoothstep(.55 * uRes.y, 1.3 * uRes.y, rEff * reach + coc);
  if (ink < .004) return;

  vUV = aCorner * R / rEff;
  // ghosts lose most of their hue as well
  vec3 od = saturated(aStain);
  vOD = vec4(mix(od, vec3(dot(od, vec3(.3, .5, .2))) * vec3(.85, .95, 1.1), .55 * ghost), selected);
  vA = vec4(rEff, blur, ink, smoothstep(9., 26., css) * exp(-blur * 5.));
  // seen from afar the crowd thins every cell's cytoplasm; up close there is room for it
  float roomy = max(max(uFlat, .6 * chosen), smoothstep(4., 14., css));
  vB = vec4(aSeed, k, haze / max(ink, .004), aCell.y / max(aCell.z, .01) * mix(aCell.z, 1., roomy));
  vC = vec4(R / rEff, .5 / (sigma * sigma), e, amp);
  gl_Position = projectionMatrix * mv;
  gl_Position.xy += aCorner * R * 2. / uRes * gl_Position.w;
}
`

const CELL_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uUnit;
uniform float uPack;
varying vec2 vUV;
varying vec4 vOD;
varying vec4 vA;
varying vec4 vB;
varying vec4 vC;

const float CLEARING = .82;  // share of everything else's stain that is washed out where the selected law lies
const float CYTO = .5;       // cytoplasm
const float MEM = 1.1;       // membrane, stained
const float MEM_N = .14;     // membrane, neutral: keeps pale stains readable
const float NUC = .6;        // nucleus
const float PHASE = .045;    // bright fringe just outside a sharp membrane
const vec3 NEUTRAL = vec3(.8, .9, 1.05);
const vec3 HEMA = vec3(.17, .27, .07);   // nuclear counter-stain: absorbs green, reads violet

float h1(float n) { return fract(sin(n * 127.1 + .31) * 43758.5453); }
vec2 h2(vec2 p) { return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
float disc(float d, float r, float b) { return smoothstep(r + b, r - b, d) * r * r / (r * r + b * b); }
float ring(float d, float r, float w, float b) {
  float we = sqrt(w * w + b * b), x = (d - r) / we;
  return exp(-x * x) * w / we;
}
// distance to the nearest and second nearest of a field of slowly moving points: foam, plates, granules
vec2 foam(vec2 x, float t) {
  vec2 n = floor(x), f = fract(x);
  float d1 = 8., d2 = 8.;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 g = vec2(float(i), float(j));
    vec2 o = .5 + .38 * sin(t * .25 + 6.2832 * h2(n + g));
    vec2 r = g + o - f;
    float dd = dot(r, r);
    if (dd < d1) { d2 = d1; d1 = dd; } else if (dd < d2) d2 = dd;
  }
  return vec2(sqrt(d1), sqrt(d2));
}

void main() {
  float px = vA.x, blur = vA.y, ink = vA.z, detail = vA.w;
  float seed = vB.x, kind = vB.y, fill = vB.w;
  vec3 stain = vOD.rgb;
  float d0 = length(vUV);
  if (d0 > vC.x) discard;
  float aa = 1. / px;
  float b = sqrt(blur * blur + aa * aa);
  vec3 od = stain * vB.z * exp(-d0 * d0 * vC.y);
  // The selected law lies in a clearing. The target's alpha collects how much
  // of the stain there is to be washed out (the light pass does it); the law
  // itself is laid on that much thicker, so it alone comes through whole.
  float clearing = CLEARING * vOD.a * smoothstep(vC.x, 1.25, d0);
  ink /= 1. - clearing;

  // small or far out of focus: a soft disc of stain is all there is to see
  if (px < 3.2 * uUnit || blur > 1.6) {
    // (half the pixel's softness only: a dot of two pixels must not be thinned out like a blurred one)
    od += stain * 1.15 * disc(d0, 1., sqrt(blur * blur + .2 * aa * aa));
    gl_FragColor = vec4(od * ink * uPack, clearing);
    return;
  }

  float t = uTime;
  float sharp = exp(-blur * 3.);
  float rot = seed * 6.2832 + t * (h1(seed + 1.) - .5) * .16;
  float cs = cos(rot), sn = sin(rot);
  vec2 p = mat2(cs, sn, -sn, cs) * vUV;
  vec2 q = vec2(p.x / vC.z, p.y * vC.z);
  float d = length(q), th = atan(q.y, q.x);

  // the family's silhouette
  float rr = 1. + vC.w * (sin(2. * th + t * .43 + seed * 21.) + .7 * sin(3. * th - t * .57 + seed * 43.) + .45 * sin(5. * th + t * .81 + seed * 67.));
  if (kind > 2.5 && kind < 3.5) rr *= .9 + .12 * cos(2. * th);
  else if (kind > 4.5 && kind < 5.5) rr *= 1.05 * mix(1., .866 / cos(mod(th + seed * 3., 1.0472) - .5236), .8);
  else if (kind > 7.5 && kind < 8.5) rr *= .9 + .12 * cos(6. * th);
  else if (kind > 8.5) { float a = th / 6.2832 + .5; rr *= .86 + .18 * a * smoothstep(1., .93, a); }
  vec3 rrc = rr * (1. + vec3(-.045, 0., .045) * min(blur, 2.));   // colour fringe when out of focus

  float inside = smoothstep(rr + b, rr - b, d);
  vec3 body = smoothstep(rrc + b, rrc - b, vec3(d)) * rr * rr / (rr * rr + b * b);
  float mottle = 1. + .25 * sin(q.x * 7. + t * .5 + seed * 10.) * sin(q.y * 6.3 - t * .4 + seed * 20.);
  float lens = .7 + .4 * min(d * d, 1.);
  od += stain * CYTO * fill * body * mix(1., mottle * lens, sharp);

  float wm = max(.045, aa * .9);
  vec3 mem = vec3(ring(d, rrc.r, wm, blur), ring(d, rrc.g, wm, blur), ring(d, rrc.b, wm, blur));
  od += (stain * MEM + MEM_N * NEUTRAL) * mem * (.55 + .45 * sqrt(fill));
  od -= PHASE * NEUTRAL * ring(d, rr + .09 + 1.5 * aa, .05, blur) * sharp * smoothstep(4., 12., px / uUnit);

  // soft-bodied families carry the nucleus off-centre, shells in the middle
  float soft = step(kind, .5) + step(3.5, kind) * step(kind, 4.5) + step(6.5, kind) * step(kind, 7.5);
  if (kind > 5.5 && kind < 6.5) {
    // volvox: daughter colonies instead of a nucleus
    for (int i = 0; i < 4; i++) {
      float fi = float(i);
      float ang = seed * 20. + fi * 1.75 + t * .05;
      vec2 c = (.3 + .22 * h1(seed + fi * 3.)) * vec2(cos(ang), sin(ang));
      float rd = .15 + .09 * h1(seed * 2. + fi);
      float dd = length(q - c);
      od += (stain * .45 + HEMA * .5) * disc(dd, rd, b) + (stain * .5 + HEMA) * ring(dd, rd, .03, blur) * sharp;
    }
  } else {
    vec2 nc = soft * ((.16 + .12 * h1(seed + 3.)) * vec2(cos(seed * 40.), sin(seed * 40.)) + .05 * vec2(sin(t * .31 + seed * 7.), cos(t * .27 + seed * 9.)));
    float rn = mix(.22, .3, soft) + .06 * h1(seed + 4.);
    vec2 qn = q - nc;
    float dn = length(qn);
    float rnw = rn * (1. + .05 * sin(atan(qn.y, qn.x) * 3. + t * .6 + seed));
    od += (stain * NUC + HEMA) * disc(dn, rnw, b) * mix(fill, 1., .3);
    od += (stain * .3 + HEMA) * ring(dn, rnw, .025, blur) * sharp;
    od += (stain * .4 + HEMA * 1.5) * disc(length(qn - .4 * rn * vec2(cos(seed * 9.), sin(seed * 9.))), .085, b) * sharp;
  }

  // inner life: only on cells that are large and in focus
  if (detail > .01) {
    vec3 dOD = vec3(0.);
    float fine = smoothstep(15., 38., px / uUnit);   // structures too delicate for a small cell

    // granules carried round by the streaming cytoplasm
    for (int i = 0; i < 7; i++) {
      float fi = float(i);
      float r0 = .3 + .55 * h1(seed * 3. + fi);
      float a = h1(seed * 5. + fi) * 6.2832 + t * (.1 + .06 * h1(fi + 9.)) * (mod(fi, 2.) * 2. - 1.);
      float gr = .022 + .02 * h1(seed + fi * 7.);
      dOD += (stain * .7 + .06) * smoothstep(gr + aa, gr - aa, length(q - r0 * rr * vec2(cos(a), sin(a))));
    }
    if (soft > .5 || kind > 8.5) {
      // contractile vacuoles: clear, pulsing bubbles
      for (int i = 0; i < 3; i++) {
        float fi = float(i);
        float ang = seed * 10. + fi * 2.1 + t * .07;
        vec2 vp = (.5 + .14 * h1(seed + fi)) * vec2(cos(ang), sin(ang));
        float beat = .5 + .5 * sin(t * (.9 + .35 * fi) + seed * 30. + fi);
        float rv = .07 + (i == 0 ? .08 : .03) * beat;
        float dv = length(q - vp);
        dOD -= stain * CYTO * fill * .85 * smoothstep(rv + aa, rv - aa, dv);
        dOD += (stain * .35 + .05) * ring(dv, rv, .012 + aa * .5, 0.);
      }
    }

    if (kind < .5) {
      // no field: a plain cell, nothing more
    } else if (kind < 1.5) {
      // radiolarian: radiating spines, a froth of alveoli, a porous inner capsule
      float N = 15.;
      float a = th / 6.2832 * N + seed * 5.;
      float f = abs(fract(a) - .5) / N * 6.2832 * d;
      float len = rr + .38 + .14 * h1(floor(a) + seed);
      float w = .016 * (1. - smoothstep(rr, len, d));
      float spine = smoothstep(w + aa, w - aa * .5, f) * smoothstep(rr * .93, rr, d) * step(d, len);
      float zone = smoothstep(.5, .56, d) * smoothstep(rr - .01, rr - .07, d);
      vec2 fv = foam(q * 13. + seed * 17., t);
      float wall = 1. - smoothstep(.03, .09 + aa * 13., fv.y - fv.x);
      dOD += (stain * .55 + .08) * spine;
      dOD += ((stain * .32 + .03) * wall - stain * CYTO * fill * .6 * (1. - wall)) * zone * fine;
      dOD += stain * .55 * disc(d, .5, aa) * (.8 + .2 * sin(q.x * 23. + t * .3) * sin(q.y * 19.));
      dOD += (stain * .6 + .06) * ring(d, .5, .018, 0.);
    } else if (kind < 2.5) {
      // centric diatom: radial striae of areolae between two rings
      float striae = smoothstep(.35, .95, cos(th * 40.)) * smoothstep(.3, .38, d) * smoothstep(rr - .05, rr - .13, d);
      striae *= .55 + .45 * sin(d * 70.);
      dOD += (stain * .4 + .05) * (striae * fine + ring(d, .3, .018, 0.) + ring(d, rr - .08, .02, 0.));
    } else if (kind < 3.5) {
      // pennate diatom: a raphe along the long axis, fine striae across, two plastids
      float ax = abs(q.x), ay = abs(q.y);
      float raphe = smoothstep(.022 + aa, .006, ay) * smoothstep(.12, .18, ax) * smoothstep(.92, .8, ax);
      float striae = smoothstep(.2, .9, cos(q.x * 52.)) * smoothstep(.07, .13, ay) * smoothstep(rr - .05, rr - .15, d);
      float plastid = smoothstep(.36, .2, length(vec2(q.x * .55, ay - .46)));
      dOD += (stain * .55 + .07) * (raphe + ring(d, .13, .02, 0.)) + (stain * .4 + .05) * striae * fine + stain * .3 * plastid * inside;
    } else if (kind < 4.5) {
      // amoeba: clear ectoplasm at the rim, grainy endoplasm within
      dOD -= stain * CYTO * fill * .5 * smoothstep(.6, .92, d / rr) * inside;
      vec2 fv = foam(q * 6.5 + seed * 31., t * 1.6);
      dOD += (stain * .5 + .05) * (1. - smoothstep(.07, .17 + aa * 6., fv.x)) * smoothstep(.74, .55, d / rr);
    } else if (kind < 5.5) {
      // armoured flagellate: plates with sutures, a girdle round the middle
      vec2 fv = foam(q * 3.4 + seed * 13., 0.);
      float suture = 1. - smoothstep(.02, .06 + aa * 5., fv.y - fv.x);
      float girdle = smoothstep(.025 + aa, .008, abs(abs(q.y - .05 * sin(q.x * 3. + seed * 9.)) - .075));
      dOD += ((stain * .5 + .07) * suture + (stain * .5 + .06) * girdle) * inside;
      dOD += (stain * .3 + .03) * (1. - smoothstep(.1, .2 + aa * 12., foam(q * 15. + seed * 5., 0.).x)) * inside * fine;
    } else if (kind < 6.5) {
      // volvox: a hollow sphere, its wall a single layer of cells
      vec2 fv = foam(q * 12. + seed * 7., t * .6);
      float dots = 1. - smoothstep(.12, .24 + aa * 10., fv.x);
      dOD += (stain * .6 + .05) * dots * smoothstep(.1, .95, d / rr) * inside * fine;
      dOD += (stain * .35 + .03) * ring(d, rr - .1, .014, 0.);
    } else if (kind < 7.5) {
      // ciliate: a fringe of beating cilia, the wave running round the cell; an oral groove
      float x = d - rr;
      float beat = (th + x * 2.2 * sin(t * 4.5 - th * 6. + seed * 10.)) * 60.;
      float cilia = smoothstep(.55, .95, cos(beat)) * smoothstep(rr - .01, rr + .02, d) * smoothstep(.15, .04, x);
      float groove = ring(length(q - vec2(.15, .55)), .62, .016 + aa * .4, 0.) * smoothstep(.1, -.1, q.y) * smoothstep(-.62, -.5, q.y - q.x * .3);
      dOD += (stain * .55 + .08) * cilia * fine + (stain * .5 + .06) * groove * inside;
      dOD += stain * .12 * sin(th * 30. + d * 5.) * smoothstep(.55, .9, d / rr) * inside * fine;   // rows of the pellicle
    } else if (kind < 8.5) {
      // rosette: six lobes round a centre, a pyrenoid in each
      float septa = smoothstep(.03 + aa, .008, abs(cos(3. * th)) * d) * smoothstep(.2, .26, d) * inside;
      float a = mod(th + .5236, 1.0472) - .5236;
      float dl = length(d * vec2(cos(a), sin(a)) - vec2(.58, 0.));
      dOD += (stain * .55 + .07) * (septa + ring(d, .22, .02, 0.)) + (stain * .45 + .04) * (ring(dl, .13, .018, 0.) + disc(dl, .05, aa));
    } else {
      // spiral shell: a whorl of chambers
      float l = log(max(d, .05)) * 1.7 - th / 6.2832;
      float whorl = smoothstep(.07 + aa * 1.5, .02, abs(fract(l + .5) - .5));
      float septa = smoothstep(.03 + aa, .008, abs(fract(th * 1.4324 + floor(l + .5) * .37) - .5) * .698 * d);
      dOD += (stain * .55 + .07) * (whorl + .7 * septa) * inside * smoothstep(.08, .16, d);
    }
    dOD += stain * .35 * ring(d, rr - .045, .01, 0.);   // inner pellicle line
    od += dOD * detail;
  }
  gl_FragColor = vec4(od * ink * uPack, clearing);
}
`

// The strands are a RawShaderMaterial: with three's own declarations (normal,
// uv) a reference's two ends plus this look's values would be more than the 16
// vertex attributes WebGL guarantees.
const STRAND_VERTEX = /* glsl */ `
precision highp float;
uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;
attribute vec3 position;
${COMMON}
${OPTICS}
uniform float uLine;
uniform float uLit;
uniform float uWidth;     // the "Dicke" slider as a factor
attribute vec2 aStrip;    // x: 0 → 1 from the citing law to the cited one, y: which edge of the ribbon (-1 / +1)
attribute vec3 aOther;
attribute vec3 aOtherStart;
attribute vec3 aOtherHome;
attribute vec4 aOtherFlat;
attribute float aOtherSeed;
attribute vec4 aEnds;     // both laws' sizes, then how much of a lit strand is left at either end (a hub would drown in its own)
attribute float aLit;
attribute vec4 aStain;    // rgb: the citing law's stain, a: strands in a crowd are fainter
varying vec3 vOD;
varying vec4 vL;          // across (px), half width (px), arc length (world), sharpness
varying vec3 vM;          // ink, seed, lit

const float WIDTH = .1;       // world units
const float MIN_W = .85;       // CSS px: thinner strands are drawn this wide, paler
const float LIT_W = 1.15;       // CSS px: the least a lit strand is wide
const float REST = .44;        // absorbance of a resting strand
const float REST_SELECTED = .1; // what is left of it while a law is selected
const float LIT = .8;          // absorbance of a lit strand at the slider's default
const float MID = .55;         // a strand is fainter mid-way …
const float LONG = 420.;       // … the more so the longer it runs across the screen (CSS px)

void main() {
  vOD = vec3(0.); vL = vec4(0.); vM = vec3(0.);
  gl_Position = vec4(0., 0., 2., 1.);
  float t = aStrip.x, u = 1. - aStrip.x, aSide = aStrip.y;
  // from afar the web has to be thinned where it is dense; among the cells it need not be
  float aWeight = pow(aStain.a, mix(1., .5, max(uFlat, smoothstep(300., 110., uFocus))));
  float lit = aLit * uSelected;
  float strength = clamp(uYear - aYear + 1., 0., 1.) * uIntro * uIntro * uIntro
    * mix(REST * uLine * mix(1., REST_SELECTED, uSelected) * aWeight, LIT * uLit / LIT_DEFAULT, lit);
  if (strength < .002) return;

  vec3 A = place();
  vec3 B = placeAt(aOtherStart, aOther, aOtherHome, aOtherFlat, aOtherSeed);
  vec3 D = B - A;
  float L = length(D) + 1e-4;
  vec3 dn = D / L;
  float rA = pow(aEnds.x, uSizeContrast) * uSize * BODY, rB = pow(aEnds.y, uSizeContrast) * uSize * BODY;
  if (L < (rA + rB) * 1.05) return;

  // a gentle S between the two membranes, slowly swaying
  float es = fract(aSeed * 7.13 + aOtherSeed * 3.71);
  vec3 hv = normalize(vec3(h1(es), h1(es + 1.7), h1(es + 3.1)) - .5 + 1e-3);
  vec3 n1 = normalize(cross(dn, hv) + 1e-5), n2 = cross(dn, n1);
  float ph = es * 6.2832 + uTime * (.06 + .05 * h1(es + 5.));
  float bend = (.1 + .12 * h1(es + 7.)) * L;
  vec3 o1 = (n1 * cos(ph) + n2 * sin(ph)) * bend;
  vec3 o2 = (n1 * cos(ph + 2.2) + n2 * sin(ph + 2.2)) * bend * .8;
  o1.z *= uDepth; o2.z *= uDepth;   // the flat map stays flat
  vec3 A2 = A + dn * rA * .9, B2 = B - dn * rB * .9;
  vec3 P1 = mix(A2, B2, .33) + o1, P2 = mix(A2, B2, .67) + o2;
  vec3 P = u * u * u * A2 + 3. * u * u * t * P1 + 3. * u * t * t * P2 + t * t * t * B2;
  vec3 T = u * u * (P1 - A2) + 2. * u * t * (P2 - P1) + t * t * (B2 - P2);

  vec4 c0 = projectionMatrix * modelViewMatrix * vec4(P, 1.);
  vec4 c1 = projectionMatrix * modelViewMatrix * vec4(P + T * .05, 1.);
  gl_Position = c0;
  float z = c0.w;
  // behind the camera there is no screen position to widen at: leave the
  // vertex where it is, without width or ink, and let the clipper cut the rest
  if (z < 1. || c1.w < 1.) return;
  vec2 dir = (c1.xy / c1.w - c0.xy / c0.w) * uRes;
  float len = length(dir);
  vec2 nrm = len > 1e-6 ? vec2(-dir.y, dir.x) / len : vec2(0.);

  // thicker where the strand leaves a cell, thin in between
  float root = pow(1. - 4. * t * u, 4.);
  float wpx = min(WIDTH * (1. + mix(2.2, 1.2, lit) * root) * uPxR / z, 5. * uUnit);
  float wMin = mix(MIN_W, LIT_W, lit) * uUnit;
  float wEff = max(wpx, wMin) * uWidth;
  float coc = confusion(z) * (1. - lit);
  float hw = .5 * wEff + .6 * coc;
  float ink = sqrt(min(wpx / wMin, 1.)) * .5 * wEff / hw;
  ink *= mix(slab(z), 1., lit);
  ink *= 1. - smoothstep(14., 40., hw / uUnit);
  ink *= mix(mix(MID / (1. + L * uPxR / z / uUnit / LONG), 1., pow(1. - 4. * t * u, 1.6)), 1., lit);
  // towards a much-cited law a strand thins out, or the law would drown in its own
  float hub = mix(aEnds.z, aEnds.w, t * t * (3. - 2. * t));
  ink *= strength * mix(sqrt(hub), hub, lit);
  // out of focus a strand is soon gone
  ink *= mix(1., .2, smoothstep(.5, 4., coc / wEff));

  float reach = hw * 2.4 + 1.5 * uUnit;
  // a resting strand is mostly a neutral fibre, a lit one carries its law's stain
  vOD = mix(vec3(.8, .9, 1.) * .6 + saturated(aStain.rgb) * .5, vec3(.3, .34, .36) + saturated(aStain.rgb) * .85, lit);
  vL = vec4(aSide * reach, hw, t * L, exp(-coc / max(wEff, 1.) * .5));
  vM = vec3(ink, es, lit);
  gl_Position.xy += nrm * aSide * reach * 2. / uRes * c0.w;
}
`

const STRAND_FRAGMENT = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uUnit;
uniform float uPack;
varying vec3 vOD;
varying vec4 vL;
varying vec3 vM;

void main() {
  float lit = vM.z;
  if (vM.x < .002) discard;
  // granules flowing from the citing law to the cited one
  float along = vL.z / mix(7., 8.5, lit) - uTime * mix(.35, .7, lit) + vM.y * 13.;
  float g = pow(.5 + .5 * cos(6.2832 * along), mix(28., 20., lit));
  float hw = vL.y * (1. + 1.1 * g * vL.w) + (.35 + .25 * lit) * g * uUnit;
  float profile = smoothstep(hw + .7, hw - .5, abs(vL.x));
  gl_FragColor = vec4(vOD * vM.x * profile * (1. + (1.2 + .5 * lit) * g) * uPack, 0.);
}
`

const LIGHT_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0., 1.);
}
`

const LIGHT_FRAGMENT = /* glsl */ `
uniform sampler2D tOD;
uniform vec2 uCanvas;    // device pixels
uniform float uTime;
uniform float uGlow;
uniform float uPack;
varying vec2 vUv;

const float CEILING = 2.3;   // total absorbance levels off here: the core gets dense, never black
const float GRAIN = .016;

vec3 toLinear(vec3 c) { return pow(c, vec3(2.2)); }
vec3 toScreen(vec3 c) { return pow(max(c, 0.), vec3(1. / 2.2)); }
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

void main() {
  vec2 c = (vUv - .5) * vec2(uCanvas.x / uCanvas.y, 1.);
  float r = length(c) / (.5 * length(vec2(uCanvas.x / uCanvas.y, 1.)));   // 1 in the corners
  // the illuminated field: warm ivory in the middle drifting into a pale blue-green, darker towards the field stop
  vec3 ivory = toLinear(vec3(.976, .957, .912));
  vec3 aqua = toLinear(vec3(.86, .915, .89));
  float wander = .05 * sin(c.x * 2.1 + c.y * 1.3 + uTime * .03);
  vec3 ground = mix(ivory, aqua, smoothstep(.1, 1.05, r + wander + .1 * c.y));
  ground *= 1.03 - .26 * smoothstep(.5, 1.08, r);

  vec4 sum = texture2D(tOD, vUv);
  vec3 od = sum.rgb * (1. - min(sum.a, 1.)) * uGlow / uPack;
  float most = max(max(od.r, od.g), max(od.b, 1e-4));
  od *= CEILING * (1. - exp(-most / CEILING)) / most;   // keeps the hue
  vec3 col = toScreen(ground * exp(-od));
  col += (hash(vUv * uCanvas + fract(uTime * 7.3) * 91.) - .5) * GRAIN;
  gl_FragColor = vec4(col, 1.);
}
`

// ── the look ─────────────────────────────────────────────────────────────────

/**
 * How crowded each law's surroundings are in the 3D cloud, as a factor for
 * its cytoplasm: 1 = alone, towards 0 = in the thick of it. Keeps the core
 * from turning into one dark mass. Worked out once.
 */
function crowding(pos: Float32Array, size: Float32Array): Float32Array {
  const n = size.length
  const R = 15
  const grid = new Map<number, number[]>()
  const cell = (v: number) => Math.floor(v / R) + 512
  const key = (x: number, y: number, z: number) => (x * 1024 + y) * 1024 + z
  for (let i = 0; i < n; i++) {
    const k = key(cell(pos[i * 3]), cell(pos[i * 3 + 1]), cell(pos[i * 3 + 2]))
    const list = grid.get(k)
    if (list) list.push(i)
    else grid.set(k, [i])
  }
  const out = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2]
    let crowd = 0
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
      for (const j of grid.get(key(cell(x) + a, cell(y) + b, cell(z) + c)) ?? []) {
        const dx = pos[j * 3] - x, dy = pos[j * 3 + 1] - y, dz = pos[j * 3 + 2] - z
        if (dx * dx + dy * dy + dz * dz < R * R) crowd += size[j] ** 2 / 5.3
      }
    }
    out[i] = 1 / Math.sqrt(1 + crowd / 30)
  }
  return out
}

/**
 * A strand's ribbon. Like `stripShape` in instances.ts, but with both
 * per-vertex values in one attribute: a strand needs every one of the 16
 * vertex attributes WebGL guarantees.
 */
function ribbon(segments: number): THREE.BufferGeometry {
  const strip = new Float32Array((segments + 1) * 4)
  const index: number[] = []
  for (let s = 0; s <= segments; s++) {
    strip.set([s / segments, -1, s / segments, 1], s * 4)
    if (s < segments) index.push(s * 2, s * 2 + 1, s * 2 + 2, s * 2 + 2, s * 2 + 1, s * 2 + 3)
  }
  const shape = new THREE.BufferGeometry()
  shape.setAttribute('aStrip', new THREE.BufferAttribute(strip, 2))
  shape.setIndex(index)
  return shape
}

export const create: LookFactory = (host) => {
  const { renderer, camera, data } = host
  const n = data.spores.length
  const m = data.edgePairs.length / 2

  const float = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float')
  const target = new THREE.WebGLRenderTarget(1, 1, {
    type: float ? THREE.HalfFloatType : THREE.UnsignedByteType,
    format: THREE.RGBAFormat,
    depthBuffer: false,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    generateMipmaps: false,
  })

  const uniforms = {
    ...host.uniforms,
    uPxR: { value: 1 },
    uUnit: { value: 1 },
    uRes: { value: new THREE.Vector2(1, 1) },
    uWidth: { value: 1 },
    uPack: { value: float ? 1 : PACK_8BIT },
  }
  const absorbing = {
    uniforms,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide, // a strand's ribbon faces either way
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
  }

  // ── cells ────────────────────────────────────────────────────────────────
  const crowd = crowding(data.pos, data.size)
  const stain = new Float32Array(n * 3)
  const cell = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    stain.set(stainOf(data.color[i * 3], data.color[i * 3 + 1], data.color[i * 3 + 2]), i * 3)
    const group = data.spores[i].node.classification?.main_group ?? 0
    cell[i * 3] = group >= 1 && group <= 9 ? Math.round(group) : 0
    // big cells are thinner too, so their inner life shows
    cell[i * 3 + 1] = crowd[i] * (1 - 0.45 * Math.min(1, Math.max(0, (data.size[i] - 3) / 12)))
    cell[i * 3 + 2] = crowd[i]
  }
  const quad = quadShape()
  const laws = lawInstances(quad, host)
  laws.geometry.setAttribute('aStain', new THREE.InstancedBufferAttribute(stain, 3))
  laws.geometry.setAttribute('aCell', new THREE.InstancedBufferAttribute(cell, 3))
  const cellMaterial = new THREE.ShaderMaterial({ ...absorbing, vertexShader: CELL_VERTEX, fragmentShader: CELL_FRAGMENT })
  const cells = new THREE.Mesh(laws.geometry, cellMaterial)
  cells.frustumCulled = false

  // ── strands ──────────────────────────────────────────────────────────────
  const degree = new Float32Array(n)
  for (let e = 0; e < m * 2; e++) degree[data.edgePairs[e]]++
  const strandStain = new Float32Array(m * 4)
  const ends = new Float32Array(m * 4)
  for (let k = 0; k < m; k++) {
    const s = data.edgePairs[k * 2]
    const t = data.edgePairs[k * 2 + 1]
    strandStain.set(stain.subarray(s * 3, s * 3 + 3), k * 4)
    strandStain[k * 4 + 3] = (crowd[s] * crowd[t]) ** 0.8
    ends.set([data.size[s], data.size[t], 1 / Math.sqrt(1 + degree[s] / 14), 1 / Math.sqrt(1 + degree[t] / 14)], k * 4)
  }
  const strip = ribbon(SEGMENTS)
  const references = referenceInstances(strip, host)
  references.geometry.setAttribute('aStain', new THREE.InstancedBufferAttribute(strandStain, 4))
  references.geometry.deleteAttribute('aSizes') // superseded by aEnds
  references.geometry.deleteAttribute('aColor') // the stain stands in for it
  references.geometry.deleteAttribute('aOtherColor')
  references.geometry.setAttribute('aEnds', new THREE.InstancedBufferAttribute(ends, 4))
  const strandMaterial = new THREE.RawShaderMaterial({
    ...absorbing,
    vertexShader: STRAND_VERTEX.replace('LIT_DEFAULT', host.defaults.lit.toFixed(4)),
    fragmentShader: STRAND_FRAGMENT,
  })
  const strands = new THREE.Mesh(references.geometry, strandMaterial)
  strands.frustumCulled = false

  const scene = new THREE.Scene()
  scene.add(strands, cells)

  // ── the light shining through ────────────────────────────────────────────
  const canvasSize = new THREE.Vector2(1, 1)
  const lightGeometry = new THREE.PlaneGeometry(2, 2)
  const lightMaterial = new THREE.ShaderMaterial({
    uniforms: {
      tOD: { value: target.texture },
      uCanvas: { value: canvasSize },
      uTime: host.uniforms.uTime,
      uGlow: host.uniforms.uGlow,
      uPack: uniforms.uPack,
    },
    vertexShader: LIGHT_VERTEX,
    fragmentShader: LIGHT_FRAGMENT,
    depthTest: false,
    depthWrite: false,
  })
  const light = new THREE.Mesh(lightGeometry, lightMaterial)
  light.frustumCulled = false
  const lightScene = new THREE.Scene()
  lightScene.add(light)
  const lightCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)

  let density = 1 // target pixels per device pixel
  let pixelRatio = 1

  return {
    theme: 'light',
    render() {
      uniforms.uPxR.value = host.uniforms.uPx.value * density
      uniforms.uWidth.value = host.uniforms.uLineWidth.value / (host.defaults.lineWidth * pixelRatio)
      renderer.autoClear = true
      renderer.setRenderTarget(target)
      renderer.setClearColor(0x000000, 0)
      renderer.render(scene, camera)
      renderer.setRenderTarget(null)
      renderer.render(lightScene, lightCamera)
    },
    resize(width, height, ratio) {
      pixelRatio = ratio
      density = Math.min(ratio, MAX_DENSITY) / ratio
      const w = Math.max(1, Math.round(width * ratio * density))
      const h = Math.max(1, Math.round(height * ratio * density))
      target.setSize(w, h)
      uniforms.uRes.value.set(w, h)
      uniforms.uUnit.value = ratio * density
      canvasSize.set(width * ratio, height * ratio)
    },
    selectionChanged() {
      laws.dim.needsUpdate = true
      references.lit.needsUpdate = true
    },
    dispose() {
      laws.geometry.dispose()
      references.geometry.dispose()
      quad.dispose()
      strip.dispose()
      cellMaterial.dispose()
      strandMaterial.dispose()
      lightGeometry.dispose()
      lightMaterial.dispose()
      target.dispose()
    },
  }
}
