// A tap (not a drag) picks the nearest spore under the finger.

import type * as THREE from 'three'
import type { Placement } from './placement'

/** The state of the picture at the moment of the tap. */
export interface PickView {
  count: number
  camera: THREE.Camera
  width: number
  height: number
  /** CSS pixels per world unit at distance 1. */
  pxPerUnit: number
  selected: number
  visible: (index: number) => boolean
  dimmed: (index: number) => boolean
}

/** Index of the spore drawn nearest to (x, y) in CSS pixels, or -1. */
export function nearestSpore(x: number, y: number, view: PickView, placement: Placement, tmp: THREE.Vector3): number {
  let best = -1
  let bestScore = Infinity
  for (let i = 0; i < view.count; i++) {
    if (!view.visible(i)) continue
    const p = placement.drifting(i, tmp)
    const distance = p.distanceTo(view.camera.position)
    p.project(view.camera)
    if (p.z > 1) continue
    const sx = (p.x * 0.5 + 0.5) * view.width
    const sy = (-p.y * 0.5 + 0.5) * view.height
    const off = Math.hypot(sx - x, sy - y)
    const radius = placement.screenRadius(i, distance, view.pxPerUnit)
    if (off > radius + 14) continue
    // prefer what is highlighted while something is selected
    const score = off - radius * 0.6 + (view.selected >= 0 && view.dimmed(i) ? 12 : 0)
    if (score < bestScore) {
      bestScore = score
      best = i
    }
  }
  return best
}

/**
 * Calls `onTap` with the tap's place on the canvas, or with null for a right
 * click (which lets go of the selection; a right drag still pans). `ready`
 * says whether taps count yet.
 */
export function bindTaps(
  canvas: HTMLCanvasElement,
  ready: () => boolean,
  onTap: (at: { x: number; y: number } | null) => void,
): void {
  let down: { x: number; y: number; t: number } | null = null
  canvas.addEventListener('pointerdown', (ev) => {
    down = { x: ev.clientX, y: ev.clientY, t: performance.now() }
  })
  canvas.addEventListener('pointerup', (ev) => {
    if (!down || !ready()) return
    const moved = (ev.clientX - down.x) ** 2 + (ev.clientY - down.y) ** 2
    const held = performance.now() - down.t
    down = null
    if (moved > 49 || held > 500) return
    if (ev.button === 2) return onTap(null)
    const rect = canvas.getBoundingClientRect()
    onTap({ x: ev.clientX - rect.left, y: ev.clientY - rect.top })
  })
}
