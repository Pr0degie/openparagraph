// The two things three.js draws: every law a point in one THREE.Points, every
// reference a quad in one THREE.Mesh (ADR 012). Built once; afterwards only
// the per-vertex attributes `aDim` and `aLit` and the shared uniforms change.

import * as THREE from 'three'
import { LINE_FRAGMENT, LINE_VERTEX, POINT_FRAGMENT, POINT_VERTEX } from '../shaders'
import type { CloudData } from './spores'

export interface CloudMeshes {
  points: THREE.Points
  lines: THREE.Mesh
  pointGeo: THREE.BufferGeometry
  lineGeo: THREE.BufferGeometry
  pointMaterial: THREE.ShaderMaterial
  /** Per spore: 1 = normal, below 1 = dimmed, above 1 = the selected one (attribute `aDim`). */
  dim: Float32Array
  /** Per line vertex: 1 while the line touches the selected law (attribute `aLit`). */
  lit: Float32Array
}

function geometry(attrs: Record<string, [Float32Array, number]>): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry()
  for (const [name, [array, itemSize]] of Object.entries(attrs)) {
    g.setAttribute(name, new THREE.BufferAttribute(array, itemSize))
  }
  // spores move in the shader, so three's own culling would be wrong
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4)
  return g
}

function material(
  uniforms: Record<string, THREE.IUniform>,
  vertexShader: string,
  fragmentShader: string,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide, // a line's quad faces either way, depending on its direction
  })
}

/**
 * Every reference is a quad of four vertices: two at each end, one per side.
 * Each vertex also carries the far end, so the shader can work out the line's
 * direction on screen and widen it by a pixel width.
 */
function lineGeometry(data: CloudData, lit: Float32Array): THREE.BufferGeometry {
  const { edgePairs: pairs, pos, start, home, flat, color, seed, year } = data
  const m = pairs.length / 2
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
      lSeed[vertex] = seed[own]
      lOtherSeed[vertex] = seed[other]
      // an edge exists once both of its laws do
      lYear[vertex] = Math.max(year[ends[0]], year[ends[1]])
      // the far end sees the line run the other way, so its sides are swapped
      lSide[vertex] = (c & 1 ? -1 : 1) * (c >> 1 ? -1 : 1)
    }
    lIndex.set([k * 4, k * 4 + 1, k * 4 + 2, k * 4 + 1, k * 4 + 3, k * 4 + 2], k * 6)
  }

  const lineGeo = geometry({
    position: [lPos, 3], aStart: [lStart, 3], aHome: [lHome, 3], aSeed: [lSeed, 1],
    aOther: [lOther, 3], aOtherStart: [lOtherStart, 3], aOtherHome: [lOtherHome, 3],
    aFlat: [lFlat, 4], aOtherFlat: [lOtherFlat, 4],
    aOtherSeed: [lOtherSeed, 1], aSide: [lSide, 1],
    aColor: [lColor, 3], aYear: [lYear, 1], aLit: [lit, 1],
  })
  lineGeo.setIndex(new THREE.BufferAttribute(lIndex, 1))
  return lineGeo
}

export function buildMeshes(data: CloudData, uniforms: Record<string, THREE.IUniform>): CloudMeshes {
  const dim = new Float32Array(data.spores.length).fill(1)
  const lit = new Float32Array((data.edgePairs.length / 2) * 4)

  const pointGeo = geometry({
    position: [data.pos, 3], aStart: [data.start, 3], aHome: [data.home, 3], aFlat: [data.flat, 4],
    aSeed: [data.seed, 1], aSize: [data.size, 1], aColor: [data.color, 3], aYear: [data.year, 1],
    aDim: [dim, 1],
  })
  const lineGeo = lineGeometry(data, lit)

  const lines = new THREE.Mesh(lineGeo, material(uniforms, LINE_VERTEX, LINE_FRAGMENT))
  const pointMaterial = material(uniforms, POINT_VERTEX, POINT_FRAGMENT)
  const points = new THREE.Points(pointGeo, pointMaterial)
  points.renderOrder = 1 // always after the lines, so solid balls sit on top of them
  return { points, lines, pointGeo, lineGeo, pointMaterial, dim, lit }
}
