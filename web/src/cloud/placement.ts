// Where a spore is, worked out on the CPU. The vertex shaders in shaders.ts
// place every spore on the GPU; labels, picking and the text window need the
// same position in JavaScript. This file mirrors `placeAt` and `drift` there —
// keep the two in step.

import type * as THREE from 'three'
import type { Tuning } from '../tuning'
import type { CloudData } from './spores'

interface PlacementUniforms {
  uTime: { value: number }
  uDrift: { value: number }
  uDepth: { value: number }
  uFlat: { value: number }
}

/** Mirror of `drift` in shaders.ts. */
function driftAt(seed: number, t: number, axis: 0 | 1 | 2): number {
  if (axis === 0) return Math.sin(t * 0.31 + seed * 6.283) + 0.5 * Math.sin(t * 0.11 + seed * 31)
  if (axis === 1) return Math.sin(t * 0.27 + seed * 12.1 + 1.7) + 0.5 * Math.sin(t * 0.13 + seed * 47)
  return Math.sin(t * 0.23 + seed * 19.3 + 4.1) + 0.5 * Math.sin(t * 0.09 + seed * 71)
}

export class Placement {
  constructor(
    private readonly data: CloudData,
    private readonly uniforms: PlacementUniforms,
    private readonly t: Tuning,
  ) {}

  /** Mirror of `placeAt` in shaders.ts after the fly-in, without the drift. */
  rest(i: number, out: THREE.Vector3): THREE.Vector3 {
    const { pos, home, flat } = this.data
    const pull = this.t.pull
    const spread = this.t.spread
    const flatten = this.uniforms.uFlat.value
    const x = pos[i * 3] + (home[i * 3] - pos[i * 3]) * pull
    const y = pos[i * 3 + 1] + (home[i * 3 + 1] - pos[i * 3 + 1]) * pull
    const fx = flat[i * 4] + (flat[i * 4 + 2] - flat[i * 4]) * pull
    const fy = flat[i * 4 + 1] + (flat[i * 4 + 3] - flat[i * 4 + 1]) * pull
    return out.set(
      (x + (fx - x) * flatten) * spread,
      (y + (fy - y) * flatten) * spread,
      (pos[i * 3 + 2] + (home[i * 3 + 2] - pos[i * 3 + 2]) * pull) * spread * this.uniforms.uDepth.value,
    )
  }

  /** Where the spore is drawn right now: its resting place plus the drift. */
  drifting(i: number, out: THREE.Vector3): THREE.Vector3 {
    const t = this.uniforms.uTime.value
    const d = this.uniforms.uDrift.value
    const s = this.data.seed[i]
    this.rest(i, out)
    out.x += driftAt(s, t, 0) * d
    out.y += driftAt(s, t, 1) * d
    out.z += driftAt(s, t, 2) * d * this.uniforms.uDepth.value
    return out
  }

  /** A spore's size in world units as the shader draws it (without pulse and selection). */
  drawnSize(i: number): number {
    return this.data.size[i] ** this.t.sizeContrast * this.t.size
  }

  /** Half the width a spore's light has on screen, in CSS pixels, seen from `distance`. */
  screenRadius(i: number, distance: number, pxPerUnit: number): number {
    return Math.min(120, (this.drawnSize(i) * pxPerUnit) / distance) * 0.5
  }
}
