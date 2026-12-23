// The spore cloud renderer (ADR 012): every law is one body, every explicit
// reference one connection. Positions, colours and sizes come from the
// pipeline; this file places them and keeps them gently moving.
//
// This is the conductor: camera, views, selection, the sliders and the frame
// loop. What a law and a reference look like is the look's business (ADR 017,
// ./looks/) — one is active at a time and draws the frame. The parts that are
// the same for every look live in ./cloud/ —
//   spores.ts     nodes and edges → who cites whom, one array per spore property
//   geometry.ts   those arrays → the points and line quads of the classic look
//   placement.ts  where a spore is, on the CPU (mirror of the vertex shaders)
//   labels.ts     the names next to the most-cited laws
//   picking.ts    a tap → the spore under it

import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { GraphEdge, GraphNode } from './types'
import { defaultTuning, type TuneKey } from './tuning'
import { Labels } from './cloud/labels'
import { bindTaps, nearestSpore } from './cloud/picking'
import { Placement } from './cloud/placement'
import { prepareCloud, type CloudData, type Spore } from './cloud/spores'
import { LOOKS, type LookName } from './looks'
import { createClassic } from './looks/classic'
import type { Look, LookHost, SharedUniforms } from './looks/look'

export { YEAR_MIN } from './cloud/spores'
export type { Spore } from './cloud/spores'
export type { LookName } from './looks'

const INTRO_SECONDS = 4.5
const AUTO_MIN_FPS = 28 // below this, "auto" motion switches the drift off
const BASE_FOV = 55 // spore sizes are tuned for this field of view

export type MotionMode = 'auto' | 'on' | 'off'

/** Three ways to look at the one cloud — camera presets, not separate renderers. */
export type ViewMode = '2d' | '2.5d' | '3d'
const VIEW_DEPTH: Record<ViewMode, number> = { '2d': 0, '2.5d': 0.3, '3d': 1 } // share of the z axis kept
const HOME_DISTANCE = 340 // camera distance that frames the 3D cloud
const VIEW_TILT = 0.75 // radians the 2.5D camera is tipped back from straight-on
const VIEW_MS = 900

/** A law's place on screen in CSS pixels; `radius` is half the width its light is drawn at. */
export interface ScreenAnchor {
  x: number
  y: number
  radius: number
}

export class Cloud {
  readonly spores: Spore[]
  readonly yearMax: number
  selected = -1

  /** Called when the user taps a spore (index) or empty space (-1). */
  onPick: (index: number) => void = () => {}
  /** Called when the effective motion state changes, and about once a second while frames are drawn. */
  onStatus: (motionOn: boolean) => void = () => {}
  /** Called after every drawn frame: where the selected law sits on screen (null: none, or behind the camera). */
  onAnchor: (at: ScreenAnchor | null) => void = () => {}
  /** Called when another look has taken over the drawing. */
  onLook: (name: LookName, theme: 'dark' | 'light') => void = () => {}
  /** `name` could not be started; `current` goes on drawing. */
  onLookFailed: (name: LookName, current: LookName) => void = () => {}

  private readonly n: number
  private readonly renderer: THREE.WebGLRenderer
  private readonly camera = new THREE.PerspectiveCamera(BASE_FOV, 1, 1, 3000)
  private readonly controls: OrbitControls
  /** The look, as set by the sliders (tuning.ts). */
  private readonly t = defaultTuning()
  private readonly uniforms: SharedUniforms = {
    uTime: { value: 0 },
    uIntro: { value: 0 },
    uDrift: { value: 0 },
    uYear: { value: 9999 },
    uPx: { value: 1 },
    uSelected: { value: 0 },
    uViewport: { value: new THREE.Vector2(1, 1) },
    uFocus: { value: HOME_DISTANCE },
    uSize: { value: this.t.size },
    uSizeContrast: { value: this.t.sizeContrast },
    uGlow: { value: this.t.glow },
    uHalo: { value: this.t.halo },
    uPulse: { value: this.t.pulse },
    uSaturation: { value: this.t.saturation },
    uLineWidth: { value: this.t.lineWidth },
    uLine: { value: this.t.line },
    uLit: { value: this.t.lit },
    uPull: { value: this.t.pull },
    uSpread: { value: this.t.spread },
    uFog: { value: this.t.fog },
    uDepth: { value: 1 },
    uFlat: { value: 0 },
  }

  private readonly data: CloudData
  private readonly placement: Placement
  private readonly labels: Labels
  private readonly dim: Float32Array // per spore: 1 = normal, below 1 = dimmed, above 1 = the selected one
  private readonly lit: Float32Array // per reference: 1 while it touches the selected law
  private readonly host: LookHost
  private look: Look
  private lookName: LookName = 'light'
  private lookRequest = 0 // counts setLook calls, so a slow download cannot overtake a later choice
  private frameDistance = HOME_DISTANCE // camera distance that frames the current view

  private width = 1
  private height = 1
  private ratio = 1
  private dirty = true
  private motionMode: MotionMode = 'auto'
  private motionOn: boolean
  private autoVerdict: boolean | null = null
  private readonly reducedMotion: boolean
  private viewMode: ViewMode = '3d'
  private reading = false // the text window is open and needs room beside the selected law
  private readonly shift = { x: 0, y: 0 } // how far the picture is moved aside, as a share of the screen
  private flatten: null | { t0: number; ms: number; depth: [number, number]; flat: [number, number] } = null
  private fly: null | {
    t0: number
    ms: number
    fromTarget: THREE.Vector3
    toTarget: THREE.Vector3
    fromCam: THREE.Vector3
    toCam: THREE.Vector3
  } = null
  private readonly tmp = new THREE.Vector3()
  private readonly tmp2 = new THREE.Vector3()
  private readonly isDimmed = (index: number) => this.dim[index] < 1
  private readonly isShown = (index: number) => this.isVisible(index)

  constructor(
    private readonly canvas: HTMLCanvasElement,
    labelLayer: HTMLElement,
    nodes: GraphNode[],
    edges: GraphEdge[],
  ) {
    this.n = nodes.length
    this.reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    this.motionOn = !this.reducedMotion
    this.uniforms.uIntro.value = this.reducedMotion ? 1 : 0

    // ── what to draw ─────────────────────────────────────────────────────────
    const data = (this.data = prepareCloud(nodes, edges))
    this.spores = data.spores
    this.yearMax = data.yearMax
    this.placement = new Placement(data, this.uniforms, this.t)

    this.dim = new Float32Array(this.n).fill(1)
    this.lit = new Float32Array(data.edgePairs.length / 2)

    // ── renderer, look, camera, controls ─────────────────────────────────────
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' })
    this.host = {
      renderer: this.renderer,
      camera: this.camera,
      data,
      uniforms: this.uniforms,
      dim: this.dim,
      lit: this.lit,
      defaults: defaultTuning(),
    }
    this.look = createClassic(this.host, false)
    this.camera.position.set(0, 40, 340)
    this.controls = new OrbitControls(this.camera, canvas)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.08
    this.controls.rotateSpeed = 0.5
    this.controls.zoomSpeed = 0.7
    this.controls.minDistance = 6
    this.controls.maxDistance = 2400 // the flat map on a narrow screen needs the room
    this.controls.autoRotateSpeed = 0.35
    this.controls.addEventListener('change', () => (this.dirty = true))

    // ── labels for the most-cited laws ───────────────────────────────────────
    const byCitations = this.spores.map((_, i) => i)
      .sort((a, b) => this.spores[b].citedBy.length - this.spores[a].citedBy.length)
    this.labels = new Labels(labelLayer, byCitations, (i) => this.name(i), this.placement, this.t)
    this.tune('labelCount', this.t.labelCount)

    this.uniforms.uYear.value = this.yearMax
    this.uniforms.uDrift.value = this.motionOn ? this.t.drift : 0
    bindTaps(canvas, () => this.uniforms.uIntro.value >= 1, (at) => this.onPick(at ? this.sporeAt(at.x, at.y) : -1))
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
    if (index < 0) {
      this.dim.fill(1)
      this.lit.fill(0)
      this.uniforms.uSelected.value = 0
      this.labels.setSelected(null)
    } else {
      const spore = this.spores[index]
      const pairs = this.data.edgePairs
      // strictly below 1 even at the top of the slider: "<1" is what marks a spore as not highlighted
      this.dim.fill(Math.min(this.t.dim, 0.99))
      for (const j of spore.citedBy) this.dim[j] = 1
      for (const j of spore.cites) this.dim[j] = 1
      this.dim[index] = 1.6
      for (let k = 0; k < this.lit.length; k++) {
        this.lit[k] = pairs[k * 2] === index || pairs[k * 2 + 1] === index ? 1 : 0
      }
      this.uniforms.uSelected.value = 1
      this.labels.setSelected(this.name(index))
      if (flyTo) this.flyTo(index)
    }
    this.look.selectionChanged()
    this.dirty = true
  }

  /** While the text window is open, the selected law moves aside to make room for it. */
  setReading(on: boolean): void {
    this.reading = on
    this.dirty = true
  }

  setYear(year: number): void {
    this.uniforms.uYear.value = year
    this.dirty = true
  }

  /** Number of laws that exist in `year`. */
  countUpTo(year: number): number {
    let count = 0
    for (let i = 0; i < this.n; i++) if (this.data.year[i] <= year) count++
    return count
  }

  isVisible(index: number): boolean {
    return this.data.year[index] <= this.uniforms.uYear.value
  }

  cycleMotion(): MotionMode {
    this.motionMode = this.motionMode === 'auto' ? 'on' : this.motionMode === 'on' ? 'off' : 'auto'
    this.applyMotion()
    return this.motionMode
  }

  get mode(): MotionMode {
    return this.motionMode
  }

  /**
   * Hands the drawing to another look (ADR 017). Looks other than the classic
   * one are downloaded on first use; until the new one is ready — or if it
   * fails — the current look keeps drawing.
   */
  async setLook(name: LookName): Promise<void> {
    const request = ++this.lookRequest
    if (name !== this.lookName && !this.look.morph?.(name)) {
      let next: Look
      try {
        const create = await LOOKS[name]()
        if (request !== this.lookRequest) return // a later choice has taken over
        next = create(this.host)
      } catch (error) {
        console.error(`look "${name}" failed to start`, error)
        if (request !== this.lookRequest) return // nobody is waiting for it any more
        this.onLook(this.lookName, this.look.theme) // the page must name the look that is drawn
        this.onLookFailed(name, this.lookName)
        return
      }
      this.look.dispose()
      this.look = next
      next.resize(this.width, this.height, this.ratio)
      next.selectionChanged()
    }
    this.lookName = name
    this.dirty = true
    this.onLook(name, this.look.theme)
  }

  /** 2D: the pipeline's flat map seen head-on, drag moves it. 2.5D: the same map
   *  with a little depth, seen at an angle. 3D: the full cloud. The shader blends
   *  between the two layouts (`uFlat`) and squeezes the depth (`uDepth`). */
  setView(mode: ViewMode, animate = true): void {
    this.viewMode = mode
    const flat = mode === '2d'
    this.controls.enableRotate = !flat
    this.controls.mouseButtons.LEFT = flat ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE
    this.controls.touches.ONE = flat ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE
    const ms = animate && !this.reducedMotion ? VIEW_MS : 0
    this.flatten = {
      t0: performance.now(),
      ms,
      depth: [this.uniforms.uDepth.value, VIEW_DEPTH[mode]],
      flat: [this.uniforms.uFlat.value, mode === '3d' ? 0 : 1],
    }
    const target = this.controls.target
    let toCam: THREE.Vector3
    if (mode === '3d') {
      // keep the viewing direction, come back to the distance that frames the cloud
      this.frameDistance = HOME_DISTANCE
      toCam = this.camera.position.clone().sub(target).setLength(HOME_DISTANCE).add(target)
    } else {
      // the map lies in the x/y plane: look at it along z, tipped back for 2.5D,
      // from far enough away that all of it fits the shorter side of the screen
      const halfTan = Math.tan((this.t.fov * Math.PI) / 360) * Math.min(1, this.width / this.height)
      const distance = (this.data.flatRadius * this.t.spread * 1.08) / halfTan
      const tilt = flat ? 0 : VIEW_TILT
      this.frameDistance = distance
      toCam = new THREE.Vector3(0, -Math.sin(tilt) * distance, Math.cos(tilt) * distance)
    }
    this.fly = {
      t0: performance.now(),
      ms,
      fromTarget: target.clone(),
      toTarget: mode === '3d' ? target.clone() : new THREE.Vector3(),
      fromCam: this.camera.position.clone(),
      toCam,
    }
    this.dirty = true
  }

  /** Set one slider value (tuning.ts). Only uniforms and plain fields change. */
  tune(key: TuneKey, value: number): void {
    this.t[key] = value
    const u = this.uniforms
    switch (key) {
      case 'size': u.uSize.value = value; break
      case 'sizeContrast': u.uSizeContrast.value = value; break
      case 'glow': u.uGlow.value = value; break
      case 'halo': u.uHalo.value = value; break
      case 'pulse': u.uPulse.value = value; break
      case 'saturation': u.uSaturation.value = value; break
      case 'lineWidth': u.uLineWidth.value = value * this.ratio; break
      case 'line': u.uLine.value = value; break
      case 'lit': u.uLit.value = value; break
      case 'pull': u.uPull.value = value; break
      case 'spread': u.uSpread.value = value; break
      case 'fog': u.uFog.value = value; break
      case 'fov': this.resize(); break
      case 'drift': u.uDrift.value = this.motionOn ? value : 0; break
      case 'rotate': this.controls.autoRotateSpeed = value; break
      case 'labelSize': this.labels.setFontSize(value); break
      case 'labelCount': this.labels.setCount(value); break
      case 'dim':
        if (this.selected >= 0) this.select(this.selected)
        break
      // speed, labelOpacity, labelRange are read where they are used
    }
    this.dirty = true
  }

  // ── internals ──────────────────────────────────────────────────────────────

  /** "auto" keeps the drift unless the device proved too slow or asks for less motion. */
  private applyMotion(): void {
    this.motionOn =
      this.motionMode === 'on' ||
      (this.motionMode === 'auto' && !this.reducedMotion && this.autoVerdict !== false)
    this.uniforms.uDrift.value = this.motionOn ? this.t.drift : 0
    this.dirty = true
    this.onStatus(this.motionOn)
  }

  /** CSS pixels per world unit at distance 1. */
  private pxPerUnit(): number {
    return this.uniforms.uPx.value / this.ratio
  }

  /** The spore drawn under a point of the canvas (CSS pixels), or -1. */
  private sporeAt(x: number, y: number): number {
    return nearestSpore(x, y, {
      count: this.n,
      camera: this.camera,
      width: this.width,
      height: this.height,
      pxPerUnit: this.pxPerUnit(),
      selected: this.selected,
      visible: this.isShown,
      dimmed: this.isDimmed,
    }, this.placement, this.tmp)
  }

  /**
   * Where the picture should sit while a law is selected. On narrow screens
   * the info card (or the text sheet, which is taller) covers the lower part,
   * so the picture moves up; on wide ones the text window stands to the right
   * of the law, so the picture moves left.
   */
  private shiftGoal(): [number, number] {
    if (this.selected < 0) return [0, 0]
    if (this.width < 700) return [0, this.reading ? 0.27 : 0.2]
    return [this.reading ? 0.15 : 0, 0]
  }

  /** Glides the picture towards `shiftGoal`; true while it is still on its way. */
  private easeShift(dt: number): boolean {
    const [gx, gy] = this.shiftGoal()
    if (gx === this.shift.x && gy === this.shift.y) return false
    const step = this.reducedMotion ? 1 : 1 - Math.exp(-dt * 9)
    const towards = (now: number, goal: number) => (Math.abs(goal - now) < 0.002 ? goal : now + (goal - now) * step)
    this.shift.x = towards(this.shift.x, gx)
    this.shift.y = towards(this.shift.y, gy)
    this.applyViewOffset()
    return true
  }

  private applyViewOffset(): void {
    if (this.shift.x || this.shift.y) {
      const x = Math.round(this.width * this.shift.x)
      const y = Math.round(this.height * this.shift.y)
      this.camera.setViewOffset(this.width, this.height, x, y, this.width, this.height)
    } else {
      this.camera.clearViewOffset()
    }
  }

  /** The selected law's place on screen, without the drift — a window anchored to it must not wobble. */
  private anchorOf(index: number): ScreenAnchor | null {
    const p = this.placement.rest(index, this.tmp)
    const distance = p.distanceTo(this.camera.position)
    p.project(this.camera)
    if (p.z > 1) return null
    return {
      x: (p.x * 0.5 + 0.5) * this.width,
      y: (-p.y * 0.5 + 0.5) * this.height,
      radius: this.placement.screenRadius(index, distance, this.pxPerUnit()),
    }
  }

  private resize(): void {
    this.width = this.canvas.clientWidth || 1
    this.height = this.canvas.clientHeight || 1
    const ratio = (this.ratio = Math.min(window.devicePixelRatio || 1, 2))
    this.renderer.setPixelRatio(ratio)
    this.renderer.setSize(this.width, this.height, false)
    this.camera.aspect = this.width / this.height
    this.camera.fov = this.t.fov
    this.applyViewOffset()
    this.camera.updateProjectionMatrix()
    // a wider field of view shrinks everything on screen — spores included
    const halfTan = (fov: number) => Math.tan((fov * Math.PI) / 360)
    this.uniforms.uPx.value = this.height * ratio * 0.9 * (halfTan(BASE_FOV) / halfTan(this.t.fov))
    this.uniforms.uViewport.value.set(this.width * ratio, this.height * ratio)
    this.uniforms.uLineWidth.value = this.t.lineWidth * ratio
    this.look.resize(this.width, this.height, ratio)
    this.dirty = true
  }

  private flyTo(index: number): void {
    const to = this.placement.rest(index, new THREE.Vector3())
    const direction = this.camera.position.clone().sub(this.controls.target).normalize()
    const distance = Math.max(38, this.placement.drawnSize(index) * 4.5)
    this.fly = {
      t0: performance.now(),
      ms: 900,
      fromTarget: this.controls.target.clone(),
      toTarget: to,
      fromCam: this.camera.position.clone(),
      toCam: to.clone().add(direction.multiplyScalar(distance)),
    }
  }

  private startLoop(): void {
    let last = performance.now()
    const t0 = last
    let statusAt = last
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
        this.uniforms.uTime.value += dt * this.t.speed
        this.dirty = true
      }
      if (this.flatten) {
        const f = this.flatten.ms ? Math.min(1, (now - this.flatten.t0) / this.flatten.ms) : 1
        const ease = f * f * (3 - 2 * f)
        const { depth, flat } = this.flatten
        this.uniforms.uDepth.value = depth[0] + (depth[1] - depth[0]) * ease
        this.uniforms.uFlat.value = flat[0] + (flat[1] - flat[0]) * ease
        if (f >= 1) this.flatten = null
        this.dirty = true
      }
      if (this.fly) {
        const f = this.fly.ms ? Math.min(1, (now - this.fly.t0) / this.fly.ms) : 1
        const ease = f * f * (3 - 2 * f)
        // Swing around the target instead of cutting straight through the
        // cloud: blend the two viewing directions and the two distances.
        const from = this.tmp.subVectors(this.fly.fromCam, this.fly.fromTarget)
        const to = this.tmp2.subVectors(this.fly.toCam, this.fly.toTarget)
        const length = from.length() + (to.length() - from.length()) * ease
        from.lerp(to, ease)
        if (from.lengthSq() > 1e-6) from.setLength(length)
        this.controls.target.lerpVectors(this.fly.fromTarget, this.fly.toTarget, ease)
        this.camera.position.copy(this.controls.target).add(from)
        if (f >= 1) this.fly = null
        this.dirty = true
      }
      if (this.easeShift(dt)) this.dirty = true
      // turning a flat map on its axis would only show its edge
      this.controls.autoRotate = this.motionOn && this.selected < 0 && !this.fly && this.viewMode === '3d'
      this.controls.update()

      // at rest nothing changes, so nothing is drawn — this is what spares weak devices
      if (!this.dirty) return
      this.dirty = false
      this.uniforms.uFocus.value = this.camera.position.distanceTo(this.controls.target)
      this.look.render()

      this.labels.update({
        camera: this.camera,
        width: this.width,
        height: this.height,
        rangeScale: this.frameDistance / HOME_DISTANCE,
        selected: this.selected,
        ready: this.uniforms.uIntro.value >= 1,
        visible: this.isShown,
        dimmed: this.isDimmed,
      })
      this.onAnchor(this.selected >= 0 ? this.anchorOf(this.selected) : null)

      if (now - statusAt > 1000) {
        this.onStatus(this.motionOn)
        statusAt = now
      }
    }
    requestAnimationFrame(frame)
  }
}
