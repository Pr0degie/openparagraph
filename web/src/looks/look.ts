// A look is one way of drawing the cloud (ADR 017): lights, mycelium, cells
// under a microscope, tissue. The cloud itself — which laws, where they are,
// camera, selection, sliders, labels, picking — stays in cloud.ts and is the
// same for every look. A look only decides what a law and a reference look
// like, and owns everything it needs for that: geometry, materials, render
// targets, passes.
//
// What every look must keep to:
// - Place laws with `place()` / `placeAt()` from COMMON in shaders.ts and
//   nothing else. Labels, picking and the text window compute the same place
//   on the CPU (cloud/placement.ts); a look with its own idea of where a law
//   sits breaks all three.
// - Transient state arrives through the shared uniforms and the two arrays
//   `dim` and `lit` — never rebuild geometry for it.
// - All motion hangs on `uTime` (and `uDrift`). While motion is off the cloud
//   draws no frames at rest, so a look must not need any.

import type * as THREE from 'three'
import type { Tuning } from '../tuning'
import type { CloudData } from '../cloud/spores'

type Num = { value: number }

/** The uniforms cloud.ts keeps up to date. A look spreads them into its own
 *  materials (`{ ...host.uniforms, uMine: … }`), so one object per value is
 *  shared by every shader. */
export interface SharedUniforms {
  [name: string]: THREE.IUniform
  uTime: Num // seconds of drift; frozen while motion is off
  uIntro: Num // 0 → 1 while the laws fly in
  uDrift: Num // drift amplitude in world units; 0 = at rest
  uYear: Num // laws created after this year are hidden
  uPull: Num
  uSpread: Num
  uDepth: Num // 1 = full 3D, 0 = flat
  uFlat: Num // 0 = 3D layout, 1 = flat map
  uPx: Num // world size → device pixels at distance 1
  uViewport: { value: THREE.Vector2 } // device pixels
  uFocus: Num // distance from the camera to the point it orbits — what the viewer looks at
  uSelected: Num // 1 while a law is selected
  // the sliders (tuning.ts); `defaults` in the host has their shipped values
  uSize: Num
  uSizeContrast: Num
  uGlow: Num
  uHalo: Num
  uPulse: Num
  uSaturation: Num
  uLineWidth: Num // device pixels
  uLine: Num
  uLit: Num
  uFog: Num
}

export interface LookHost {
  readonly renderer: THREE.WebGLRenderer
  readonly camera: THREE.PerspectiveCamera
  readonly data: CloudData
  readonly uniforms: SharedUniforms
  /** Per law: 1 = normal, below 1 = dimmed, above 1 = the selected one. */
  readonly dim: Float32Array
  /** Per reference (same order as `data.edgePairs`): 1 while it touches the selected law. */
  readonly lit: Float32Array
  /** The sliders' shipped values, to read a slider as "x times the default". */
  readonly defaults: Tuning
}

export interface Look {
  /** Which page chrome fits this look: light text on dark, or dark text on light. */
  readonly theme: 'dark' | 'light'
  /** Draw one frame onto the canvas. Must not rely on renderer state left by another look. */
  render(): void
  /** Canvas size in CSS pixels and device pixels per CSS pixel. Called once right after creation. */
  resize(width: number, height: number, ratio: number): void
  /** `dim` / `lit` changed: upload them. */
  selectionChanged(): void
  /** Free everything the look made (geometry, materials, render targets). */
  dispose(): void
  /** Optional: become a sibling look in place (light ↔ ball) instead of being rebuilt. */
  morph?(name: string): boolean
}

export type LookFactory = (host: LookHost) => Look
