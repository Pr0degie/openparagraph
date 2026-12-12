// The look the cloud started with (ADR 012): every law a glowing point, every
// reference a faint line, on near-black. "Ball" is the same geometry with
// another material state: solid shaded spheres that hide what is behind them.

import * as THREE from 'three'
import { buildMeshes } from '../cloud/geometry'
import type { Look, LookHost } from './look'

const BACKGROUND = 0x060a0c

export function createClassic(host: LookHost, ball: boolean): Look {
  const { renderer, camera } = host
  const uBall = { value: 0 }
  const meshes = buildMeshes(host.data, { ...host.uniforms, uBall }, host.dim)
  const scene = new THREE.Scene()
  scene.add(meshes.lines, meshes.points)

  const setBall = (on: boolean) => {
    const material = meshes.pointMaterial
    uBall.value = on ? 1 : 0
    material.blending = on ? THREE.NormalBlending : THREE.AdditiveBlending
    material.depthTest = on
    material.depthWrite = on
    material.needsUpdate = true
  }
  setBall(ball)

  return {
    theme: 'dark',
    render() {
      renderer.setRenderTarget(null)
      renderer.autoClear = true
      renderer.setClearColor(BACKGROUND, 1)
      renderer.render(scene, camera)
    },
    resize() {},
    selectionChanged() {
      // the lines carry the flag once per vertex, four to a reference
      for (let k = 0; k < host.lit.length; k++) meshes.lit.fill(host.lit[k], k * 4, k * 4 + 4)
      meshes.pointGeo.attributes.aDim.needsUpdate = true
      meshes.lineGeo.attributes.aLit.needsUpdate = true
    },
    dispose() {
      meshes.pointGeo.dispose()
      meshes.lineGeo.dispose()
      meshes.pointMaterial.dispose()
      ;(meshes.lines.material as THREE.Material).dispose()
    },
    morph(name) {
      if (name !== 'light' && name !== 'ball') return false
      setBall(name === 'ball')
      return true
    },
  }
}
