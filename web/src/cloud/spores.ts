// What the cloud is made of, worked out once from the pipeline's nodes and
// edges: who cites whom, and one flat array per spore property. No three.js
// here — geometry.ts turns these arrays into buffers, placement.ts reads them
// on the CPU.

import type { GraphEdge, GraphNode } from '../types'

export const YEAR_MIN = 1870
export const CLOUD_RADIUS = 100 // layout is rescaled so its RMS radius is this

export interface Spore {
  node: GraphNode
  year: number
  citedBy: number[] // indices of laws that reference this one
  cites: number[] // indices of laws this one references
}

export interface CloudData {
  spores: Spore[]
  /** Source and target index of every explicit reference, two entries each. */
  edgePairs: Uint32Array
  yearMax: number
  /** x, y, z per spore: its place in the 3D cloud. */
  pos: Float32Array
  /** x, y, z per spore: the centre of the laws it is linked to. */
  home: Float32Array
  /** Per spore: flat-map x, y and the same for its linked laws' centre. */
  flat: Float32Array
  /** How far the flat map reaches from its centre. */
  flatRadius: number
  /** x, y, z per spore: where it flies in from. */
  start: Float32Array
  /** r, g, b per spore. */
  color: Float32Array
  seed: Float32Array
  size: Float32Array
  year: Float32Array
}

const fract = (x: number) => x - Math.floor(x)

/** Hex → raw sRGB components. THREE.Color would convert to linear, which our
 *  shaders (no colour-space pass) would then show too dark. */
function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex ?? '')
  const v = m ? parseInt(m[1], 16) : 0x668899
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255]
}

/** Graph structure: explicit references only. */
function linkSpores(nodes: GraphNode[], edges: GraphEdge[]): { spores: Spore[]; edgePairs: Uint32Array } {
  const indexOf = new Map(nodes.map((node, i) => [node.id, i]))
  const spores: Spore[] = nodes.map((node) => ({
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
    spores[s].cites.push(t)
    spores[t].citedBy.push(s)
    pairs.push(s, t)
  }
  return { spores, edgePairs: Uint32Array.from(pairs) }
}

/** Positions: centre on the well-cited core, rescale to a fixed radius. */
function cloudPositions(nodes: GraphNode[], spores: Spore[]): { pos: Float32Array; weightSum: number } {
  const n = nodes.length
  const pos = new Float32Array(n * 3)
  let cx = 0, cy = 0, cz = 0, wSum = 0
  nodes.forEach((node, i) => {
    const w = 1 + spores[i].citedBy.length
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
  return { pos, weightSum: wSum }
}

/**
 * The "Anziehung" slider moves each spore towards the middle of the laws it
 * is linked to. That is a view effect on top of the pipeline layout, not a
 * new simulation — the real forces are `layout.relax_3d` in the pipeline.
 */
function linkedCentres(spores: Spore[], pos: Float32Array): Float32Array {
  const home = new Float32Array(spores.length * 3)
  spores.forEach((spore, i) => {
    const linked = spore.cites.length + spore.citedBy.length
    if (linked === 0) {
      home.set(pos.subarray(i * 3, i * 3 + 3), i * 3)
      return
    }
    for (const j of spore.cites) for (let a = 0; a < 3; a++) home[i * 3 + a] += pos[j * 3 + a]
    for (const j of spore.citedBy) for (let a = 0; a < 3; a++) home[i * 3 + a] += pos[j * 3 + a]
    for (let a = 0; a < 3; a++) home[i * 3 + a] /= linked
  })
  return home
}

/**
 * Flat map for the 2D and 2.5D views. The pipeline delivers it in world units
 * (a law of size s is 1 + 0.65·s wide, see spore_diameter in
 * layout_builder.py), spaced so the lights do not cover each other: centre it,
 * do not rescale it. Older data has no flat map; the cloud's own x/y stands in.
 */
function flatMap(
  nodes: GraphNode[],
  spores: Spore[],
  pos: Float32Array,
  weightSum: number,
): { flat: Float32Array; flatRadius: number } {
  const flat = new Float32Array(nodes.length * 4)
  const hasFlat = nodes.every((node) => node.fx !== undefined && node.fy !== undefined)
  let fcx = 0, fcy = 0
  if (hasFlat) {
    nodes.forEach((node, i) => {
      const w = 1 + spores[i].citedBy.length
      fcx += node.fx! * w; fcy += node.fy! * w
    })
    fcx /= weightSum || 1; fcy /= weightSum || 1
  }
  let reach2 = 0
  nodes.forEach((node, i) => {
    flat[i * 4] = hasFlat ? node.fx! - fcx : pos[i * 3]
    flat[i * 4 + 1] = hasFlat ? node.fy! - fcy : pos[i * 3 + 1]
    reach2 = Math.max(reach2, flat[i * 4] ** 2 + flat[i * 4 + 1] ** 2)
  })
  spores.forEach((spore, i) => {
    const linked = spore.cites.length + spore.citedBy.length
    let hx = linked ? 0 : flat[i * 4], hy = linked ? 0 : flat[i * 4 + 1]
    for (const j of spore.cites) { hx += flat[j * 4]; hy += flat[j * 4 + 1] }
    for (const j of spore.citedBy) { hx += flat[j * 4]; hy += flat[j * 4 + 1] }
    flat[i * 4 + 2] = hx / (linked || 1)
    flat[i * 4 + 3] = hy / (linked || 1)
  })
  return { flat, flatRadius: Math.sqrt(reach2) || CLOUD_RADIUS }
}

export function prepareCloud(nodes: GraphNode[], edges: GraphEdge[]): CloudData {
  const n = nodes.length
  const { spores, edgePairs } = linkSpores(nodes, edges)
  const { pos, weightSum } = cloudPositions(nodes, spores)
  const home = linkedCentres(spores, pos)
  const { flat, flatRadius } = flatMap(nodes, spores, pos, weightSum)

  const start = new Float32Array(n * 3)
  const color = new Float32Array(n * 3)
  const seed = new Float32Array(n)
  const size = new Float32Array(n)
  const year = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const s = (seed[i] = fract(Math.sin(i * 12.9898) * 43758.5453))
    // start somewhere on a shell far outside the cloud
    const a = fract(s * 91.7) * 6.283
    const u = fract(s * 37.3) * 2 - 1
    const q = Math.sqrt(1 - u * u)
    const R = 220 + fract(s * 57.1) * 160
    start.set([R * q * Math.cos(a), R * u, R * q * Math.sin(a)], i * 3)
    size[i] = 1 + nodes[i].size * 0.65
    year[i] = Math.max(spores[i].year, YEAR_MIN)
    color.set(hexToRgb(nodes[i].color), i * 3)
  }

  return {
    spores,
    edgePairs,
    yearMax: Math.max(new Date().getFullYear(), ...spores.map((s) => s.year)),
    pos, home, flat, flatRadius, start, color, seed, size, year,
  }
}
