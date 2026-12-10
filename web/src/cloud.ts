// The spore cloud renderer (ADR 012): every law is one glowing point, every
// explicit reference one faint line. Positions, colours and sizes come from the
// pipeline; this file only draws them and keeps them gently moving.

import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { GraphEdge, GraphNode } from './types'
import { LINE_FRAGMENT, LINE_VERTEX, POINT_FRAGMENT, POINT_VERTEX } from './shaders'
import { defaultTuning, type TuneKey } from './tuning'

export const YEAR_MIN = 1870

const CLOUD_RADIUS = 100 // layout is rescaled so its RMS radius is this
const INTRO_SECONDS = 4.5
const AUTO_MIN_FPS = 28 // below this, "auto" motion switches the drift off
const BASE_FOV = 55 // spore sizes are tuned for this field of view

export type MotionMode = 'auto' | 'on' | 'off'
export type SporeStyle = 'light' | 'ball'

/** Three ways to look at the one cloud — camera presets, not separate renderers. */
export type ViewMode = '2d' | '2.5d' | '3d'
const VIEW_DEPTH: Record<ViewMode, number> = { '2d': 0, '2.5d': 0.3, '3d': 1 } // share of the z axis kept
const HOME_DISTANCE = 340 // camera distance that frames the 3D cloud
const VIEW_TILT = 0.75 // radians the 2.5D camera is tipped back from straight-on
const VIEW_MS = 900

export interface Spore {
  node: GraphNode
  year: number
  citedBy: number[] // indices of laws that reference this one
  cites: number[] // indices of laws this one references
}

const fract = (x: number) => x - Math.floor(x)

/** Mirror of `drift` in shaders.ts — keep the two in step. */
/** A law's place on screen in CSS pixels; `radius` is half the width its light is drawn at. */
export interface ScreenAnchor {
  x: number
  y: number
  radius: number
}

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
  /** Called after every drawn frame: where the selected law sits on screen (null: none, or behind the camera). */
  onAnchor: (at: ScreenAnchor | null) => void = () => {}

  private readonly n: number
  private readonly renderer: THREE.WebGLRenderer
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.PerspectiveCamera(BASE_FOV, 1, 1, 3000)
  private readonly controls: OrbitControls
  /** The look, as set by the sliders (tuning.ts). */
  private readonly t = defaultTuning()
  private readonly uniforms = {
    uTime: { value: 0 },
    uIntro: { value: 0 },
    uDrift: { value: 0 },
    uYear: { value: 9999 },
    uPx: { value: 1 },
    uSelected: { value: 0 },
    uViewport: { value: new THREE.Vector2(1, 1) },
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
    uBall: { value: 0 },
  }

  private readonly pos: Float32Array
  private readonly home: Float32Array // centre of each spore's linked laws
  private readonly flat: Float32Array // per spore: flat-map x, y and the same for its linked laws' centre
  private flatRadius = CLOUD_RADIUS // how far the flat map reaches from its centre
  private frameDistance = HOME_DISTANCE // camera distance that frames the current view
  private readonly seed: Float32Array
  private readonly size: Float32Array
  private readonly year: Float32Array
  private readonly dim: Float32Array
  private readonly lit: Float32Array
  private readonly edgePairs: Uint32Array
  private readonly pointMaterial: THREE.ShaderMaterial
  private readonly pointGeo: THREE.BufferGeometry
  private readonly lineGeo: THREE.BufferGeometry

  private readonly byCitations: number[] // spore indices, most-cited first
  private readonly labelEls: HTMLSpanElement[] = [] // one per entry of byCitations, made on demand
  private readonly selectedLabel: HTMLSpanElement
  private placed: number[] = []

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

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly labelLayer: HTMLElement,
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

    // The "Anziehung" slider moves each spore towards the middle of the laws it
    // is linked to. That is a view effect on top of the pipeline layout, not a
    // new simulation — the real forces are `layout.relax_3d` in the pipeline.
    const home = (this.home = new Float32Array(n * 3))
    this.spores.forEach((spore, i) => {
      const linked = spore.cites.length + spore.citedBy.length
      if (linked === 0) {
        home.set(pos.subarray(i * 3, i * 3 + 3), i * 3)
        return
      }
      for (const j of spore.cites) for (let a = 0; a < 3; a++) home[i * 3 + a] += pos[j * 3 + a]
      for (const j of spore.citedBy) for (let a = 0; a < 3; a++) home[i * 3 + a] += pos[j * 3 + a]
      for (let a = 0; a < 3; a++) home[i * 3 + a] /= linked
    })

    // ── flat map for the 2D and 2.5D views ───────────────────────────────────
    // The pipeline delivers it in world units (a law of size s is 1 + 0.65·s
    // wide, see spore_diameter in layout_builder.py), spaced so the lights do
    // not cover each other: centre it, do not rescale it. Older data has no
    // flat map; the cloud's own x/y stands in.
    const flat = (this.flat = new Float32Array(n * 4))
    const hasFlat = nodes.every((node) => node.fx !== undefined && node.fy !== undefined)
    let fcx = 0, fcy = 0
    if (hasFlat) {
      nodes.forEach((node, i) => {
        const w = 1 + this.spores[i].citedBy.length
        fcx += node.fx! * w; fcy += node.fy! * w
      })
      fcx /= wSum || 1; fcy /= wSum || 1
    }
    let reach2 = 0
    nodes.forEach((node, i) => {
      flat[i * 4] = hasFlat ? node.fx! - fcx : pos[i * 3]
      flat[i * 4 + 1] = hasFlat ? node.fy! - fcy : pos[i * 3 + 1]
      reach2 = Math.max(reach2, flat[i * 4] ** 2 + flat[i * 4 + 1] ** 2)
    })
    this.flatRadius = Math.sqrt(reach2) || CLOUD_RADIUS
    this.spores.forEach((spore, i) => {
      const linked = spore.cites.length + spore.citedBy.length
      let hx = linked ? 0 : flat[i * 4], hy = linked ? 0 : flat[i * 4 + 1]
      for (const j of spore.cites) { hx += flat[j * 4]; hy += flat[j * 4 + 1] }
      for (const j of spore.citedBy) { hx += flat[j * 4]; hy += flat[j * 4 + 1] }
      flat[i * 4 + 2] = hx / (linked || 1)
      flat[i * 4 + 3] = hy / (linked || 1)
    })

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

    // Every reference is a quad of four vertices: two at each end, one per
    // side. Each vertex also carries the far end, so the shader can work out
    // the line's direction on screen and widen it by a pixel width.
    const lPos = new Float32Array(m * 12)
    const lStart = new Float32Array(m * 12)
    const lHome = new Float32Array(m * 12)
    const lOther = new Float32Array(m * 12)
    const lOtherStart = new Float32Array(m * 12)
    const lOtherHome = new Float32Array(m * 12)
    const lFlat = new Float32Array(m * 16)
    const lOtherFlat = new Float32Array(m * 16)
    const lColor = new Float32Array(m * 12)
    const lSeed = new Float32Array(m * 4)
    const lOtherSeed = new Float32Array(m * 4)
    const lYear = new Float32Array(m * 4)
    const lSide = new Float32Array(m * 4)
    const lIndex = new Uint32Array(m * 6)
    this.lit = new Float32Array(m * 4)
    const xyz = (array: Float32Array, v: number) => array.subarray(v * 3, v * 3 + 3)
    for (let k = 0; k < m; k++) {
      const ends = [pairs[k * 2], pairs[k * 2 + 1]]
      for (let c = 0; c < 4; c++) {
        const own = ends[c >> 1]
        const other = ends[1 - (c >> 1)]
        const vertex = k * 4 + c
        lPos.set(xyz(pos, own), vertex * 3)
        lStart.set(xyz(start, own), vertex * 3)
        lHome.set(xyz(home, own), vertex * 3)
        lOther.set(xyz(pos, other), vertex * 3)
        lOtherStart.set(xyz(start, other), vertex * 3)
        lOtherHome.set(xyz(home, other), vertex * 3)
        lFlat.set(flat.subarray(own * 4, own * 4 + 4), vertex * 4)
        lOtherFlat.set(flat.subarray(other * 4, other * 4 + 4), vertex * 4)
        lColor.set(xyz(color, own), vertex * 3)
        lSeed[vertex] = this.seed[own]
        lOtherSeed[vertex] = this.seed[other]
        // an edge exists once both of its laws do
        lYear[vertex] = Math.max(this.year[ends[0]], this.year[ends[1]])
        // the far end sees the line run the other way, so its sides are swapped
        lSide[vertex] = (c & 1 ? -1 : 1) * (c >> 1 ? -1 : 1)
      }
      lIndex.set([k * 4, k * 4 + 1, k * 4 + 2, k * 4 + 1, k * 4 + 3, k * 4 + 2], k * 6)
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
        side: THREE.DoubleSide, // a line's quad faces either way, depending on its direction
      })

    this.pointGeo = geometry({
      position: [pos, 3], aStart: [start, 3], aHome: [home, 3], aFlat: [flat, 4], aSeed: [this.seed, 1],
      aSize: [this.size, 1], aColor: [color, 3], aYear: [this.year, 1], aDim: [this.dim, 1],
    })
    this.lineGeo = geometry({
      position: [lPos, 3], aStart: [lStart, 3], aHome: [lHome, 3], aSeed: [lSeed, 1],
      aOther: [lOther, 3], aOtherStart: [lOtherStart, 3], aOtherHome: [lOtherHome, 3],
      aFlat: [lFlat, 4], aOtherFlat: [lOtherFlat, 4],
      aOtherSeed: [lOtherSeed, 1], aSide: [lSide, 1],
      aColor: [lColor, 3], aYear: [lYear, 1], aLit: [this.lit, 1],
    })
    this.lineGeo.setIndex(new THREE.BufferAttribute(lIndex, 1))
    const lines = new THREE.Mesh(this.lineGeo, material(LINE_VERTEX, LINE_FRAGMENT))
    this.pointMaterial = material(POINT_VERTEX, POINT_FRAGMENT)
    const points = new THREE.Points(this.pointGeo, this.pointMaterial)
    points.renderOrder = 1 // always after the lines, so solid balls sit on top of them
    this.scene.add(lines, points)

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
    this.controls.maxDistance = 2400 // the flat map on a narrow screen needs the room
    this.controls.autoRotateSpeed = 0.35
    this.controls.addEventListener('change', () => (this.dirty = true))

    // ── labels for the most-cited laws ───────────────────────────────────────
    this.byCitations = this.spores.map((_, i) => i)
      .sort((a, b) => this.spores[b].citedBy.length - this.spores[a].citedBy.length)
    this.selectedLabel = this.makeLabel('')
    this.selectedLabel.className = 'selected'
    this.tune('labelCount', this.t.labelCount)

    this.uniforms.uYear.value = this.yearMax
    this.uniforms.uDrift.value = this.motionOn ? this.t.drift : 0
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
    if (index < 0) {
      this.dim.fill(1)
      this.lit.fill(0)
      this.uniforms.uSelected.value = 0
      this.selectedLabel.style.opacity = '0'
    } else {
      const spore = this.spores[index]
      // strictly below 1 even at the top of the slider: "<1" is what marks a spore as not highlighted
      this.dim.fill(Math.min(this.t.dim, 0.99))
      for (const j of spore.citedBy) this.dim[j] = 1
      for (const j of spore.cites) this.dim[j] = 1
      this.dim[index] = 1.6
      for (let k = 0; k < this.edgePairs.length / 2; k++) {
        const on = this.edgePairs[k * 2] === index || this.edgePairs[k * 2 + 1] === index ? 1 : 0
        this.lit.fill(on, k * 4, k * 4 + 4)
      }
      this.uniforms.uSelected.value = 1
      this.selectedLabel.textContent = this.name(index)
      if (flyTo) this.flyTo(index)
    }
    this.pointGeo.attributes.aDim.needsUpdate = true
    this.lineGeo.attributes.aLit.needsUpdate = true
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

  /** Light: additive glow, everything shines through. Ball: solid shaded
   *  spheres that hide what is behind them — same points, other material state. */
  setStyle(style: SporeStyle): void {
    const ball = style === 'ball'
    this.uniforms.uBall.value = ball ? 1 : 0
    this.pointMaterial.blending = ball ? THREE.NormalBlending : THREE.AdditiveBlending
    this.pointMaterial.depthTest = ball
    this.pointMaterial.depthWrite = ball
    this.pointMaterial.needsUpdate = true
    this.dirty = true
  }

  get view(): ViewMode {
    return this.viewMode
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
      const distance = (this.flatRadius * this.t.spread * 1.08) / halfTan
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
      case 'labelSize': this.labelLayer.style.fontSize = `${value}px`; break
      case 'labelCount':
        while (this.labelEls.length < Math.min(value, this.n)) {
          this.labelEls.push(this.makeLabel(this.name(this.byCitations[this.labelEls.length])))
        }
        this.labelEls.forEach((el, k) => { if (k >= value) el.style.opacity = '0' })
        break
      case 'dim':
        if (this.selected >= 0) this.select(this.selected)
        break
      // speed, labelOpacity, labelRange are read where they are used
    }
    this.dirty = true
  }

  // ── internals ──────────────────────────────────────────────────────────────

  private makeLabel(text: string): HTMLSpanElement {
    const el = document.createElement('span')
    el.textContent = text
    this.labelLayer.appendChild(el)
    return el
  }

  /** "auto" keeps the drift unless the device proved too slow or asks for less motion. */
  private applyMotion(): void {
    this.motionOn =
      this.motionMode === 'on' ||
      (this.motionMode === 'auto' && !this.reducedMotion && this.autoVerdict !== false)
    this.uniforms.uDrift.value = this.motionOn ? this.t.drift : 0
    this.dirty = true
    this.onStatus(this.motionOn, null)
  }

  /** Mirror of `placeAt` in shaders.ts after the fly-in, without the drift. */
  private restPosition(i: number, out: THREE.Vector3): THREE.Vector3 {
    const pull = this.t.pull
    const spread = this.t.spread
    const flat = this.uniforms.uFlat.value
    const x = this.pos[i * 3] + (this.home[i * 3] - this.pos[i * 3]) * pull
    const y = this.pos[i * 3 + 1] + (this.home[i * 3 + 1] - this.pos[i * 3 + 1]) * pull
    const fx = this.flat[i * 4] + (this.flat[i * 4 + 2] - this.flat[i * 4]) * pull
    const fy = this.flat[i * 4 + 1] + (this.flat[i * 4 + 3] - this.flat[i * 4 + 1]) * pull
    return out.set(
      (x + (fx - x) * flat) * spread,
      (y + (fy - y) * flat) * spread,
      (this.pos[i * 3 + 2] + (this.home[i * 3 + 2] - this.pos[i * 3 + 2]) * pull) * spread * this.uniforms.uDepth.value,
    )
  }

  private sporePosition(i: number, out: THREE.Vector3): THREE.Vector3 {
    const t = this.uniforms.uTime.value
    const d = this.uniforms.uDrift.value
    const s = this.seed[i]
    this.restPosition(i, out)
    out.x += driftAt(s, t, 0) * d
    out.y += driftAt(s, t, 1) * d
    out.z += driftAt(s, t, 2) * d * this.uniforms.uDepth.value
    return out
  }

  /** A spore's size in world units as the shader draws it (without pulse and selection). */
  private drawnSize(i: number): number {
    return this.size[i] ** this.t.sizeContrast * this.t.size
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
    const p = this.restPosition(index, this.tmp)
    const distance = p.distanceTo(this.camera.position)
    p.project(this.camera)
    if (p.z > 1) return null
    const pxPerUnit = this.uniforms.uPx.value / this.ratio
    return {
      x: (p.x * 0.5 + 0.5) * this.width,
      y: (-p.y * 0.5 + 0.5) * this.height,
      radius: Math.min(120, (this.drawnSize(index) * pxPerUnit) / distance) * 0.5,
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
    this.dirty = true
  }

  private flyTo(index: number): void {
    const to = this.restPosition(index, new THREE.Vector3())
    const direction = this.camera.position.clone().sub(this.controls.target).normalize()
    const distance = Math.max(38, this.drawnSize(index) * 4.5)
    this.fly = {
      t0: performance.now(),
      ms: 900,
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
      // a right click lets go of the selection; a right drag still pans
      if (ev.button === 2) return this.onPick(-1)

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
        const radius = Math.min(120, (this.drawnSize(i) * pxPerUnit) / distance) * 0.5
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
    // full strength up to half the range, gone at the full range; the range
    // grows with the view, because the flat map is seen from further away
    const range = this.t.labelRange * (this.frameDistance / HOME_DISTANCE)
    const near = Math.max(0, Math.min(1, (range - distance) / (range / 2)))
    const opacity = force ? 1 : near * this.t.labelOpacity * (dimmed ? 0.15 : 1)
    const em = this.t.labelSize / 11 // the estimates below were made for 11px type
    const x = (p.x * 0.5 + 0.5) * this.width + 8
    const y = (-p.y * 0.5 + 0.5) * this.height - 7 * em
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
      this.renderer.render(this.scene, this.camera)

      this.placed = []
      if (this.selected >= 0) this.placeLabel(this.selectedLabel, this.selected, true)
      const shown = Math.min(this.t.labelCount, this.labelEls.length)
      for (let k = 0; k < shown; k++) this.placeLabel(this.labelEls[k], this.byCitations[k], false)
      this.onAnchor(this.selected >= 0 ? this.anchorOf(this.selected) : null)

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
