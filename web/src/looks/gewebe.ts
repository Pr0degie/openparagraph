// "Gewebe": the laws are not separate objects — neighbouring laws fuse into
// soft, wet, living tissue on a pale agar plate lit from behind.
//
// Screen-space metaballs in three steps:
//   1. field    every law a soft splat, every reference that matters a tube,
//               added up in two half-float targets (one texel per CSS pixel)
//   2. plate    one full-screen pass reads the field: where it crosses the
//               threshold there is a membrane, inside it stained tissue
//   3. nuclei   every law once more as a small disc, drawn straight onto the
//               canvas at full resolution, darkening it like a stain —
//               so the laws stay countable however far the tissue has fused
//
// The field knows two layers. `D` is all tissue; `H` is the part of it that
// lies in the section the viewer looks at (around `uFocus`, see `nearness`)
// or, while a law is selected, the part that belongs to it and its
// neighbours. Tissue inside the `H` contour is stained and has a crisp
// membrane; the rest of `D` is a pale film in front of and behind it.

import * as THREE from 'three'
import { COMMON } from '../shaders'
import { lawInstances, quadShape, referenceInstances, stripShape } from './instances'
import type { LookFactory } from './look'

const SEGMENTS = 8 // per vein
const MAX_FIELD_TEXELS = 1.5e6

const f = (x: number) => x.toFixed(4)

// ── the numbers the picture hangs on ─────────────────────────────────────────
const THR = 0.3 // the field value at which tissue begins
const ISO = Math.sqrt(1 - Math.cbrt(THR)) // where a lone splat (1 - d²)³ crosses it
const BODY = 0.275 // a law's body radius per unit of size, as the classic look draws it
const NUCLEUS = 1.08 // nucleus radius, in bodies
const CELL = 1.15 // cell radius = CELL bodies + MARGIN world units of cytoplasm
const MARGIN = 1.5
const MIN_TEXELS = 3.2 // smallest splat radius the field can hold without crumbling
const TUBE_ISO = 0.6 // share of a vein's drawn width that ends up inside its membrane
const VEIN = 0.5 // world radius of a vein that has its laws to itself
const REACH = 8 // world length over which resting veins fade: only short ones are drawn

const SHARED = /* glsl */ `
const float THR = ${f(THR)};
const float ISO = ${f(ISO)};
const float BODY = ${f(BODY)};

// The pipeline's field colours, restrained to a set of stains: the hue keeps
// the field of law, value and saturation are the stain's.
vec3 pigment(vec3 c) {
  float mx = max(max(c.r, c.g), c.b), mn = min(min(c.r, c.g), c.b), r = mx - mn;
  float h = 0.;
  if (r > 1e-4) {
    if (mx == c.r) h = mod((c.g - c.b) / r, 6.);
    else if (mx == c.g) h = (c.b - c.r) / r + 2.;
    else h = (c.r - c.g) / r + 4.;
  }
  h /= 6.;
  const float K[10] = float[10](0., .097, .195, .354, .514, .623, .766, .861, .972, 1.);
  const vec3 P[10] = vec3[10](
    vec3(.76, .24, .25), vec3(.84, .52, .18), vec3(.62, .64, .20), vec3(.26, .58, .36), vec3(.10, .52, .56),
    vec3(.19, .33, .66), vec3(.45, .28, .65), vec3(.72, .26, .54), vec3(.76, .21, .30), vec3(.76, .24, .25));
  vec3 p = P[0];
  for (int i = 0; i < 9; i++) {
    if (h >= K[i] && h <= K[i + 1]) p = mix(P[i], P[i + 1], (h - K[i]) / (K[i + 1] - K[i]));
  }
  float sat = r / max(mx, 1e-3);
  return mix(vec3(dot(p, vec3(.3, .55, .15))) * vec3(.98, 1., 1.04), p, smoothstep(.12, .6, sat));
}
`

const LAW_COMMON = /* glsl */ `
${COMMON}
${SHARED}
uniform float uPx;
uniform float uSize;
uniform float uSizeContrast;
uniform float uPulse;
uniform float uSelected;
uniform float uFocus;
uniform float uField;   // field texels per device pixel
uniform float uRatio;   // device pixels per CSS pixel
uniform vec2 uViewport;

// The stained layer is a section through the cloud at the depth the viewer
// looks at, as under a microscope: 1 inside it, 0 in front of and behind it.
// From afar the section holds the cloud's whole front half; the closer the
// camera comes, the thinner it gets — inside the cloud a thick one would be a
// solid mat of cells lying on top of each other.
float nearness(float z) {
  float r = min(uFocus / 340., 1.); // 340: the distance from which cloud.ts shows the whole cloud
  float h = max(.3 * uFocus * r * r, 7.);
  float behind = 1. - smoothstep(-.25 * h, 1.5 * h, z - uFocus);
  // (seen whole, nothing is cut off in front)
  float before = max(1. - smoothstep(1.2 * h, 2.2 * h, uFocus - z), smoothstep(.75, 1., r));
  return behind * before * fog(z);
}

// 0 right in front of the lens, 1 from about half way to what the viewer looks at
float inView(float z) {
  return smoothstep(.2, .45, z / uFocus);
}

// grows in over the year a law is made, so the time sweep swells instead of popping
float born(float year) {
  return clamp(uYear - year + 1., 0., 1.);
}

float cellRadius(float size, float flatness) {
  return BODY * ${f(CELL)} * size + ${f(MARGIN)} * mix(1., .6, flatness);
}
`

const FIELD_OUT = /* glsl */ `
layout(location = 0) out highp vec4 oC; // rgb: stain colour × weight, a: weight — the front-most tissue wins
layout(location = 1) out highp vec4 oF; // r: D, g: H, b: D × how much of the pale film is left, a: ink of thin veins
`

const CELL_VERTEX = /* glsl */ `
${LAW_COMMON}
attribute vec2 aCorner;
attribute float aSize;
attribute float aDim;
varying vec2 vQ;
varying vec4 vW;    // mass, mass in the front layer, colour weight, film
varying vec4 vRip;  // the outline's two slow waves

void main() {
  vec4 mv = modelViewMatrix * vec4(place(), 1.);
  float z = -mv.z;
  gl_Position = projectionMatrix * mv;

  float size = pow(aSize, uSizeContrast) * uSize;
  float pulse = 1. + uPulse * sin(uTime * 1.3 + aSeed * 40.) * step(.01, uDrift);
  float hi = step(1., aDim);
  float cell = cellRadius(size, uFlat) * pulse * (.75 + .25 * min(aDim, 1.6));
  float px = cell / ISO * uPx / max(z, 1.);      // splat radius in device pixels
  float least = mix(${f(MIN_TEXELS)}, 5., uFlat) / uField;
  float drawn = max(px, least);
  // a splat too small for the field is drawn at the smallest size with less
  // mass: far away single cells melt down to their nucleus, crowds stay tissue.
  // (On the flat map, where no law covers another, they keep most of it and
  // run together into colonies instead.)
  float mass = born(aYear) * pow(px / drawn, mix(1.6, .4, uFlat));
  // what is between the lens and what the viewer looks at would only be in the way
  mass *= inView(z) * (1. - smoothstep(.3, .6, px / uViewport.y));

  float near = nearness(z);
  // (the others get their stain back only near the top of the "Helligkeit der übrigen" slider)
  float front = mix(near, max(hi, near * smoothstep(.4, .99, aDim)), uSelected);
  // whose colour a pixel takes: the front-most cell's, and the section's before all others
  float e = clamp((uFocus - z) / (.07 * uFocus), -4., 4.);
  e = mix(e, mix(min(e, 0.) - 1., 5., hi), uSelected);
  float film = mix(fog(z), mix(.12 + 1.6 * aDim, 1., hi), uSelected);
  vW = vec4(mass, mass * front, exp(e) * mix(.02 + .98 * near, 1., uSelected), min(film, 1.));

  // amoeboid outline: two slow waves around the rim, none on tiny splats
  float wavy = smoothstep(4., 12., drawn * uField);
  float p2 = aSeed * 40. + uTime * .23, p3 = aSeed * 17. - uTime * .31;
  vRip = vec4(.075 * cos(p2), .075 * sin(p2), .05 * cos(p3), .05 * sin(p3)) * wavy;
  drawn *= 1. + .125 * wavy;

  vQ = aCorner;
  vColor = tint(pigment(aColor));
  gl_Position.xy += aCorner * drawn * 2. / uViewport * gl_Position.w;
  if (z < 1. || mass < .004) gl_Position = vec4(2., 2., 2., 1.);
}
`

const CELL_FRAGMENT = /* glsl */ `
varying vec3 vColor;
varying vec2 vQ;
varying vec4 vW;
varying vec4 vRip;
${FIELD_OUT}

void main() {
  float r2 = dot(vQ, vQ);
  if (r2 >= 1.) discard;
  vec2 u = vQ * inversesqrt(max(r2, 1e-6));
  float c2 = u.x * u.x - u.y * u.y, s2 = 2. * u.x * u.y;
  float c3 = u.x * (4. * u.x * u.x - 3.), s3 = u.y * (3. - 4. * u.y * u.y);
  float rip = 1. + length(vRip.xy) + length(vRip.zw) + vRip.x * c2 + vRip.y * s2 + vRip.z * c3 + vRip.w * s3;
  float k = max(1. - r2 * rip * rip, 0.);
  float w = k * k * k;
  float wc = w * w * vW.z; // squared: where two cells meet, the colour changes over a short way
  oC = vec4(vColor * wc, wc);
  oF = vec4(w * vW.x, w * vW.y, w * vW.x * vW.w, 0.);
}
`

const VEIN_VERTEX = /* glsl */ `
${LAW_COMMON}
uniform float uLine;
uniform float uLit;
uniform float uLineWidth;
attribute vec3 aOther;
attribute vec3 aOtherStart;
attribute vec3 aOtherHome;
attribute vec4 aOtherFlat;
attribute float aLit;
attribute vec4 aTarget; // the far end's colour and seed
attribute vec4 aEdge;   // length in the cloud, length on the flat map, how thin at either end (laws with many references have fine veins), both laws' sizes
varying vec3 vS;        // side, phase of the pulse, how fast it runs
varying vec4 vW;
varying vec2 vInk;      // ink, depth of the pulse

void main() {
  // A vertex shader may declare sixteen attributes, three.js declares
  // position, normal and uv for every material whether it uses them or not,
  // and the two ends of a reference take most of the rest. So the strip's
  // coordinates travel as uv, and what else is needed is packed into
  // aEdge and aTarget.
  float aAlong = uv.x;
  float aSide = uv.y;
  vec2 aSizes = vec2(floor(aEdge.w) / 32., fract(aEdge.w) * 32.);
  float lit = aLit * uSelected;
  // Of a law's hundreds of veins only a few trunks reach it — the others set
  // in further out (see below), or the law would sit in a solid fan of them.
  float h = fract(aSeed * 37.7 + aTarget.w * 91.3);
  float h2 = fract(h * 13.7 + .31);
  vec2 fines = vec2(floor(aEdge.z) / 255., fract(aEdge.z) / .99);
  vec2 trunks = pow(fines, vec2(1.6));
  vec2 trunk = step(vec2(h2), trunks);
  // at rest only short veins are drawn — and the trunks of the heavy laws,
  // which may be long: the few strong veins one sees from afar
  vec2 major = trunk * smoothstep(6., 16., aSizes) * (1. - smoothstep(.3, .6, fines));
  float far = max(major.x, major.y);
  float reach = exp(-mix(aEdge.x, aEdge.y, uFlat) * uSpread / (${f(REACH)} * (1. + 1.8 * far)));
  float heavy = mix(.7, 1.3, smoothstep(3., 12., max(aSizes.x, aSizes.y)));
  float rest = min(reach * heavy * uLine, 1.) * mix(1., .3, uSelected);
  float strength = born(aYear) * uIntro * uIntro * uIntro * max(rest, lit * min(uLit / .6, 1.6));
  gl_Position = vec4(2., 2., 2., 1.);
  // most references are too long to matter at rest: no work for them
  if (strength < .1) return;

  vec3 a = place();
  vec3 b = placeAt(aOtherStart, aOther, aOtherHome, aOtherFlat, aTarget.w);
  vec3 ab = b - a;
  float len = max(length(ab), 1e-3);
  // a vein leaves its cell just inside the membrane, so it fuses with it
  // instead of streaking the cell body
  vec2 cells = (BODY * ${f(CELL)} * pow(aSizes, vec2(uSizeContrast)) * uSize + ${f(MARGIN)} * mix(1., .6, uFlat)) * .8;
  float t0 = cells.x / len, t1 = 1. - cells.y / len;
  if (t1 - t0 < .05) return;
  float t = mix(t0, t1, aAlong);

  vec3 bend = cross(ab, normalize(vec3(sin(h * 17.), cos(h * 23.), sin(h * 41.)) + 1e-3));
  bend.z *= uDepth;
  vec3 c = (a + b) * .5 + bend * (.14 + .2 * fract(h * 7.3));
  vec3 p = mix(mix(a, c, t), mix(c, b, t), t);
  vec3 along = mix(c - a, b - c, t);

  vec4 mv = modelViewMatrix * vec4(p, 1.);
  float z = -mv.z;
  if (z < 1.) return;
  vec4 cp = projectionMatrix * mv;
  vec4 cq = projectionMatrix * (mv + vec4(mat3(modelViewMatrix) * along * .02, 0.));
  vec2 dir = (cq.xy / cq.w - cp.xy / cp.w) * uViewport;
  float dl = length(dir);
  vec2 normal = dl > 1e-6 ? vec2(-dir.y, dir.x) / dl : vec2(0.);

  // Like roots: fine where it joins a law with many references, wide at one
  // with few; the veins that are no trunks set in the further out, the more
  // of them there are.
  vec2 late = .08 + .45 * clamp((h2 - trunks) / (1.001 - trunks), 0., 1.);
  vec2 seen = max(smoothstep(late, late + .18, vec2(aAlong, 1. - aAlong)), trunk);
  float appear = seen.x * seen.y;
  fines = max(fines, .45 * trunk);
  float fine = mix(fines.x, fines.y, t);
  float radius = ${f(VEIN)} * fine * mix(1., 1.3, lit) * uLineWidth / uRatio;
  float want = radius * uPx / z / ${f(TUBE_ISO)};   // half the drawn width, device pixels
  float least = 1.3 / uField;
  float drawn = max(want, least);
  // wide enough to hold a membrane: a tube of tissue. Thinner: a line of ink.
  float tube = smoothstep(1.1, 2.1, want / least) * smoothstep(.12, .5, strength) * inView(z) * appear;
  float ink = strength * (1. - tube) * clamp(want / least * 2., .3, 1.) * mix(.4, 1., smoothstep(.2, .7, fine)) * inView(z) * appear;

  // a vein belongs to the section only if both its laws do — one that leaves
  // it half way would end in a thorn
  vec3 row = vec3(modelViewMatrix[0].z, modelViewMatrix[1].z, modelViewMatrix[2].z);
  float near = nearness(-dot(row, a) - modelViewMatrix[3].z) * nearness(-dot(row, b) - modelViewMatrix[3].z);
  float front = mix(near, lit, uSelected);
  float e = clamp((uFocus - z) / (.07 * uFocus), -4., 4.);
  e = mix(e, mix(min(e, 0.) - 1., 3.5, lit), uSelected);
  float film = mix(fog(z), mix(.3, 1., lit), uSelected);
  vW = vec4(.85 * tube, .85 * tube * front, exp(e) * strength * .6 * mix(.02 + .98 * near, 1., uSelected), film);
  vInk = vec2(ink * mix(.3, 1., front) * mix(mix(.55, 1.3, far), 1., lit), mix(.25, .5, lit) * step(.01, uDrift + lit));
  vS = vec3(aSide, t * len * .8 + h * 6.283, mix(1.1, 2.4, lit));
  vColor = tint(mix(pigment(aColor), pigment(aTarget.rgb), smoothstep(.15, .85, t)));
  cp.xy += normal * aSide * drawn * 2. / uViewport * cp.w;
  gl_Position = cp;
}
`

const VEIN_FRAGMENT = /* glsl */ `
uniform float uTime;
varying vec3 vColor;
varying vec3 vS;
varying vec4 vW;
varying vec2 vInk;
${FIELD_OUT}

void main() {
  // peristalsis: swellings travel from the citing law to the cited one
  float bump = .5 + .5 * sin(vS.y - uTime * vS.z);
  float s = vS.x / mix(1., .5 + .5 * bump * bump, vInk.y);
  float k = max(1. - s * s, 0.);
  float w = k * k;
  float wc = w * vW.z;
  oC = vec4(vColor * wc, wc);
  oF = vec4(w * vW.x, w * vW.y, w * vW.x * vW.w, w * w * vInk.x);
}
`

const PLATE_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * .5 + .5;
  gl_Position = vec4(position.xy, 0., 1.);
}
`

const PLATE_FRAGMENT = /* glsl */ `
const float THR = ${f(THR)};
uniform sampler2D tC;
uniform sampler2D tF;
uniform vec2 uTexel;     // one field texel
uniform vec2 uViewport;  // device pixels
uniform float uField;
uniform float uRatio;
uniform float uTime;
uniform float uGlow;
uniform float uHalo;
varying vec2 vUv;
layout(location = 0) out highp vec4 oColor;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), g = fract(p);
  g = g * g * (3. - 2. * g);
  return mix(mix(hash(i), hash(i + vec2(1., 0.)), g.x), mix(hash(i + vec2(0., 1.)), hash(i + vec2(1., 1.)), g.x), g.y);
}

void main() {
  vec2 ex = vec2(uTexel.x, 0.), ey = vec2(0., uTexel.y);
  vec4 F = texture(tF, vUv);
  vec4 Fl = texture(tF, vUv - ex), Fr = texture(tF, vUv + ex);
  vec4 Fd = texture(tF, vUv - ey), Fu = texture(tF, vUv + ey);
  // the colour a few texels wide: from afar neighbouring cells of one field
  // run together into an organ, close up every cell keeps its own
  vec2 ed = (ex + ey) * 2.5, ea = (ex - ey) * 2.5;
  vec4 C = texture(tC, vUv) * 2. + texture(tC, vUv + ed) + texture(tC, vUv - ed) + texture(tC, vUv + ea) + texture(tC, vUv - ea);
  vec3 pig = C.rgb / max(C.a, 1e-5);

  // slopes per device pixel → distance to each contour in device pixels
  vec2 gD = vec2(Fr.r - Fl.r, Fu.r - Fd.r) * (.5 * uField);
  vec2 gH = vec2(Fr.g - Fl.g, Fu.g - Fd.g) * (.5 * uField);
  float lD = length(gD) + 1e-5, lH = length(gH) + 1e-5;
  float sdD = (F.r - THR) / lD, sdH = (F.g - THR) / lH;
  float inD = smoothstep(-.7, .7, sdD), inH = smoothstep(-.7, .7, sdH);
  float film = clamp(F.b / max(F.r, 1e-4), 0., 1.);

  // the plate: pale agar, lit from behind, a little brighter in the middle
  vec2 q = (gl_FragCoord.xy - .5 * uViewport) / uViewport.y;
  vec3 bg = mix(vec3(.968, .951, .908), vec3(.912, .884, .822), smoothstep(.15, 1., length(q)));
  bg *= .985 + .03 * (noise(q * 4.3) * .6 + noise(q * 11.7 + 3.) * .4);

  // the tissue's soft shadow on it
  float shade = max(texture(tF, vUv + (ey - ex) * 1.2).r, .7 * texture(tF, vUv + (ey - ex) * 3.).r);
  vec3 col = bg * (1. - .06 * uHalo * smoothstep(.03, THR * 1.6, shade) * (1. - inD));

  // tissue behind, or tissue that is not meant: a pale film with a faint rim
  vec3 dye = mix(vec3(.74, .70, .65), pig, .5);
  float thD = 1. - exp(-max(F.r - THR, 0.) * .8);
  vec3 back = bg * mix(vec3(1.), dye, (.13 + .2 * thD) * film);
  float wD = clamp(.05 / lD, 1.2 * uRatio, 3.5 * uRatio);
  float rimD = 1. - smoothstep(.35 * wD, wD, sdD);
  back = mix(back, bg * mix(vec3(1.), dye, .6), rimD * (.2 + .5 * film));
  col = mix(col, back, inD);

  // tissue in front: stained, the deeper the darker
  float thH = 1. - exp(-max(F.g - THR, 0.) * 1.1);
  vec3 front = bg * mix(vec3(1.), pig, clamp((.36 + .3 * thH) * uGlow, 0., 1.));
  // wet surface: it bulges at the rim and lies flat inside
  vec2 slope = gH / lH * exp(-max(F.g - THR, 0.) * 3.2) * min(lH * 400., 1.);
  vec3 n = normalize(vec3(-slope * 1.15, 1.));
  float diffuse = dot(n, vec3(-.45, .6, .66));
  float gloss = pow(max(dot(n, vec3(-.248, .331, .911)), 0.), 60.);
  front *= .93 + .2 * (diffuse - .66);
  // where two cells have fused, the field keeps a furrow: the wall between them
  float lap = (Fl.g + Fr.g + Fd.g + Fu.g - 4. * F.g) * uField * uField;
  float furrow = smoothstep(1.5, 7., lap * F.g / (lH * lH + 1e-7)) * smoothstep(THR * 1.15, THR * 1.9, F.g) * smoothstep(.1, .035, lH);
  front = mix(front, bg * mix(vec3(1.), pig, .9) * .86, furrow * .3);
  // the membrane
  // (on cells only a few pixels wide it is thin, or it would be all there is)
  float tiny = smoothstep(.07, .22, lH * uRatio);
  float wH = clamp(.06 / lH, mix(1.35, .9, tiny) * uRatio, 4.5 * uRatio);
  float rimH = 1. - smoothstep(.4 * wH, wH, sdH);
  front = mix(front, bg * mix(vec3(1.), pig, .96) * .72, rimH * mix(.92, .6, tiny));
  front += gloss * .22 * uHalo * (1. - rimH) * vec3(1., .99, .96);
  col = mix(col, front, inH);

  // veins too thin to be tissue: a line of stain
  float ink = smoothstep(.02, .5, F.a);
  col = mix(col, col * mix(vec3(1.), pig, .8) * .92, ink * (.7 - .25 * inH));

  col = (col - .55) * 1.06 + .55;
  col *= 1. - .16 * dot(q, q);
  col += (hash(gl_FragCoord.xy + fract(uTime) * 91.) - .5) * .014;
  oColor = vec4(col, 1.);
}
`

const NUCLEUS_VERTEX = /* glsl */ `
${LAW_COMMON}
attribute vec2 aCorner;
attribute float aSize;
attribute float aDim;
varying vec2 vQ;   // device pixels from the centre
varying vec4 vN;   // nucleus radius, stain, ring radius (0: none), darkness
varying vec3 vSpot;
varying float vDetail;

void main() {
  vec4 mv = modelViewMatrix * vec4(place(), 1.);
  float z = -mv.z;
  gl_Position = projectionMatrix * mv;

  float size = pow(aSize, uSizeContrast) * uSize;
  float pulse = 1. + uPulse * sin(uTime * 1.3 + aSeed * 40.) * step(.01, uDrift);
  float swell = pulse * (.75 + .25 * min(aDim, 1.6));
  float hi = step(1., aDim);
  float chosen = step(1.3, aDim) * uSelected;
  float scale = uPx / max(z, 1.);
  float r = BODY * ${f(NUCLEUS)} * size * swell * scale;
  float cell = cellRadius(size, uFlat) * swell * scale;
  float least = 1.15 * uRatio;
  float drawn = max(r, least);

  // the hierarchy: heavy laws have dark nuclei, light ones pale ones
  float weight = smoothstep(2.4, 10., size);
  float depth = mix(.3, 1., nearness(z));
  float meant = mix(depth, mix(.12 + .9 * aDim, 1., hi), uSelected);
  float stain = born(aYear) * meant * clamp(r / drawn, .5, 1.);
  stain *= inView(z) * (1. - smoothstep(.3, .6, cell / ISO / uViewport.y));

  // the selected law wears a second skin around its cell
  float ring = chosen * cell * 1.16;
  float quad = max(drawn, ring + 2. * uRatio) + 1.5;
  vN = vec4(drawn, stain, ring, mix(mix(.92, .66, weight), .8, chosen)); // the selected one a little lighter: its name stands on it
  vDetail = smoothstep(4., 10., r / uRatio);
  vSpot = vec3(vec2(cos(aSeed * 50.), sin(aSeed * 50.)) * drawn * .32, mix(.8, .95, weight));
  vQ = aCorner * quad;
  vColor = tint(pigment(aColor));
  gl_Position.xy += aCorner * quad * 2. / uViewport * gl_Position.w;
  if (z < 1. || stain < .01) gl_Position = vec4(2., 2., 2., 1.);
}
`

const NUCLEUS_FRAGMENT = /* glsl */ `
uniform float uRatio;
varying vec3 vColor;
varying vec2 vQ;
varying vec4 vN;
varying vec3 vSpot;
varying float vDetail;

void main() {
  float d = length(vQ);
  float r = vN.x;
  float disc = 1. - smoothstep(r - .75, r + .75, d);
  // seen large: a paler inside, a dark envelope, an off-centre nucleolus
  float envelope = smoothstep(r * .7, r * .93, d);
  float spot = 1. - smoothstep(r * .16, r * .22 + 1., length(vQ - vSpot.xy));
  float body = mix(1., 1. - .2 * max(envelope, spot), vDetail);
  float a = disc * vN.y;
  float w = 1.1 * uRatio;
  float ring = vN.z > 0. ? (1. - smoothstep(w * .5, w * 1.2, abs(d - vN.z))) * .85 : 0.;
  // the plate's light through a dense stain: darker than any tissue of its colour
  vec3 stain = vec3(.96, .94, .9) * mix(vec3(1.), vColor, vSpot.z) * vN.w * body;
  // only ever darkens what is there: nuclei on top of each other stay what
  // they are in any order, and stained tissue hides the pale ones behind it
  gl_FragColor = vec4(mix(vec3(1.), stain, clamp(max(a, ring), 0., 1.)), 1.);
}
`

export const create: LookFactory = (host) => {
  const { renderer, camera, data } = host
  if (!renderer.extensions.has('EXT_color_buffer_float') && !renderer.extensions.has('EXT_color_buffer_half_float')) {
    throw new Error('Gewebe needs half-float render targets, which this device does not offer')
  }

  // two half-float layers, added up; no depth buffer
  const field = new THREE.WebGLRenderTarget(1, 1, {
    count: 2,
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
    stencilBuffer: false,
    generateMipmaps: false,
  })

  const uniforms = {
    ...host.uniforms,
    uField: { value: 1 },
    uRatio: { value: 1 },
    uTexel: { value: new THREE.Vector2(1, 1) },
    tC: { value: field.textures[0] },
    tF: { value: field.textures[1] },
  }

  // ── geometry ───────────────────────────────────────────────────────────────
  const quad = quadShape()
  const strip = stripShape(SEGMENTS)
  // the strip's two coordinates under a name three.js declares anyway — see VEIN_VERTEX
  const along = strip.getAttribute('aAlong')
  const side = strip.getAttribute('aSide')
  strip.setAttribute('uv', new THREE.BufferAttribute(Float32Array.from({ length: along.count * 2 }, (_, i) => (i % 2 ? side : along).getX(i >> 1)), 2))
  strip.deleteAttribute('aAlong')
  strip.deleteAttribute('aSide')
  const laws = lawInstances(quad, host)
  const veins = referenceInstances(strip, host)

  // per reference: how long it is in the cloud and on the flat map, and how
  // fine its vein is — a law with hundreds of references has capillaries,
  // one with three has tubes. Packed, because a vertex has sixteen attributes
  // at most: both sizes share one number, the far end's seed rides with its colour.
  const { edgePairs, pos, flat, spores, size, seed, color } = data
  const m = edgePairs.length / 2
  const edge = new Float32Array(m * 4)
  const target = new Float32Array(m * 4)
  const fine = (i: number) =>
    Math.min(1, Math.max(0.2, 1.6 * (spores[i].cites.length + spores[i].citedBy.length) ** -0.3))
  const steps = (x: number) => Math.floor(Math.min(x, 31.9) * 32)
  for (let k = 0; k < m; k++) {
    const s = edgePairs[k * 2]
    const t = edgePairs[k * 2 + 1]
    edge[k * 4] = Math.hypot(pos[s * 3] - pos[t * 3], pos[s * 3 + 1] - pos[t * 3 + 1], pos[s * 3 + 2] - pos[t * 3 + 2])
    edge[k * 4 + 1] = Math.hypot(flat[s * 4] - flat[t * 4], flat[s * 4 + 1] - flat[t * 4 + 1])
    edge[k * 4 + 2] = Math.floor(fine(s) * 255) + fine(t) * 0.99
    edge[k * 4 + 3] = steps(size[s]) + steps(size[t]) / 1024
    target.set(color.subarray(t * 3, t * 3 + 3), k * 4)
    target[k * 4 + 3] = seed[t]
  }
  veins.geometry.setAttribute('aEdge', new THREE.InstancedBufferAttribute(edge, 4))
  veins.geometry.setAttribute('aTarget', new THREE.InstancedBufferAttribute(target, 4))
  for (const packed of ['aSizes', 'aOtherSeed', 'aOtherColor']) veins.geometry.deleteAttribute(packed)

  // ── materials ──────────────────────────────────────────────────────────────
  const added = {
    uniforms,
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
  } as const
  const cellMaterial = new THREE.ShaderMaterial({ ...added, vertexShader: CELL_VERTEX, fragmentShader: CELL_FRAGMENT })
  const veinMaterial = new THREE.ShaderMaterial({ ...added, vertexShader: VEIN_VERTEX, fragmentShader: VEIN_FRAGMENT })
  const plateMaterial = new THREE.ShaderMaterial({
    uniforms,
    glslVersion: THREE.GLSL3,
    depthTest: false,
    depthWrite: false,
    vertexShader: PLATE_VERTEX,
    fragmentShader: PLATE_FRAGMENT,
  })
  const nucleusMaterial = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendEquation: THREE.MinEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    vertexShader: NUCLEUS_VERTEX,
    fragmentShader: NUCLEUS_FRAGMENT,
  })

  // ── the three steps ────────────────────────────────────────────────────────
  const fieldScene = new THREE.Scene()
  fieldScene.add(new THREE.Mesh(veins.geometry, veinMaterial), new THREE.Mesh(laws.geometry, cellMaterial))

  const screen = new THREE.BufferGeometry()
  screen.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3))
  const plate = new THREE.Mesh(screen, plateMaterial)
  plate.frustumCulled = false
  const plateScene = new THREE.Scene()
  plateScene.add(plate)

  const nucleusScene = new THREE.Scene()
  nucleusScene.add(new THREE.Mesh(laws.geometry, nucleusMaterial))

  return {
    theme: 'light',
    render() {
      renderer.setRenderTarget(field)
      renderer.autoClear = true
      renderer.setClearColor(0x000000, 0)
      renderer.render(fieldScene, camera)

      renderer.setRenderTarget(null)
      renderer.autoClear = false
      renderer.render(plateScene, camera)
      renderer.render(nucleusScene, camera)
      renderer.autoClear = true
    },
    resize(width, height, ratio) {
      const w = width * ratio
      const h = height * ratio
      // one field texel per CSS pixel, fewer on very large canvases
      const scale = Math.min(ratio >= 1.5 ? 0.5 : 1, Math.sqrt(MAX_FIELD_TEXELS / (w * h)))
      const fw = Math.max(1, Math.round(w * scale))
      const fh = Math.max(1, Math.round(h * scale))
      field.setSize(fw, fh)
      uniforms.uField.value = fh / h
      uniforms.uRatio.value = ratio
      uniforms.uTexel.value.set(1 / fw, 1 / fh)
    },
    selectionChanged() {
      laws.dim.needsUpdate = true
      veins.lit.needsUpdate = true
    },
    dispose() {
      field.dispose()
      laws.geometry.dispose()
      veins.geometry.dispose()
      screen.dispose()
      quad.dispose()
      strip.dispose()
      for (const material of [cellMaterial, veinMaterial, plateMaterial, nucleusMaterial]) material.dispose()
    },
  }
}
