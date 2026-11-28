import * as THREE from "three"

export interface RoomBox {
  /** Minimum corner [x0, y0, z0] of the room's interior floor volume. */
  min: [number, number, number]
  /** Maximum corner [x1, y1, z1] of the room's interior ceiling volume. */
  max: [number, number, number]
}

export interface CutawayOptions {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  /** Root Object3D holding the room / world meshes to be clipped. */
  world: THREE.Object3D
  /** Interior bounds of the room to slice open. */
  room: RoomBox
  /** Thickness of the kept far walls outside the interior bounds (meters). Default: 0.36 */
  wallThickness?: number
  /** Cut inset inside the near walls so proud wainscoting/shelves do not float (meters). Default: 0.16 */
  wallTrim?: number
  /** Horizontal cut height Y (meters). Defaults to room.max[1] - 0.56. */
  cutHeight?: number
  /** Initial camera azimuth in degrees (0 = +Z, 90 = +X). Default: 45 */
  azimuth?: number
  /** Automatically flip which two near walls clip as the camera orbits. Default: true */
  autoCut?: boolean
  /** Attach clipping planes + clipShadows=true to materials so cut roofs/walls cast no phantom shadows. Default: true */
  clipShadows?: boolean
  /** Render solid stencil-buffer cross-section caps across sliced walls, chimneys, and columns. Default: true */
  solidCaps?: boolean
  /** Cross-section cap fill color. Default: "#231b16" */
  capColor?: string
  /** Render a solid architectural plinth under the cut floor. Default: true */
  plinth?: boolean
  /** Plinth base color. Default: "#2b211a" */
  plinthColor?: string
  /** Plinth top surface Y (defaults to room.min[1]). */
  plinthTop?: number
  /** Radial studio backdrop [centerColor, edgeColor]. Pass null to leave scene.background untouched. */
  surround?: [string, string] | null
}

export interface CameraFrameOptions {
  azimuth: number
  elevation: number
  distance: number
  fov: number
  targetOffset?: [number, number, number]
}

type SavedMaterialState = {
  clippingPlanes: THREE.Plane[] | null
  clipShadows: boolean
}

export interface IsometricCutaway {
  /** The active world-space clipping planes (4 vertical sides + optional horizontal top). */
  readonly planes: THREE.Plane[]
  /** Center point of the room interior. */
  readonly center: THREE.Vector3
  /** The plinth slab mesh (if created). */
  readonly plinthMesh: THREE.Mesh
  /** Update near-wall orientation from the active camera (call each frame when autoCut is enabled). */
  update(camera: THREE.Camera): void
  /** Re-scan `world` after adding or swapping meshes so new materials receive clipping planes. */
  syncMaterials(): void
  /** Set horizontal cut height Y (meters). Pass NaN/Infinity to disable top cut. */
  setCutHeight(y: number): void
  /** Set near-wall trim inset (meters). */
  setWallTrim(meters: number): void
  /** Toggle automatic near-wall flipping on orbit. */
  setAutoCut(enabled: boolean): void
  /** Toggle shadow clipping on world materials. */
  setClipShadows(enabled: boolean): void
  /** Toggle or recolor solid stencil-buffer cut caps on sliced geometry. */
  setSolidCaps(enabled: boolean, color?: string): void
  /** Toggle or recolor the diorama plinth slab. */
  setPlinth(visible: boolean, color?: string): void
  /** Update the radial studio surround colors. */
  setSurround(colors: [string, string] | null): void
  /** Set cutaway quadrant explicitly from an azimuth in degrees. */
  setAzimuth(degrees: number): void
  /** Replace the active room bounds and re-apply planes + plinth + materials. */
  setRoom(room: RoomBox, cutHeight?: number): void
  /** Compute isometric camera position & target for the active room. */
  frame(opts: CameraFrameOptions): { position: THREE.Vector3; target: THREE.Vector3; fov: number }
  /** Restore renderer, materials, and scene background, and dispose internal resources. */
  dispose(): void
}

function makeRadialSurround(inner: string, outer: string): THREE.CanvasTexture {
  const cv = document.createElement("canvas")
  cv.width = 512
  cv.height = 512
  const g = cv.getContext("2d")!
  const grad = g.createRadialGradient(256, 232, 24, 256, 256, 380)
  grad.addColorStop(0, inner)
  grad.addColorStop(1, outer)
  g.fillStyle = grad
  g.fillRect(0, 0, 512, 512)
  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/**
 * Creates a shadow-safe isometric room cutaway controller for Three.js.
 *
 * Key design choices (extracted from d20adventures.com):
 * 1. Clips the two camera-facing walls slightly *inside* the interior (`wallTrim`) so proud
 *    studs, moldings, and wall shelves never float in mid-air.
 * 2. Keeps the two far walls out to `wallThickness` so exterior masonry/framing stays solid.
 * 3. Applies `clippingPlanes` + `clipShadows = true` per material (`localClippingEnabled = true`)
 *    because Three.js omits global `renderer.clippingPlanes` from shadow maps — without this,
 *    the invisible cut-away roof still blocks directional key light.
 * 4. Adds an architectural plinth slab under the floor so the cut ground has solid thickness.
 */
export function createIsometricCutaway(options: CutawayOptions): IsometricCutaway {
  const { renderer, scene, world } = options
  let room: RoomBox = { min: [...options.room.min], max: [...options.room.max] }
  let wallThickness = options.wallThickness ?? 0.36
  let wallTrim = options.wallTrim ?? 0.16
  let cutHeight = options.cutHeight ?? room.max[1] - 0.56
  let autoCut = options.autoCut ?? true
  let clipShadows = options.clipShadows ?? true
  let solidCaps = options.solidCaps ?? true
  let plinthTop = options.plinthTop

  const initAz = THREE.MathUtils.degToRad(options.azimuth ?? 45)
  let sx = Math.sin(initAz) >= 0 ? 1 : -1
  let sz = Math.cos(initAz) >= 0 ? 1 : -1

  // 5 reusable planes: nearX, farX, nearZ, farZ, top.
  const planes: THREE.Plane[] = [
    new THREE.Plane(),
    new THREE.Plane(),
    new THREE.Plane(),
    new THREE.Plane(),
    new THREE.Plane(),
  ]

  const center = new THREE.Vector3()
  const savedMaterials = new Map<THREE.Material, SavedMaterialState>()
  const prevBackground = scene.background
  const prevLocalClipping = renderer.localClippingEnabled
  let surroundTex: THREE.CanvasTexture | null = null

  // Stencil-buffer solid cut caps for the 3 slicing planes (nearX = 0, nearZ = 2, top = 4).
  // Guard: Three.js r163+ defaults `stencil` to false on WebGLRenderer; disable caps safely if absent.
  const hasStencil = Boolean(renderer.getContextAttributes()?.stencil)
  if (solidCaps && !hasStencil) {
    console.warn("[three-isometric-cutaway] solidCaps requires WebGLRenderer({ stencil: true }); disabling cut caps.")
    solidCaps = false
  }
  const CAP_INDICES = [0, 2, 4] as const
  const capGroup = new THREE.Group()
  capGroup.name = "cutaway:caps"
  capGroup.visible = solidCaps && hasStencil
  scene.add(capGroup)

  const capPlaneGeom = new THREE.PlaneGeometry(1, 1)
  const capColor = new THREE.Color(options.capColor ?? "#231b16")

  type CapSlot = {
    planeIdx: number
    stencilRoot: THREE.Group
    backMat: THREE.MeshBasicMaterial
    frontMat: THREE.MeshBasicMaterial
    capMat: THREE.MeshStandardMaterial
    capQuad: THREE.Mesh
  }

  const capSlots: CapSlot[] = CAP_INDICES.map((planeIdx, slotNum) => {
    const order = 10 + slotNum * 10
    const backMat = new THREE.MeshBasicMaterial({
      depthWrite: false,
      depthTest: false,
      colorWrite: false,
      side: THREE.BackSide,
      clippingPlanes: [planes[planeIdx]],
      stencilWrite: true,
      stencilFunc: THREE.AlwaysStencilFunc,
      stencilFail: THREE.IncrementWrapStencilOp,
      stencilZFail: THREE.IncrementWrapStencilOp,
      stencilZPass: THREE.IncrementWrapStencilOp,
    })
    const frontMat = new THREE.MeshBasicMaterial({
      depthWrite: false,
      depthTest: false,
      colorWrite: false,
      side: THREE.FrontSide,
      clippingPlanes: [planes[planeIdx]],
      stencilWrite: true,
      stencilFunc: THREE.AlwaysStencilFunc,
      stencilFail: THREE.DecrementWrapStencilOp,
      stencilZFail: THREE.DecrementWrapStencilOp,
      stencilZPass: THREE.DecrementWrapStencilOp,
    })
    const otherPlanes = planes.filter((_, j) => j !== planeIdx)
    const capMat = new THREE.MeshStandardMaterial({
      color: capColor,
      roughness: 0.92,
      metalness: 0.04,
      clippingPlanes: otherPlanes,
      stencilWrite: true,
      stencilRef: 0,
      stencilFunc: THREE.NotEqualStencilFunc,
      stencilFail: THREE.ZeroStencilOp,
      stencilZFail: THREE.ZeroStencilOp,
      stencilZPass: THREE.ZeroStencilOp,
    })
    const stencilRoot = new THREE.Group()
    stencilRoot.name = `cutaway:stencil-${planeIdx}`
    const capQuad = new THREE.Mesh(capPlaneGeom, capMat)
    capQuad.name = `cutaway:cap-${planeIdx}`
    capQuad.renderOrder = order + 1
    capQuad.frustumCulled = false
    capQuad.onAfterRender = (r) => r.clearStencil()
    capGroup.add(stencilRoot, capQuad)
    return { planeIdx, stencilRoot, backMat, frontMat, capMat, capQuad }
  })

  const rebuildStencilMeshes = () => {
    world.updateMatrixWorld(true)
    const closedMeshes: THREE.Mesh[] = []
    world.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || obj.userData?.noCap) return
      closedMeshes.push(obj)
    })
    for (let s = 0; s < capSlots.length; s++) {
      const slot = capSlots[s]
      slot.stencilRoot.clear()
      const order = 10 + s * 10
      for (const src of closedMeshes) {
        const back = new THREE.Mesh(src.geometry, slot.backMat)
        back.matrixAutoUpdate = false
        back.matrix.copy(src.matrixWorld)
        back.renderOrder = order
        const front = new THREE.Mesh(src.geometry, slot.frontMat)
        front.matrixAutoUpdate = false
        front.matrix.copy(src.matrixWorld)
        front.renderOrder = order
        slot.stencilRoot.add(back, front)
      }
    }
  }

  const updateCapQuads = () => {
    const [x0, y0, z0] = room.min
    const [x1, y1, z1] = room.max
    const span = Math.max(x1 - x0, y1 - y0, z1 - z0) + wallThickness * 4 + 4
    const coplanar = new THREE.Vector3()
    const target = new THREE.Vector3()
    for (const slot of capSlots) {
      const p = planes[slot.planeIdx]
      const showTop = slot.planeIdx !== 4 || Number.isFinite(cutHeight)
      slot.capQuad.visible = showTop
      slot.stencilRoot.visible = showTop
      if (!showTop) continue
      p.coplanarPoint(coplanar)
      // Shift along the plane to stay centered over the room.
      const offset = center.clone().sub(coplanar)
      const distAlongNormal = offset.dot(p.normal)
      coplanar.addScaledVector(offset, 1).addScaledVector(p.normal, -distAlongNormal)
      slot.capQuad.position.copy(coplanar)
      // Face outward along -plane.normal (toward the cut-open viewer side).
      target.copy(coplanar).addScaledVector(p.normal, -1)
      slot.capQuad.lookAt(target)
      slot.capQuad.scale.set(span, span, 1)
    }
  }

  const plinthMat = new THREE.MeshStandardMaterial({
    color: options.plinthColor ?? "#2b211a",
    roughness: 0.94,
    metalness: 0.04,
  })
  const plinthMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), plinthMat)
  plinthMesh.name = "cutaway:plinth"
  plinthMesh.receiveShadow = true
  plinthMesh.castShadow = false
  plinthMesh.visible = options.plinth ?? true
  scene.add(plinthMesh)

  const updateCenter = () => {
    const [x0, y0, z0] = room.min
    const [x1, y1, z1] = room.max
    center.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
  }

  const updatePlanesAndPlinth = () => {
    updateCenter()
    const [x0, y0, z0] = room.min
    const [x1, , z1] = room.max
    const nearX = sx > 0 ? x1 : x0
    const farX = sx > 0 ? x0 : x1
    const nearZ = sz > 0 ? z1 : z0
    const farZ = sz > 0 ? z0 : z1

    planes[0].set(new THREE.Vector3(-sx, 0, 0), sx * nearX - wallTrim)
    planes[1].set(new THREE.Vector3(sx, 0, 0), -sx * farX + wallThickness)
    planes[2].set(new THREE.Vector3(0, 0, -sz), sz * nearZ - wallTrim)
    planes[3].set(new THREE.Vector3(0, 0, sz), -sz * farZ + wallThickness)

    if (Number.isFinite(cutHeight)) {
      planes[4].set(new THREE.Vector3(0, -1, 0), cutHeight)
    } else {
      planes[4].set(new THREE.Vector3(0, -1, 0), 1e6)
    }

    // Align architectural plinth slab precisely to the kept cut edges.
    const minX = Math.min(nearX - sx * wallTrim, farX - sx * wallThickness)
    const maxX = Math.max(nearX - sx * wallTrim, farX - sx * wallThickness)
    const minZ = Math.min(nearZ - sz * wallTrim, farZ - sz * wallThickness)
    const maxZ = Math.max(nearZ - sz * wallTrim, farZ - sz * wallThickness)
    const spanX = Math.max(0.2, maxX - minX - 0.01)
    const spanZ = Math.max(0.2, maxZ - minZ - 0.01)
    // Sit 2 cm below the interior floor surface so the plinth never z-fights with floor geometry at y0.
    const floorY = plinthTop ?? y0 - 0.02
    const depth = Math.max(0.65, Math.hypot(spanX, spanZ) * 0.065)

    plinthMesh.scale.set(spanX, depth, spanZ)
    plinthMesh.position.set((minX + maxX) / 2, floorY - depth / 2, (minZ + maxZ) / 2)
    updateCapQuads()
  }

  const applyToMaterials = () => {
    renderer.localClippingEnabled = true
    world.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
      for (const m of mats) {
        if (!m) continue
        if (!savedMaterials.has(m)) {
          savedMaterials.set(m, {
            clippingPlanes: m.clippingPlanes ? [...m.clippingPlanes] : null,
            clipShadows: m.clipShadows,
          })
        }
        m.clippingPlanes = planes
        m.clipShadows = clipShadows
        m.needsUpdate = true
      }
    })
    rebuildStencilMeshes()
  }

  const setSurround = (colors: [string, string] | null) => {
    if (surroundTex) {
      surroundTex.dispose()
      surroundTex = null
    }
    if (!colors) {
      scene.background = prevBackground
      return
    }
    surroundTex = makeRadialSurround(colors[0], colors[1])
    scene.background = surroundTex
  }

  updatePlanesAndPlinth()
  applyToMaterials()
  if (options.surround !== null) {
    setSurround(options.surround ?? ["#34241b", "#090706"])
  }

  // Small deadzone prevents flickering when orbiting directly along the X or Z axis.
  const HYSTERESIS = 0.08
  const rel = new THREE.Vector3()

  return {
    planes,
    center,
    plinthMesh,

    update(camera: THREE.Camera) {
      if (!autoCut) return
      rel.copy(camera.position).sub(center)
      let changed = false
      if (Math.abs(rel.x) > HYSTERESIS) {
        const nextSx = rel.x >= 0 ? 1 : -1
        if (nextSx !== sx) {
          sx = nextSx
          changed = true
        }
      }
      if (Math.abs(rel.z) > HYSTERESIS) {
        const nextSz = rel.z >= 0 ? 1 : -1
        if (nextSz !== sz) {
          sz = nextSz
          changed = true
        }
      }
      if (changed) updatePlanesAndPlinth()
    },

    syncMaterials() {
      applyToMaterials()
    },

    setCutHeight(y: number) {
      cutHeight = y
      updatePlanesAndPlinth()
    },

    setWallTrim(meters: number) {
      wallTrim = Math.max(0, meters)
      updatePlanesAndPlinth()
    },

    setAutoCut(enabled: boolean) {
      autoCut = enabled
    },

    setClipShadows(enabled: boolean) {
      clipShadows = enabled
      applyToMaterials()
    },

    setSolidCaps(enabled: boolean, color?: string) {
      solidCaps = enabled && hasStencil
      capGroup.visible = solidCaps
      if (color) {
        capColor.set(color)
        for (const slot of capSlots) slot.capMat.color.set(capColor)
      }
    },

    setPlinth(visible: boolean, color?: string) {
      plinthMesh.visible = visible
      if (color) plinthMat.color.set(color)
    },

    setSurround,

    setAzimuth(degrees: number) {
      const rad = THREE.MathUtils.degToRad(degrees)
      sx = Math.sin(rad) >= 0 ? 1 : -1
      sz = Math.cos(rad) >= 0 ? 1 : -1
      updatePlanesAndPlinth()
    },

    setRoom(nextRoom: RoomBox, nextCutHeight?: number) {
      room = { min: [...nextRoom.min], max: [...nextRoom.max] }
      if (nextCutHeight !== undefined) cutHeight = nextCutHeight
      updatePlanesAndPlinth()
      applyToMaterials()
    },

    frame(opts: CameraFrameOptions) {
      updateCenter()
      const az = THREE.MathUtils.degToRad(opts.azimuth)
      const el = THREE.MathUtils.degToRad(opts.elevation)
      const [ox, oy, oz] = opts.targetOffset ?? [0, -0.35, 0]
      const target = new THREE.Vector3(center.x + ox, room.min[1] + 1.0 + oy, center.z + oz)
      const position = new THREE.Vector3(
        Math.cos(el) * Math.sin(az),
        Math.sin(el),
        Math.cos(el) * Math.cos(az),
      )
        .multiplyScalar(opts.distance)
        .add(target)
      return { position, target, fov: opts.fov }
    },

    dispose() {
      for (const [m, prev] of savedMaterials.entries()) {
        m.clippingPlanes = prev.clippingPlanes
        m.clipShadows = prev.clipShadows
        m.needsUpdate = true
      }
      savedMaterials.clear()
      renderer.localClippingEnabled = prevLocalClipping
      scene.remove(plinthMesh)
      plinthMesh.geometry.dispose()
      plinthMat.dispose()
      scene.remove(capGroup)
      capPlaneGeom.dispose()
      for (const slot of capSlots) {
        slot.stencilRoot.clear()
        slot.backMat.dispose()
        slot.frontMat.dispose()
        slot.capMat.dispose()
      }
      if (surroundTex) {
        surroundTex.dispose()
        surroundTex = null
      }
      scene.background = prevBackground
    },
  }
}
