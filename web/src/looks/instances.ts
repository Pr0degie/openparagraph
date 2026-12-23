// Instanced geometry for looks that draw a law as a quad and a reference as a
// strip. The per-instance attribute names are the ones COMMON in shaders.ts
// expects, so `place()` gives a law's (or a reference's source end's) position
// and `placeAt(aOtherStart, aOther, aOtherHome, aOtherFlat, aOtherSeed)` the
// far end's. The per-vertex shape comes from the look and must not be called
// `position` — that name is the law's resting place here.
//
// Mind the limit of 16 vertex attributes: a `ShaderMaterial` also declares
// three's own `normal` and `uv`, and the browser counts declared attributes,
// used or not. `referenceInstances` with `stripShape` already fills all 16 —
// one more and the program fails to link ("Too many attributes"). All three
// organic looks therefore draw their references with a `RawShaderMaterial` or
// drop attributes they do not need (`geometry.deleteAttribute`) and pack their
// own values into a vec4.

import * as THREE from 'three'
import type { LookHost } from './look'

const instanced = (array: Float32Array, itemSize: number) => new THREE.InstancedBufferAttribute(array, itemSize)

function shell(shape: THREE.BufferGeometry): THREE.InstancedBufferGeometry {
  const geometry = new THREE.InstancedBufferGeometry()
  geometry.setIndex(shape.index)
  for (const [name, attribute] of Object.entries(shape.attributes)) geometry.setAttribute(name, attribute)
  // laws move in the shader, so three's own culling would be wrong
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4)
  return geometry
}

/** A square of two triangles: `aCorner` runs from -1 to 1 in x and y. */
export function quadShape(): THREE.BufferGeometry {
  const shape = new THREE.BufferGeometry()
  shape.setAttribute('aCorner', new THREE.BufferAttribute(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), 2))
  shape.setIndex([0, 1, 2, 2, 1, 3])
  return shape
}

/** A ribbon of `segments` quads: `aAlong` runs 0 → 1 from source to target, `aSide` is -1 / +1. */
export function stripShape(segments: number): THREE.BufferGeometry {
  const along = new Float32Array((segments + 1) * 2)
  const side = new Float32Array((segments + 1) * 2)
  const index: number[] = []
  for (let s = 0; s <= segments; s++) {
    along[s * 2] = along[s * 2 + 1] = s / segments
    side[s * 2] = -1
    side[s * 2 + 1] = 1
    if (s < segments) index.push(s * 2, s * 2 + 1, s * 2 + 2, s * 2 + 2, s * 2 + 1, s * 2 + 3)
  }
  const shape = new THREE.BufferGeometry()
  shape.setAttribute('aAlong', new THREE.BufferAttribute(along, 1))
  shape.setAttribute('aSide', new THREE.BufferAttribute(side, 1))
  shape.setIndex(index)
  return shape
}

/**
 * One instance per law: `position`, `aStart`, `aHome`, `aFlat`, `aSeed`,
 * `aSize`, `aColor`, `aYear`, `aDim`. `aDim` wraps `host.dim`; flag `dim`
 * for upload in `selectionChanged`.
 */
export function lawInstances(
  shape: THREE.BufferGeometry,
  host: LookHost,
): { geometry: THREE.InstancedBufferGeometry; dim: THREE.InstancedBufferAttribute } {
  const { pos, start, home, flat, seed, size, color, year } = host.data
  const geometry = shell(shape)
  const dim = instanced(host.dim, 1)
  geometry.setAttribute('position', instanced(pos, 3))
  geometry.setAttribute('aStart', instanced(start, 3))
  geometry.setAttribute('aHome', instanced(home, 3))
  geometry.setAttribute('aFlat', instanced(flat, 4))
  geometry.setAttribute('aSeed', instanced(seed, 1))
  geometry.setAttribute('aSize', instanced(size, 1))
  geometry.setAttribute('aColor', instanced(color, 3))
  geometry.setAttribute('aYear', instanced(year, 1))
  geometry.setAttribute('aDim', dim)
  return { geometry, dim }
}

/**
 * One instance per reference. Source end: `position`, `aStart`, `aHome`,
 * `aFlat`, `aSeed`, `aColor`; target end: `aOther`, `aOtherStart`,
 * `aOtherHome`, `aOtherFlat`, `aOtherSeed`, `aOtherColor`. `aSizes` holds both
 * laws' sizes (source, target), `aYear` the year from which both exist,
 * `aLit` wraps `host.lit`; flag `lit` for upload in `selectionChanged`.
 */
export function referenceInstances(
  shape: THREE.BufferGeometry,
  host: LookHost,
): { geometry: THREE.InstancedBufferGeometry; lit: THREE.InstancedBufferAttribute } {
  const { edgePairs, pos, start, home, flat, seed, size, color, year } = host.data
  const m = edgePairs.length / 2
  const ends = [0, 1].map(() => ({
    pos: new Float32Array(m * 3), start: new Float32Array(m * 3), home: new Float32Array(m * 3),
    flat: new Float32Array(m * 4), seed: new Float32Array(m), color: new Float32Array(m * 3),
  }))
  const sizes = new Float32Array(m * 2)
  const years = new Float32Array(m)
  for (let k = 0; k < m; k++) {
    for (let end = 0; end < 2; end++) {
      const law = edgePairs[k * 2 + end]
      const to = ends[end]
      to.pos.set(pos.subarray(law * 3, law * 3 + 3), k * 3)
      to.start.set(start.subarray(law * 3, law * 3 + 3), k * 3)
      to.home.set(home.subarray(law * 3, law * 3 + 3), k * 3)
      to.flat.set(flat.subarray(law * 4, law * 4 + 4), k * 4)
      to.color.set(color.subarray(law * 3, law * 3 + 3), k * 3)
      to.seed[k] = seed[law]
      sizes[k * 2 + end] = size[law]
    }
    // a reference exists once both of its laws do
    years[k] = Math.max(year[edgePairs[k * 2]], year[edgePairs[k * 2 + 1]])
  }
  const [source, target] = ends
  const geometry = shell(shape)
  const lit = instanced(host.lit, 1)
  geometry.setAttribute('position', instanced(source.pos, 3))
  geometry.setAttribute('aStart', instanced(source.start, 3))
  geometry.setAttribute('aHome', instanced(source.home, 3))
  geometry.setAttribute('aFlat', instanced(source.flat, 4))
  geometry.setAttribute('aSeed', instanced(source.seed, 1))
  geometry.setAttribute('aColor', instanced(source.color, 3))
  geometry.setAttribute('aOther', instanced(target.pos, 3))
  geometry.setAttribute('aOtherStart', instanced(target.start, 3))
  geometry.setAttribute('aOtherHome', instanced(target.home, 3))
  geometry.setAttribute('aOtherFlat', instanced(target.flat, 4))
  geometry.setAttribute('aOtherSeed', instanced(target.seed, 1))
  geometry.setAttribute('aOtherColor', instanced(target.color, 3))
  geometry.setAttribute('aSizes', instanced(sizes, 2))
  geometry.setAttribute('aYear', instanced(years, 1))
  geometry.setAttribute('aLit', lit)
  return { geometry, lit }
}
