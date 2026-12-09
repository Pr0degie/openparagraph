// GLSL for the spore cloud (ADR 012).
//
// Points and edge lines share one placement function, so a line's two ends move
// exactly with the spores they connect. `driftAt` in cloud.ts mirrors `drift`
// here for picking and labels — change one, change the other.

const COMMON = /* glsl */ `
uniform float uTime;   // seconds of drift; frozen while motion is off
uniform float uIntro;  // 0 → 1 while the spores fly in from the outside
uniform float uDrift;  // drift amplitude in world units; 0 = at rest
uniform float uYear;   // spores created after this year are hidden

attribute vec3 aStart;
attribute float aSeed;
attribute float aYear;
attribute vec3 aColor;

varying vec3 vColor;

vec3 drift(float s, float t) {
  return vec3(sin(t * .31 + s * 6.283), sin(t * .27 + s * 12.1 + 1.7), sin(t * .23 + s * 19.3 + 4.1))
    + .5 * vec3(sin(t * .11 + s * 31.), sin(t * .13 + s * 47.), sin(t * .09 + s * 71.));
}

vec3 place() {
  float e = clamp(uIntro * 1.5 - aSeed * .5, 0., 1.);
  e = e * e * (3. - 2. * e);
  return mix(aStart, position, e) + drift(aSeed, uTime) * uDrift;
}
`

export const POINT_VERTEX = /* glsl */ `
${COMMON}
uniform float uPx;       // world size → pixels at distance 1
attribute float aSize;
attribute float aDim;    // 1 = normal, <1 = dimmed, >1 = selected
varying float vDim;

void main() {
  vec4 mv = modelViewMatrix * vec4(place(), 1.);
  gl_Position = projectionMatrix * mv;
  float visible = step(aYear, uYear);
  float pulse = 1. + .07 * sin(uTime * 1.3 + aSeed * 40.) * step(.01, uDrift);
  float px = aSize * pulse * (.75 + .25 * min(aDim, 1.6)) * uPx / max(-mv.z, 1.);
  gl_PointSize = visible * clamp(px, 2., 180.);
  vColor = aColor;
  vDim = aDim;
}
`

export const POINT_FRAGMENT = /* glsl */ `
varying vec3 vColor;
varying float vDim;

void main() {
  float d = length(gl_PointCoord - .5) * 2.;
  if (d > 1.) discard;
  float core = smoothstep(.42, .12, d);
  float halo = exp(-d * d * 3.2) * .55;
  float a = (core * .6 + halo * .6) * (1. - smoothstep(.8, 1., d));
  gl_FragColor = vec4((vColor + core * .2) * a * min(vDim, 1.3), 1.);
}
`

export const LINE_VERTEX = /* glsl */ `
${COMMON}
uniform float uSelected; // 1 while a spore is selected
attribute float aLit;    // 1 on the edges of the selected spore
varying float vAlpha;

void main() {
  gl_Position = projectionMatrix * modelViewMatrix * vec4(place(), 1.);
  vColor = aColor;
  float rest = mix(.035, .008, uSelected);
  vAlpha = step(aYear, uYear) * uIntro * uIntro * uIntro * mix(rest, .6, aLit);
}
`

export const LINE_FRAGMENT = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;

void main() {
  gl_FragColor = vec4(vColor * vAlpha, 1.);
}
`
