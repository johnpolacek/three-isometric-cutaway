import * as THREE from "three"
import type { RoomBox } from "./cutaway"
import type { TextureBundle } from "./textures"

export type RoomId = "tavern" | "crypt" | "alchemist"

export interface BuiltRoom {
  group: THREE.Group
  box: RoomBox
  update: (t: number) => void
  dispose: () => void
}

function addBox(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  cast = true,
  receive = true,
) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat)
  m.position.set(x, y, z)
  m.castShadow = cast
  m.receiveShadow = receive
  parent.add(m)
  return m
}

function addCyl(
  parent: THREE.Object3D,
  rt: number,
  rb: number,
  h: number,
  segs: number,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  cast = true,
  receive = true,
) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, segs), mat)
  m.position.set(x, y, z)
  m.castShadow = cast
  m.receiveShadow = receive
  parent.add(m)
  return m
}

/** Builds a 4-walled room shell + ceiling beams so orbiting 360° always has real walls and a roof to cut away. */
function buildShell(
  group: THREE.Group,
  W: number,
  H: number,
  D: number,
  wallT: number,
  wallMat: THREE.Material,
  wainscotMat: THREE.Material,
  beamMat: THREE.Material,
  roofMat: THREE.Material,
  wainscotH = 1.05,
) {
  const hw = W / 2
  const hd = D / 2
  // 4 outer walls sitting flush outside [-hw..hw, 0..H, -hd..hd]
  addBox(group, W + wallT * 2, H, wallT, wallMat, 0, H / 2, -hd - wallT / 2)
  addBox(group, W + wallT * 2, H, wallT, wallMat, 0, H / 2, hd + wallT / 2)
  addBox(group, wallT, H, D, wallMat, -hw - wallT / 2, H / 2, 0)
  addBox(group, wallT, H, D, wallMat, hw + wallT / 2, H / 2, 0)

  // Proud interior wainscoting & timber trim on ALL 4 walls (proves why wallTrim inset matters!)
  const trimT = 0.08
  if (wainscotH > 0) {
    addBox(group, W - 0.02, wainscotH, trimT, wainscotMat, 0, wainscotH / 2, -hd + trimT / 2)
    addBox(group, W - 0.02, wainscotH, trimT, wainscotMat, 0, wainscotH / 2, hd - trimT / 2)
    addBox(group, trimT, wainscotH, D - 0.02, wainscotMat, -hw + trimT / 2, wainscotH / 2, 0)
    addBox(group, trimT, wainscotH, D - 0.02, wainscotMat, hw - trimT / 2, wainscotH / 2, 0)
    // Rail cap along top of wainscoting
    const railH = 0.06
    addBox(group, W, railH, trimT + 0.04, beamMat, 0, wainscotH + railH / 2, -hd + (trimT + 0.04) / 2)
    addBox(group, W, railH, trimT + 0.04, beamMat, 0, wainscotH + railH / 2, hd - (trimT + 0.04) / 2)
    addBox(group, trimT + 0.04, railH, D, beamMat, -hw + (trimT + 0.04) / 2, wainscotH + railH / 2, 0)
    addBox(group, trimT + 0.04, railH, D, beamMat, hw - (trimT + 0.04) / 2, wainscotH + railH / 2, 0)
  }

  // Corner timber posts (tucked inside wallTrim so the clipped front corner never leaves a sliver)
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addBox(group, 0.16, H, 0.16, beamMat, sx * (hw - 0.02), H / 2, sz * (hd - 0.02))
    }
  }

  // Ceiling rafters + solid roof slab (cuts away cleanly; toggling clipShadows shows why clipShadows=true matters!)
  for (let z = -hd + 0.8; z <= hd - 0.8; z += 1.6) {
    addBox(group, W + 0.2, 0.22, 0.2, beamMat, 0, H - 0.12, z)
  }
  addBox(group, W + wallT * 2 + 0.2, 0.22, D + wallT * 2 + 0.2, roofMat, 0, H + 0.11, 0)
}

function buildBookshelf(group: THREE.Group, x: number, z: number, rotY: number, woodMat: THREE.Material, bookColors: string[]) {
  const shelf = new THREE.Group()
  shelf.position.set(x, 0, z)
  shelf.rotation.y = rotY
  const W = 1.6
  const H = 2.25
  const D = 0.36
  addBox(shelf, W, H, 0.04, woodMat, 0, H / 2, -D / 2 + 0.02)
  addBox(shelf, 0.06, H, D, woodMat, -W / 2 + 0.03, H / 2, 0)
  addBox(shelf, 0.06, H, D, woodMat, W / 2 - 0.03, H / 2, 0)
  const levels = [0.1, 0.56, 1.02, 1.48, 1.94, H - 0.03]
  for (const ly of levels) addBox(shelf, W, 0.05, D, woodMat, 0, ly, 0)

  let seed = Math.abs(Math.round(x * 31 + z * 17)) + 3
  const next = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 4294967296
  }
  const bookMats = bookColors.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.78 }))
  for (let row = 0; row < 4; row++) {
    const base = levels[row] + 0.025
    let bx = -W / 2 + 0.11
    while (bx < W / 2 - 0.13) {
      if (next() < 0.14) {
        bx += 0.09
        continue
      }
      const bw = 0.045 + next() * 0.04
      const bh = 0.22 + next() * 0.14
      const bd = 0.22 + next() * 0.06
      const mat = bookMats[Math.floor(next() * bookMats.length)]
      addBox(shelf, bw, bh, bd, mat, bx + bw / 2, base + bh / 2, 0.02)
      bx += bw + 0.012
    }
  }
  group.add(shelf)
}

function buildTavern(tex: TextureBundle): BuiltRoom {
  const group = new THREE.Group()
  const W = 7.2
  const H = 3.45
  const D = 6.2
  const wallT = 0.34

  const floorMat = new THREE.MeshStandardMaterial({ map: tex.woodPlanks, bumpMap: tex.woodBump, bumpScale: 0.02, roughness: 0.78 })
  const wallMat = new THREE.MeshStandardMaterial({ map: tex.plaster, bumpMap: tex.plasterBump, bumpScale: 0.015, roughness: 0.9, side: THREE.DoubleSide })
  const darkWood = new THREE.MeshStandardMaterial({ color: "#4a301e", roughness: 0.76, side: THREE.DoubleSide })
  const oakWood = new THREE.MeshStandardMaterial({ color: "#6d4629", roughness: 0.72 })
  const stoneMat = new THREE.MeshStandardMaterial({ map: tex.stoneWall, bumpMap: tex.stoneWallBump, bumpScale: 0.03, roughness: 0.92, side: THREE.DoubleSide })
  const ironMat = new THREE.MeshStandardMaterial({ color: "#2d2c2e", roughness: 0.45, metalness: 0.78 })
  const brassMat = new THREE.MeshStandardMaterial({ color: "#c99744", roughness: 0.32, metalness: 0.85 })
  const rugMat = new THREE.MeshStandardMaterial({ map: tex.rug, roughness: 0.96 })
  const roofMat = new THREE.MeshStandardMaterial({ color: "#36251a", roughness: 0.95, side: THREE.DoubleSide })
  const parchmentMat = new THREE.MeshStandardMaterial({ color: "#ebe0c5", roughness: 0.88 })

  // Floor
  addBox(group, W + wallT * 2, 0.14, D + wallT * 2, floorMat, 0, -0.07, 0, false, true)
  buildShell(group, W, H, D, wallT, wallMat, darkWood, darkWood, roofMat, 1.05)

  // Rug in center
  addBox(group, 3.6, 0.02, 2.7, rugMat, -0.25, 0.01, 0.25, false, true)

  // Stone hearth on -Z wall
  addBox(group, 2.0, 2.35, 0.65, stoneMat, -1.2, 1.175, -D / 2 + 0.34)
  addBox(group, 1.2, 1.15, 0.55, stoneMat, -1.2, 2.9, -D / 2 + 0.32)
  addBox(group, 2.2, 0.14, 0.78, darkWood, -1.2, 1.56, -D / 2 + 0.42) // mantle
  addBox(group, 2.25, 0.08, 0.92, stoneMat, -1.2, 0.04, -D / 2 + 0.5, false, true) // hearthstone apron
  // Firebox recess dark backing + logs + glowing coals
  addBox(group, 1.05, 0.92, 0.06, new THREE.MeshStandardMaterial({ color: "#140b08", roughness: 1 }), -1.2, 0.5, -D / 2 + 0.64, false, true)
  addCyl(group, 0.07, 0.07, 0.68, 8, darkWood, -1.2, 0.14, -D / 2 + 0.74).rotation.z = Math.PI / 2.2
  addCyl(group, 0.06, 0.06, 0.58, 8, darkWood, -1.16, 0.19, -D / 2 + 0.72).rotation.z = -Math.PI / 2.5

  // Animated hearth flame + warm point light
  const flameMat = new THREE.MeshBasicMaterial({ color: "#ff8c2e" })
  const flameCoreMat = new THREE.MeshBasicMaterial({ color: "#fff0a8" })
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.56, 7), flameMat)
  flame.position.set(-1.2, 0.42, -D / 2 + 0.74)
  flame.userData.noCap = true
  const flameCore = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.34, 7), flameCoreMat)
  flameCore.position.set(-1.2, 0.36, -D / 2 + 0.76)
  flameCore.userData.noCap = true
  group.add(flame, flameCore)
  const hearthLight = new THREE.PointLight("#ff8b38", 16, 9, 1.6)
  hearthLight.position.set(-1.2, 0.68, -D / 2 + 1.05)
  group.add(hearthLight)

  // Heavy oak tavern table + benches
  const tx = -0.25
  const tz = 0.3
  addBox(group, 2.35, 0.09, 1.15, oakWood, tx, 0.78, tz)
  for (const lx of [-0.95, 0.95]) {
    for (const lz of [-0.42, 0.42]) {
      addBox(group, 0.1, 0.76, 0.1, darkWood, tx + lx, 0.38, tz + lz)
    }
  }
  addBox(group, 1.9, 0.07, 0.08, darkWood, tx, 0.22, tz)
  // Two benches
  for (const bz of [-0.95, 0.95]) {
    addBox(group, 1.85, 0.06, 0.34, oakWood, tx, 0.46, tz + bz)
    addBox(group, 0.08, 0.44, 0.28, darkWood, tx - 0.7, 0.22, tz + bz)
    addBox(group, 0.08, 0.44, 0.28, darkWood, tx + 0.7, 0.22, tz + bz)
  }
  // Table props: open map/ledger, brass candlestick, pewter tankards
  const mapMesh = addBox(group, 0.62, 0.015, 0.44, parchmentMat, tx - 0.22, 0.835, tz - 0.04, false, true)
  mapMesh.rotation.y = 0.14
  addCyl(group, 0.07, 0.09, 0.03, 10, brassMat, tx + 0.55, 0.84, tz - 0.15)
  addCyl(group, 0.025, 0.028, 0.16, 8, parchmentMat, tx + 0.55, 0.93, tz - 0.15)
  const candleFlame = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 8), flameCoreMat)
  candleFlame.position.set(tx + 0.55, 1.03, tz - 0.15)
  group.add(candleFlame)
  const candleLight = new THREE.PointLight("#ffbe6b", 4.5, 4.5, 1.8)
  candleLight.position.set(tx + 0.55, 1.15, tz - 0.15)
  group.add(candleLight)
  addCyl(group, 0.05, 0.055, 0.14, 10, ironMat, tx - 0.72, 0.89, tz + 0.22)
  addCyl(group, 0.05, 0.055, 0.14, 10, ironMat, tx + 0.22, 0.89, tz + 0.28)

  // Bookshelves along -X and +X walls (so orbiting always reveals furniture on the kept walls)
  const books = ["#7e2922", "#2b4a5e", "#4d6435", "#94682b", "#5c3b5e", "#3d332a"]
  buildBookshelf(group, -W / 2 + 0.24, -1.1, Math.PI / 2, darkWood, books)
  buildBookshelf(group, -W / 2 + 0.24, 1.15, Math.PI / 2, darkWood, books)
  buildBookshelf(group, 1.55, -D / 2 + 0.24, 0, darkWood, books)

  // Corner barrels + tavern bar counter on +X side
  addBox(group, 0.72, 1.04, 2.5, darkWood, W / 2 - 0.95, 0.52, 0.65)
  addBox(group, 0.84, 0.08, 2.62, oakWood, W / 2 - 0.95, 1.06, 0.65)
  for (const [bx, bz] of [
    [W / 2 - 0.55, -1.65],
    [W / 2 - 0.55, -2.3],
    [-W / 2 + 0.65, D / 2 - 0.65],
  ]) {
    addCyl(group, 0.26, 0.24, 0.76, 12, oakWood, bx, 0.38, bz)
    addCyl(group, 0.275, 0.275, 0.05, 12, ironMat, bx, 0.18, bz)
    addCyl(group, 0.275, 0.275, 0.05, 12, ironMat, bx, 0.58, bz)
  }

  // Hanging iron chandelier (slices off nicely at lower cut heights!)
  const chanY = 2.65
  addCyl(group, 0.025, 0.025, H - chanY, 8, ironMat, tx, chanY + (H - chanY) / 2, tz)
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.03, 8, 24), ironMat)
  ring.rotation.x = Math.PI / 2
  ring.position.set(tx, chanY, tz)
  ring.castShadow = true
  group.add(ring)
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2
    const cx = tx + Math.cos(a) * 0.55
    const cz = tz + Math.sin(a) * 0.55
    addCyl(group, 0.02, 0.022, 0.12, 6, parchmentMat, cx, chanY + 0.07, cz, false, false)
    const cf = new THREE.Mesh(new THREE.SphereGeometry(0.024, 6, 6), flameCoreMat)
    cf.position.set(cx, chanY + 0.15, cz)
    group.add(cf)
  }

  // Framed wall paintings / banners on +Z wall (demonstrates near-wall trim clipping)
  addBox(group, 1.15, 0.85, 0.07, darkWood, 0.2, 1.85, D / 2 - 0.04)
  addBox(group, 0.98, 0.68, 0.08, new THREE.MeshStandardMaterial({ color: "#3d5563", roughness: 0.7 }), 0.2, 1.85, D / 2 - 0.05)

  return {
    group,
    box: { min: [-W / 2, 0, -D / 2], max: [W / 2, H, D / 2] },
    update(t: number) {
      const flicker = Math.sin(t * 7.3) * 0.12 + Math.sin(t * 13.7) * 0.06
      flame.scale.set(1 + flicker * 0.4, 1 + flicker * 0.9, 1 + flicker * 0.4)
      flameCore.scale.set(1 - flicker * 0.3, 1 + flicker * 0.6, 1 - flicker * 0.3)
      hearthLight.intensity = 15.5 + flicker * 14
      candleLight.intensity = 4.3 + Math.sin(t * 9.1) * 0.45
    },
    dispose() {
      disposeGroup(group)
    },
  }
}

function buildCrypt(tex: TextureBundle): BuiltRoom {
  const group = new THREE.Group()
  const W = 7.6
  const H = 3.7
  const D = 7.6
  const wallT = 0.4

  const floorMat = new THREE.MeshStandardMaterial({ map: tex.flagstone, bumpMap: tex.flagstoneBump, bumpScale: 0.035, roughness: 0.88 })
  const wallMat = new THREE.MeshStandardMaterial({ map: tex.stoneWall, bumpMap: tex.stoneWallBump, bumpScale: 0.04, roughness: 0.92, side: THREE.DoubleSide })
  const darkStone = new THREE.MeshStandardMaterial({ color: "#434347", roughness: 0.86, side: THREE.DoubleSide })
  const paleStone = new THREE.MeshStandardMaterial({ color: "#8c8b85", roughness: 0.8, side: THREE.DoubleSide })
  const ironMat = new THREE.MeshStandardMaterial({ color: "#282a2e", roughness: 0.42, metalness: 0.8 })
  const bannerMat = new THREE.MeshStandardMaterial({ color: "#4f2230", roughness: 0.94, side: THREE.DoubleSide })
  const goldMat = new THREE.MeshStandardMaterial({ color: "#c99c47", roughness: 0.3, metalness: 0.86 })
  const roofMat = new THREE.MeshStandardMaterial({ color: "#2d2d30", roughness: 0.96, side: THREE.DoubleSide })

  addBox(group, W + wallT * 2, 0.16, D + wallT * 2, floorMat, 0, -0.08, 0, false, true)
  buildShell(group, W, H, D, wallT, wallMat, darkStone, darkStone, roofMat, 0.65)

  // Raised central dais & carved sarcophagus
  addBox(group, 3.3, 0.16, 4.1, darkStone, 0, 0.08, 0)
  addBox(group, 2.7, 0.16, 3.5, paleStone, 0, 0.24, 0)
  addBox(group, 1.15, 0.72, 2.25, paleStone, 0, 0.68, 0)
  addBox(group, 1.28, 0.14, 2.38, darkStone, 0, 1.09, 0)
  addBox(group, 0.18, 0.08, 1.45, goldMat, 0, 1.18, 0)
  addBox(group, 0.72, 0.08, 0.18, goldMat, 0, 1.18, -0.25)

  // Four fluted columns with bases & capitals
  for (const sx of [-2.35, 2.35]) {
    for (const sz of [-2.35, 2.35]) {
      addBox(group, 0.72, 0.24, 0.72, darkStone, sx, 0.12, sz)
      addCyl(group, 0.24, 0.27, H - 0.56, 12, paleStone, sx, 0.24 + (H - 0.56) / 2, sz)
      addBox(group, 0.72, 0.24, 0.72, darkStone, sx, H - 0.2, sz)
    }
  }

  // Four glowing iron braziers around the dais
  const flames: THREE.Mesh[] = []
  const lights: THREE.PointLight[] = []
  const emberMat = new THREE.MeshBasicMaterial({ color: "#ff9038" })
  const positions: [number, number][] = [
    [-1.6, -1.95],
    [1.6, -1.95],
    [-1.6, 1.95],
    [1.6, 1.95],
  ]
  for (const [bx, bz] of positions) {
    addCyl(group, 0.22, 0.12, 0.78, 8, ironMat, bx, 0.39, bz)
    addCyl(group, 0.34, 0.18, 0.22, 8, ironMat, bx, 0.86, bz)
    const f = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), emberMat)
    f.position.set(bx, 1.06, bz)
    f.userData.noCap = true
    group.add(f)
    flames.push(f)
    const l = new THREE.PointLight("#ff8b3d", 8.5, 7, 1.7)
    l.position.set(bx, 1.35, bz)
    group.add(l)
    lights.push(l)
  }

  // Wall banners on all 4 sides
  addBox(group, 0.85, 1.65, 0.06, bannerMat, 0, 1.95, -D / 2 + 0.05)
  addBox(group, 0.85, 1.65, 0.06, bannerMat, 0, 1.95, D / 2 - 0.05)
  addBox(group, 0.06, 1.65, 0.85, bannerMat, -W / 2 + 0.05, 1.95, 0)
  addBox(group, 0.06, 1.65, 0.85, bannerMat, W / 2 - 0.05, 1.95, 0)

  return {
    group,
    box: { min: [-W / 2, 0, -D / 2], max: [W / 2, H, D / 2] },
    update(t: number) {
      flames.forEach((f, i) => {
        const s = 1 + Math.sin(t * 6.5 + i * 1.9) * 0.16
        f.scale.set(s, 1.3 * s, s)
        f.rotation.y = t * 1.2 + i
        lights[i].intensity = 8.2 + Math.sin(t * 7.8 + i * 2.1) * 1.6
      })
    },
    dispose() {
      disposeGroup(group)
    },
  }
}

function buildAlchemist(tex: TextureBundle): BuiltRoom {
  const group = new THREE.Group()
  const W = 6.6
  const H = 3.4
  const D = 6.0
  const wallT = 0.34

  const floorMat = new THREE.MeshStandardMaterial({ map: tex.checkerFloor, roughness: 0.72 })
  const wallMat = new THREE.MeshStandardMaterial({ map: tex.plaster, bumpMap: tex.plasterBump, bumpScale: 0.015, roughness: 0.88, side: THREE.DoubleSide })
  const walnut = new THREE.MeshStandardMaterial({ color: "#442c1d", roughness: 0.72, side: THREE.DoubleSide })
  const oak = new THREE.MeshStandardMaterial({ color: "#754e2e", roughness: 0.7 })
  const brass = new THREE.MeshStandardMaterial({ color: "#d4a64a", roughness: 0.25, metalness: 0.9 })
  const roofMat = new THREE.MeshStandardMaterial({ color: "#34241a", roughness: 0.94, side: THREE.DoubleSide })

  addBox(group, W + wallT * 2, 0.14, D + wallT * 2, floorMat, 0, -0.07, 0, false, true)
  buildShell(group, W, H, D, wallT, wallMat, walnut, walnut, roofMat, 0.95)

  // Central alchemy workbench
  addBox(group, 2.5, 0.88, 1.05, walnut, 0, 0.44, -0.2)
  addBox(group, 2.66, 0.08, 1.18, oak, 0, 0.92, -0.2)

  // Glowing potion flasks
  const potionColors = ["#44e3a8", "#65b7ff", "#ffaa44", "#c76bff", "#ff5c7a"]
  const flaskPositions: [number, number, number][] = [
    [-0.95, 1.06, -0.4],
    [-0.72, 1.04, -0.15],
    [-0.5, 1.08, -0.42],
    [0.68, 1.05, -0.35],
    [0.92, 1.07, -0.08],
  ]
  flaskPositions.forEach(([fx, fy, fz], i) => {
    const col = potionColors[i % potionColors.length]
    const glassMat = new THREE.MeshStandardMaterial({
      color: col,
      emissive: col,
      emissiveIntensity: 0.65,
      roughness: 0.15,
      metalness: 0.1,
    })
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.095, 12, 12), glassMat)
    bulb.position.set(fx, fy, fz)
    bulb.castShadow = true
    group.add(bulb)
    addCyl(group, 0.032, 0.038, 0.12, 8, glassMat, fx, fy + 0.1, fz, false, false)
  })
  const brewLight = new THREE.PointLight("#54e6b2", 6.5, 5.5, 1.8)
  brewLight.position.set(-0.6, 1.4, -0.25)
  group.add(brewLight)

  // Animated brass armillary sphere / orrery on the workbench
  const orrery = new THREE.Group()
  orrery.position.set(0.12, 1.46, -0.18)
  addCyl(group, 0.14, 0.18, 0.06, 12, brass, 0.12, 0.99, -0.18)
  addCyl(group, 0.03, 0.04, 0.34, 8, brass, 0.12, 1.18, -0.18)
  const r1 = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.018, 8, 28), brass)
  r1.userData.noCap = true
  const r2 = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.015, 8, 24), brass)
  r2.userData.noCap = true
  const core = new THREE.Mesh(
    new THREE.SphereGeometry(0.065, 12, 12),
    new THREE.MeshStandardMaterial({ color: "#ffd87a", emissive: "#ffb33b", emissiveIntensity: 1.1, roughness: 0.2 }),
  )
  core.userData.noCap = true
  orrery.add(r1, r2, core)
  group.add(orrery)

  // Apothecary bookshelves & specimen crates
  const books = ["#2a5c58", "#6d334c", "#8f672b", "#2f446b", "#5c4d3c"]
  buildBookshelf(group, -1.65, -D / 2 + 0.24, 0, walnut, books)
  buildBookshelf(group, 1.65, -D / 2 + 0.24, 0, walnut, books)
  buildBookshelf(group, -W / 2 + 0.24, 0.4, Math.PI / 2, walnut, books)

  // Crates & stool
  addBox(group, 0.65, 0.65, 0.65, oak, W / 2 - 0.65, 0.325, -1.8)
  addBox(group, 0.52, 0.52, 0.52, oak, W / 2 - 0.62, 0.91, -1.78).rotation.y = 0.25
  addBox(group, 0.72, 0.62, 0.72, walnut, W / 2 - 0.72, 0.31, 1.7)
  addCyl(group, 0.22, 0.22, 0.06, 12, oak, 0.15, 0.54, 1.05)
  addCyl(group, 0.04, 0.06, 0.52, 8, walnut, 0.15, 0.26, 1.05)

  return {
    group,
    box: { min: [-W / 2, 0, -D / 2], max: [W / 2, H, D / 2] },
    update(t: number) {
      r1.rotation.y = t * 0.55
      r1.rotation.x = Math.sin(t * 0.35) * 0.4
      r2.rotation.z = -t * 0.85
      r2.rotation.x = Math.PI / 3
      brewLight.intensity = 6.0 + Math.sin(t * 3.1) * 1.1
    },
    dispose() {
      disposeGroup(group)
    },
  }
}

function disposeGroup(group: THREE.Group) {
  const mats = new Set<THREE.Material>()
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose()
      for (const m of Array.isArray(obj.material) ? obj.material : [obj.material]) {
        if (m) mats.add(m)
      }
    }
  })
  for (const m of mats) m.dispose()
}

export function buildRoom(id: RoomId, tex: TextureBundle): BuiltRoom {
  if (id === "crypt") return buildCrypt(tex)
  if (id === "alchemist") return buildAlchemist(tex)
  return buildTavern(tex)
}
