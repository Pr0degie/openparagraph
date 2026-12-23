// Names next to the most-cited laws, plus one for the selected law. Plain DOM
// spans over the canvas, moved after every drawn frame.

import * as THREE from 'three'
import type { Tuning } from '../tuning'
import type { Placement } from './placement'

/** What the labels need to know about the frame that was just drawn. */
export interface LabelFrame {
  camera: THREE.Camera
  width: number
  height: number
  /** Camera distance of the current view relative to the 3D home view. */
  rangeScale: number
  selected: number
  /** False during the fly-in: nothing is labelled yet. */
  ready: boolean
  visible: (index: number) => boolean
  dimmed: (index: number) => boolean
}

export class Labels {
  private readonly els: HTMLSpanElement[] = [] // one per entry of `order`, made on demand
  private readonly selectedEl: HTMLSpanElement
  private placed: number[] = []
  private readonly tmp = new THREE.Vector3()

  /** `order`: spore indices, most-cited first. */
  constructor(
    private readonly layer: HTMLElement,
    private readonly order: number[],
    private readonly name: (index: number) => string,
    private readonly placement: Placement,
    private readonly t: Tuning,
  ) {
    this.selectedEl = this.make('')
    this.selectedEl.className = 'selected'
  }

  /** How many of the most-cited laws carry a name. */
  setCount(count: number): void {
    while (this.els.length < Math.min(count, this.order.length)) {
      this.els.push(this.make(this.name(this.order[this.els.length])))
    }
    this.els.forEach((el, k) => { if (k >= count) el.style.opacity = '0' })
  }

  setFontSize(px: number): void {
    this.layer.style.fontSize = `${px}px`
  }

  /** The name shown at the selected law; null hides it. */
  setSelected(text: string | null): void {
    if (text === null) this.selectedEl.style.opacity = '0'
    else this.selectedEl.textContent = text
  }

  /** Put every label where its law was just drawn. */
  update(frame: LabelFrame): void {
    this.placed = []
    if (frame.selected >= 0) this.place(this.selectedEl, frame.selected, true, frame)
    const shown = Math.min(this.t.labelCount, this.els.length)
    for (let k = 0; k < shown; k++) this.place(this.els[k], this.order[k], false, frame)
  }

  private make(text: string): HTMLSpanElement {
    const el = document.createElement('span')
    el.textContent = text
    this.layer.appendChild(el)
    return el
  }

  private place(el: HTMLSpanElement, index: number, force: boolean, frame: LabelFrame): void {
    if (!frame.visible(index) || !frame.ready) {
      el.style.opacity = '0'
      return
    }
    const p = this.placement.drifting(index, this.tmp)
    const distance = p.distanceTo(frame.camera.position)
    p.project(frame.camera)
    if (p.z > 1 || Math.abs(p.x) > 1.1 || Math.abs(p.y) > 1.1) {
      el.style.opacity = '0'
      return
    }
    const dimmed = frame.selected >= 0 && frame.dimmed(index)
    // full strength up to half the range, gone at the full range; the range
    // grows with the view, because the flat map is seen from further away
    const range = this.t.labelRange * frame.rangeScale
    const near = Math.max(0, Math.min(1, (range - distance) / (range / 2)))
    const opacity = force ? 1 : near * this.t.labelOpacity * (dimmed ? 0.15 : 1)
    const em = this.t.labelSize / 11 // the estimates below were made for 11px type
    const x = (p.x * 0.5 + 0.5) * frame.width + 8
    const y = (-p.y * 0.5 + 0.5) * frame.height - 7 * em
    const w = (el.textContent?.length ?? 0) * 6.8 * em + 6
    if (!force) {
      // labels are placed most-cited first; later ones yield on overlap
      for (let b = 0; b < this.placed.length; b += 3) {
        if (x < this.placed[b] + this.placed[b + 2] && x + w > this.placed[b] && Math.abs(y - this.placed[b + 1]) < 14 * em) {
          el.style.opacity = '0'
          return
        }
      }
    }
    if (opacity > 0.05) this.placed.push(x, y, w)
    el.style.opacity = String(opacity)
    el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`
  }
}
