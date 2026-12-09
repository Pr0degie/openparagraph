// The spore cloud renderer (ADR 012): every law is one glowing point, every
// explicit reference one faint line. Positions, colours and sizes come from the
// pipeline; this file only draws them and keeps them gently moving.

import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { GraphEdge, GraphNode } from './types'
import { LINE_FRAGMENT, LINE_VERTEX, POINT_FRAGMENT, POINT_VERTEX } from './shaders'

export const YEAR_MIN = 1870

const CLOUD_RADIUS = 100 // layout is rescaled so its RMS radius is this
const INTRO_SECONDS = 4.5
const DRIFT_AMPLITUDE = 2.4
const LABEL_COUNT = 22
const AUTO_MIN_FPS = 28 // below this, "auto" motion switches the drift off

export type MotionMode = 'auto' | 'on' | 'off'

export interface Spore {
  node: GraphNode
  year: number
  citedBy: number[] // indices of laws that reference this one
  cites: number[] // indices of laws this one references
}

const fract = (x: number) => x - Math.floor(x)

/** Mirror of `drift` in shaders.ts — keep the two in step. */
function driftAt(seed: number, t: number, axis: 0 | 1 | 2): number {
  if (axis === 0) return Math.sin(t * 0.31 + seed * 6.283) + 0.5 * Math.sin(t * 0.11 + seed * 31)
  if (axis === 1) return Math.sin(t * 0.27 + seed * 12.1 + 1.7) + 0.5 * Math.sin(t * 0.13 + seed * 47)
  return Math.sin(t * 0.23 + seed * 19.3 + 4.1) + 0.5 * Math.sin(t * 0.09 + seed * 71)
}

/** Hex → raw sRGB components. THREE.Color would convert to linear, which our
 *  shaders (no colour-space pass) would then show too dark. */
function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex ?? '')
  const v = m ? parseInt(m[1], 16) : 0x668899
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255]
}

export class Cloud {
  readonly spores: Spore[]
  readonly yearMax: number
  selected = -1

  /** Called when the user taps a spore (index) or empty space (-1). */
  onPick: (index: number) => void = () => {}
  /** Called whenever the effective motion state or the frame rate changes. */
  onStatus: (motionOn: boolean, fps: number | null) => void = () => {}

  private readonly n: number
  private readonly renderer: THREE.WebGLRenderer
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.PerspectiveCamera(55, 1, 1, 3000)
  private readonly controls: OrbitControls
  private readonly uniforms = {
    uTime: { value: 0 },
    uIntro: { value: 0 },
    uDrift: { value: 0 },
    uYear: { value: 9999 },
    uPx: { value: 1 },
    uSelected: { value: 0 },
  }

  private readonly pos: Float32Array
  private readonly seed: Float32Array
  private readonly size: Float32Array
  private readonly year: Float32Array
  private readonly dim: Float32Array
  private readonly lit: Float32Array
  private readonly edgePairs: Uint32Array
  private readonly pointGeo: THREE.BufferGeometry
  private readonly lineGeo: THREE.BufferGeometry

  private readonly labelIds: number[]
  private readonly labelEls: HTMLSpanElement[]
  private readonly selectedLabel: HTMLSpanElement
  private placed: number[] = []

  private width = 1
  private height = 1
  private dirty = true
  private motionMode: MotionMode = 'auto'
  private motionOn: boolean
  private autoVerdict: boolean | null = null
  private readonly reducedMotion: boolean
  private fly: null | {
    t0: number
    fromTarget: THREE.Vector3
    toTarget: THREE.Vector3
    fromCam: THREE.Vector3
    toCam: THREE.Vector3
  } = null
  private readonly tmp = new THREE.Vector3()

  constructor(
    private readonly canvas: HTMLCanvasElement,
    labelLayer: HTMLElement,
    nodes: GraphNode[],
    edges: GraphEdge[],
  ) {
    const n = (this.n = nodes.length)
    this.reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    this.motionOn = !this.reducedMotion
    this.uniforms.uIntro.value = this.reducedMotion ? 1 : 0

    // ── graph structure: explicit references only ────────────────────────────
    const indexOf = new Map(nodes.map((node, i) => [node.id, i]))
    this.spores = nodes.map((node) => ({
      node,
      year: Number((node.created_at ?? '').slice(0, 4)) || 0,
      citedBy: [],
      cites: [],
    }))
    const pairs: number[] = []
    for (const edge of edges) {
      if (edge.type !== 'explicit') continue
      const s = indexOf.get(edge.source)
      const t = indexOf.get(edge.target)
      if (s === undefined || t === undefined || s === t) continue // e.g. future EU targets
      this.spores[s].cites.push(t)
      this.spores[t].citedBy.push(s)
      pairs.push(s, t)
    }
    this.edgePairs = Uint32Array.from(pairs)
    const m = pairs.length / 2
    this.yearMax = Math.max(new Date().getFullYear(), ...this.spores.map((s) => s.year))

    // ── positions: centre on the well-cited core, rescale to a fixed radius ──
    const pos = (this.pos = new Float32Array(n * 3))
    let cx = 0, cy = 0, cz = 0, wSum = 0
    nodes.forEach((node, i) => {
      const w = 1 + this.spores[i].citedBy.length
      cx += node.x * w; cy += node.y * w; cz += (node.z ?? 0) * w; wSum += w
    })
    cx /= wSum || 1; cy /= wSum || 1; cz /= wSum || 1
    let r2 = 0
    nodes.forEach((node, i) => {
      pos[i * 3] = node.x - cx
      pos[i * 3 + 1] = node.y - cy
      pos[i * 3 + 2] = (node.z ?? 0) - cz
      r2 += pos[i * 3] ** 2 + pos[i * 3 + 1] ** 2 + pos[i * 3 + 2] ** 2
    })
    const scale = CLOUD_RADIUS / (Math.sqrt(r2 / Math.max(n, 1)) || 1)
    for (let i = 0; i < pos.length; i++) pos[i] *= scale

    // ── per-spore attributes ─────────────────────────────────────────────────
    const start = new Float32Array(n * 3)
    const color = new Float32Array(n * 3)
    this.seed = new Float32Array(n)
    this.size = new Float32Array(n)
    this.year = new Float32Array(n)
    this.dim = new Float32Array(n).fill(1)
    for (let i = 0; i < n; i++) {
      const s = (this.seed[i] = fract(Math.sin(i * 12.9898) * 43758.5453))
      // start somewhere on a shell far outside the cloud
      const a = fract(s * 91.7) * 6.283
      const u = fract(s * 37.3) * 2 - 1
      const q = Math.sqrt(1 - u * u)
      const R = 220 + fract(s * 57.1) * 160
      start.set([R * q * Math.cos(a), R * u, R * q * Math.sin(a)], i * 3)
      this.size[i] = 1 + nodes[i].size * 0.65
      this.year[i] = Math.max(this.spores[i].year, YEAR_MIN)
      color.set(hexToRgb(nodes[i].color), i * 3)
    }

    const lPos = new Float32Array(m * 6)
    const lStart = new Float32Array(m * 6)
    const lColor = new Float32Array(m * 6)
    const lSeed = new Float32Array(m * 2)
    const lYear = new Float32Array(m * 2)
    this.lit = new Float32Array(m * 2)
    for (let k = 0; k < m; k++) {
      const ends = [pairs[k * 2], pairs[k * 2 + 1]]
      ends.forEach((v, e) => {
        const o = k * 6 + e * 3
        lPos.set(pos.subarray(v * 3, v * 3 + 3), o)
        lStart.set(start.subarray(v * 3, v * 3 + 3), o)
        lColor.set(color.subarray(v * 3, v * 3 + 3), o)
        lSeed[k * 2 + e] = this.seed[v]
        // an edge exists once both of its laws do
        lYear[k * 2 + e] = Math.max(this.year[ends[0]], this.year[ends[1]])
      })
    }

    const geometry = (attrs: Record<string, [Float32Array, number]>) => {
      const g = new THREE.BufferGeometry()
      for (const [name, [array, itemSize]] of Object.entries(attrs)) {
        g.setAttribute(name, new THREE.BufferAttribute(array, itemSize))
      }
      // spores move in the shader, so three's own culling would be wrong
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4)
      return g
    }
    const material = (vertexShader: string, fragmentShader: string) =>
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader,
        fragmentShader,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: THREE.AdditiveBlending,
      })

    this.pointGeo = geometry({
      position: [pos, 3], aStart: [start, 3], aSeed: [this.seed, 1], aSize: [this.size, 1],
      aColor: [color, 3], aYear: [this.year, 1], aDim: [this.dim, 1],
    })
    this.lineGeo = geometry({
      position: [lPos, 3], aStart: [lStart, 3], aSeed: [lSeed, 1],
      aColor: [lColor, 3], aYear: [lYear, 1], aLit: [this.lit, 1],
    })
    this.scene.add(new THREE.LineSegments(this.lineGeo, material(LINE_VERTEX, LINE_FRAGMENT)))
    this.scene.add(new THREE.Points(this.pointGeo, material(POINT_VERTEX, POINT_FRAGMENT)))

    // ── renderer, camera, controls ───────────────────────────────────────────
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' })
    this.renderer.setClearColor(0x060a0c, 1)
    this.camera.position.set(0, 40, 340)
    this.controls = new OrbitControls(this.camera, canvas)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.08
    this.controls.rotateSpeed = 0.5
    this.controls.zoomSpeed = 0.7
    this.controls.minDistance = 6
    this.controls.maxDistance = 800
    this.controls.autoRotateSpeed = 0.35
    this.controls.addEventListener('change', () => (this.dirty = true))

    // ── labels for the most-cited laws ───────────────────────────────────────
    const byCitations = this.spores.map((_, i) => i)
      .sort((a, b) => this.spores[b].citedBy.length - this.spores[a].citedBy.length)
    this.labelIds = byCitations.slice(0, LABEL_COUNT)
    const makeLabel = (text: string) => {
      const el = document.createElement('span')
      el.textContent = text
      labelLayer.appendChild(el)
      return el
    }
    this.labelEls = this.labelIds.map((i) => makeLabel(this.name(i)))
    this.selectedLabel = makeLabel('')
    this.selectedLabel.className = 'selected'

    this.uniforms.uYear.value = this.yearMax
    this.uniforms.uDrift.value = this.motionOn ? DRIFT_AMPLITUDE : 0
    this.bindPicking()
    window.addEventListener('resize', () => this.resize())
    this.resize()
    this.startLoop()
  }

  name(i: number): string {
    return this.spores[i].node.jurabk ?? this.spores[i].node.id
  }

  // ── public controls ────────────────────────────────────────────────────────

  select(index: number, flyTo = false): void {
    this.selected = index
    this.applyViewOffset()
    if (index < 0) {
      this.dim.fill(1)
      this.lit.fill(0)
      this.uniforms.uSelected.value = 0
      this.selectedLabel.style.opacity = '0'
    } else {
      const spore = this.spores[index]
      this.dim.fill(0.13)
      for (const j of spore.citedBy) this.dim[j] = 1
      for (const j of spore.cites) this.dim[j] = 1
      this.dim[index] = 1.6
      for (let k = 0; k < this.edgePairs.length / 2; k++) {
        const on = this.edgePairs[k * 2] === index || this.edgePairs[k * 2 + 1] === index ? 1 : 0
        this.lit[k * 2] = this.lit[k * 2 + 1] = on
      }
      this.uniforms.uSelected.value = 1
      this.selectedLabel.textContent = this.name(index)
      if (flyTo) this.flyTo(index)
    }
    this.pointGeo.attributes.aDim.needsUpdate = true
    this.lineGeo.attributes.aLit.needsUpdate = true
    this.dirty = true
  }

  setYear(year: number): void {
    this.uniforms.uYear.value = year
    this.dirty = true
  }

  /** Number of laws that exist in `year`. */
  countUpTo(year: number): number {
    let count = 0
    for (let i = 0; i < this.n; i++) if (this.year[i] <= year) count++
    return count
  }

  isVisible(index: number): boolean {
    return this.year[index] <= this.uniforms.uYear.value
  }

  cycleMotion(): MotionMode {
    this.motionMode = this.motionMode === 'auto' ? 'on' : this.motionMode === 'on' ? 'off' : 'auto'
    this.applyMotion()
    return this.motionMode
  }

  get mode(): MotionMode {
    return this.motionMode
  }

  // ── internals ──────────────────────────────────────────────────────────────

  /** "auto" keeps the drift unless the device proved too slow or asks for less motion. */
  private applyMotion(): void {
    this.motionOn =
      this.motionMode === 'on' ||
      (this.motionMode === 'auto' && !this.reducedMotion && this.autoVerdict !== false)
    this.uniforms.uDrift.value = this.motionOn ? DRIFT_AMPLITUDE : 0
    this.dirty = true
    this.onStatus(this.motionOn, null)
  }

  private sporePosition(i: number, out: THREE.Vector3): THREE.Vector3 {
    const t = this.uniforms.uTime.value
    const d = this.uniforms.uDrift.value
    const s = this.seed[i]
    return out.set(
      this.pos[i * 3] + driftAt(s, t, 0) * d,
      this.pos[i * 3 + 1] + driftAt(s, t, 1) * d,
      this.pos[i * 3 + 2] + driftAt(s, t, 2) * d,
    )
  }

  /** On narrow screens the info card covers the lower part: shift the picture up. */
  private applyViewOffset(): void {
    if (this.selected >= 0 && this.width < 700) {
      this.camera.setViewOffset(this.width, this.height, 0, Math.round(this.height * 0.2), this.width, this.height)
    } else {
      this.camera.clearViewOffset()
    }
  }

  private resize(): void {
    this.width = this.canvas.clientWidth || 1
    this.height = this.canvas.clientHeight || 1
    const ratio = Math.min(window.devicePixelRatio || 1, 2)
    this.renderer.setPixelRatio(ratio)
    this.renderer.setSize(this.width, this.height, false)
    this.camera.aspect = this.width / this.height
    this.applyViewOffset()
    this.camera.updateProjectionMatrix()
    this.uniforms.uPx.value = this.height * ratio * 0.9
    this.dirty = true
  }

  private flyTo(index: number): void {
    const to = new THREE.Vector3(this.pos[index * 3], this.pos[index * 3 + 1], this.pos[index * 3 + 2])
    const direction = this.camera.position.clone().sub(this.controls.target).normalize()
    const distance = Math.max(38, this.size[index] * 4.5)
    this.fly = {
      t0: performance.now(),
      fromTarget: this.controls.target.clone(),
      toTarget: to,
      fromCam: this.camera.position.clone(),
      toCam: to.clone().add(direction.multiplyScalar(distance)),
    }
  }

  /** A tap (not a drag) picks the nearest spore under the finger. */
  private bindPicking(): void {
    let down: { x: number; y: number; t: number } | null = null
    this.canvas.addEventListener('pointerdown', (ev) => {
      down = { x: ev.clientX, y: ev.clientY, t: performance.now() }
    })
    this.canvas.addEventListener('pointerup', (ev) => {
      if (!down || this.uniforms.uIntro.value < 1) return
      const moved = (ev.clientX - down.x) ** 2 + (ev.clientY - down.y) ** 2
      const held = performance.now() - down.t
      down = null
      if (moved > 49 || held > 500) return

      const rect = this.canvas.getBoundingClientRect()
      const mx = ev.clientX - rect.left
      const my = ev.clientY - rect.top
      const pxPerUnit = this.uniforms.uPx.value / this.renderer.getPixelRatio()
      let best = -1
      let bestScore = Infinity
      for (let i = 0; i < this.n; i++) {
        if (!this.isVisible(i)) continue
        const p = this.sporePosition(i, this.tmp)
        const distance = p.distanceTo(this.camera.position)
        p.project(this.camera)
        if (p.z > 1) continue
        const sx = (p.x * 0.5 + 0.5) * this.width
        const sy = (-p.y * 0.5 + 0.5) * this.height
        const off = Math.hypot(sx - mx, sy - my)
        const radius = Math.min(90, (this.size[i] * pxPerUnit) / distance) * 0.5
        if (off > radius + 14) continue
        // prefer what is highlighted while something is selected
        const score = off - radius * 0.6 + (this.selected >= 0 && this.dim[i] < 1 ? 12 : 0)
        if (score < bestScore) {
          bestScore = score
          best = i
        }
      }
      this.onPick(best)
    })
  }

  private placeLabel(el: HTMLSpanElement, index: number, force: boolean): void {
    if (!this.isVisible(index) || this.uniforms.uIntro.value < 1) {
      el.style.opacity = '0'
      return
    }
    const p = this.sporePosition(index, this.tmp)
    const distance = p.distanceTo(this.camera.position)
    p.project(this.camera)
    if (p.z > 1 || Math.abs(p.x) > 1.1 || Math.abs(p.y) > 1.1) {
      el.style.opacity = '0'
      return
    }
    const dimmed = this.selected >= 0 && this.dim[index] < 1
    const opacity = force ? 1 : Math.max(0, Math.min(0.85, (520 - distance) / 260)) * (dimmed ? 0.15 : 1)
    const x = (p.x * 0.5 + 0.5) * this.width + 8
    const y = (-p.y * 0.5 + 0.5) * this.height - 7
    const w = (el.textContent?.length ?? 0) * 6.8 + 6
    if (!force) {
      // labels are placed most-cited first; later ones yield on overlap
      for (let b = 0; b < this.placed.length; b += 3) {
        if (x < this.placed[b] + this.placed[b + 2] && x + w > this.placed[b] && Math.abs(y - this.placed[b + 1]) < 14) {
          el.style.opacity = '0'
          return
        }
      }
    }
    if (opacity > 0.05) this.placed.push(x, y, w)
    el.style.opacity = String(opacity)
    el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`
  }

  private startLoop(): void {
    let last = performance.now()
    const t0 = last
    let frames = 0
    let fpsSince = last
    const measure = { frames: 0, seconds: 0 }

    const frame = (now: number) => {
      requestAnimationFrame(frame)
      const dt = Math.min(0.1, (now - last) / 1000)
      last = now

      if (this.uniforms.uIntro.value < 1) {
        this.uniforms.uIntro.value = Math.min(1, (now - t0) / 1000 / INTRO_SECONDS)
        this.dirty = true
      } else if (this.motionMode === 'auto' && this.autoVerdict === null && !this.reducedMotion) {
        // judge the device once, right after the fly-in
        measure.frames++
        measure.seconds += dt
        if (measure.seconds > 2.5) {
          this.autoVerdict = measure.frames / measure.seconds >= AUTO_MIN_FPS
          this.applyMotion()
        }
      }
      if (this.motionOn) {
        this.uniforms.uTime.value += dt
        this.dirty = true
      }
      if (this.fly) {
        const f = Math.min(1, (now - this.fly.t0) / 900)
        const ease = f * f * (3 - 2 * f)
        this.controls.target.lerpVectors(this.fly.fromTarget, this.fly.toTarget, ease)
        this.camera.position.lerpVectors(this.fly.fromCam, this.fly.toCam, ease)
        if (f >= 1) this.fly = null
        this.dirty = true
      }
      this.controls.autoRotate = this.motionOn && this.selected < 0 && !this.fly
      this.controls.update()

      // at rest nothing changes, so nothing is drawn — this is what spares weak devices
      if (!this.dirty) return
      this.dirty = false
      this.renderer.render(this.scene, this.camera)

      this.placed = []
      if (this.selected >= 0) this.placeLabel(this.selectedLabel, this.selected, true)
      this.labelIds.forEach((id, k) => this.placeLabel(this.labelEls[k], id, false))

      frames++
      if (now - fpsSince > 1000) {
        this.onStatus(this.motionOn, Math.round((frames * 1000) / (now - fpsSince)))
        frames = 0
        fpsSince = now
      }
    }
    requestAnimationFrame(frame)
  }
}
