import * as THREE from "three"

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export interface TextureBundle {
  woodPlanks: THREE.CanvasTexture
  woodBump: THREE.CanvasTexture
  plaster: THREE.CanvasTexture
  plasterBump: THREE.CanvasTexture
  flagstone: THREE.CanvasTexture
  flagstoneBump: THREE.CanvasTexture
  stoneWall: THREE.CanvasTexture
  stoneWallBump: THREE.CanvasTexture
  rug: THREE.CanvasTexture
  checkerFloor: THREE.CanvasTexture
  dispose(): void
}

function wrap(tex: THREE.CanvasTexture, rx: number, ry: number, srgb = true) {
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(rx, ry)
  tex.anisotropy = 4
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
  return tex
}

function makeCanvas(w: number, h: number) {
  const c = document.createElement("canvas")
  c.width = w
  c.height = h
  return [c, c.getContext("2d")!] as const
}

function buildWoodPlanks(): [THREE.CanvasTexture, THREE.CanvasTexture] {
  const [c, g] = makeCanvas(512, 512)
  const [bc, bg] = makeCanvas(512, 512)
  const rand = mulberry32(101)
  const rows = 8
  const rowH = 512 / rows

  g.fillStyle = "#5a3d28"
  g.fillRect(0, 0, 512, 512)
  bg.fillStyle = "#888888"
  bg.fillRect(0, 0, 512, 512)

  for (let r = 0; r < rows; r++) {
    const y = r * rowH
    const offset = Math.floor(rand() * 256)
    for (let seg = -1; seg < 3; seg++) {
      const x = seg * 256 + offset
      const w = 256
      const shade = (rand() - 0.5) * 26
      const red = Math.round(104 + shade)
      const grn = Math.round(70 + shade * 0.72)
      const blu = Math.round(44 + shade * 0.48)
      g.fillStyle = `rgb(${red},${grn},${blu})`
      g.fillRect(x, y + 1, w - 2, rowH - 2)

      // Subtle wood grain streaks
      for (let k = 0; k < 28; k++) {
        const gy = y + 3 + rand() * (rowH - 6)
        const alpha = 0.05 + rand() * 0.1
        g.fillStyle = rand() > 0.5 ? `rgba(38,20,10,${alpha})` : `rgba(170,126,82,${alpha * 0.7})`
        g.fillRect(x + 1, gy, w - 3, 1 + rand() * 2)
        bg.fillStyle = `rgba(155,155,155,${alpha * 1.4})`
        bg.fillRect(x + 1, gy, w - 3, 1.5)
      }

      // Plank seams (dark in albedo & recessed in bump)
      g.fillStyle = "rgba(22,13,8,0.8)"
      g.fillRect(x, y, w, 2.2)
      g.fillRect(x, y, 2, rowH)
      bg.fillStyle = "#181818"
      bg.fillRect(x, y, w, 3)
      bg.fillRect(x, y, 2.5, rowH)
    }
  }
  return [wrap(new THREE.CanvasTexture(c), 2.5, 2.5, true), wrap(new THREE.CanvasTexture(bc), 2.5, 2.5, false)]
}

function buildPlaster(): [THREE.CanvasTexture, THREE.CanvasTexture] {
  const [c, g] = makeCanvas(512, 512)
  const [bc, bg] = makeCanvas(512, 512)
  const rand = mulberry32(202)
  g.fillStyle = "#d8c7af"
  g.fillRect(0, 0, 512, 512)
  bg.fillStyle = "#808080"
  bg.fillRect(0, 0, 512, 512)

  for (let i = 0; i < 650; i++) {
    const x = rand() * 512
    const y = rand() * 512
    const rad = 8 + rand() * 44
    const warm = rand() > 0.45
    const a = 0.02 + rand() * 0.045
    g.fillStyle = warm ? `rgba(158,132,102,${a})` : `rgba(244,234,218,${a})`
    g.beginPath()
    g.arc(x, y, rad, 0, Math.PI * 2)
    g.fill()

    const v = warm ? 112 : 148
    bg.fillStyle = `rgba(${v},${v},${v},${a * 2})`
    bg.beginPath()
    bg.arc(x, y, rad * 0.7, 0, Math.PI * 2)
    bg.fill()
  }
  return [wrap(new THREE.CanvasTexture(c), 1.6, 1.2, true), wrap(new THREE.CanvasTexture(bc), 1.6, 1.2, false)]
}

function buildFlagstone(seed: number, baseRgb: [number, number, number], cols: number, rows: number, repX: number, repY: number): [THREE.CanvasTexture, THREE.CanvasTexture] {
  const [c, g] = makeCanvas(512, 512)
  const [bc, bg] = makeCanvas(512, 512)
  const rand = mulberry32(seed)
  g.fillStyle = "#2b2824"
  g.fillRect(0, 0, 512, 512)
  bg.fillStyle = "#222222"
  bg.fillRect(0, 0, 512, 512)

  const cellW = 512 / cols
  const cellH = 512 / rows
  for (let r = 0; r < rows; r++) {
    const stag = (r % 2) * (cellW * 0.5)
    for (let col = -1; col <= cols; col++) {
      const x = col * cellW + stag + 3
      const y = r * cellH + 3
      const w = cellW - 6
      const h = cellH - 6
      const d = (rand() - 0.5) * 28
      const R = Math.max(20, Math.min(240, Math.round(baseRgb[0] + d)))
      const G = Math.max(20, Math.min(240, Math.round(baseRgb[1] + d)))
      const B = Math.max(20, Math.min(240, Math.round(baseRgb[2] + d * 0.9)))
      g.fillStyle = `rgb(${R},${G},${B})`
      g.fillRect(x, y, w, h)

      const bv = Math.round(135 + (rand() - 0.5) * 35)
      bg.fillStyle = `rgb(${bv},${bv},${bv})`
      bg.fillRect(x, y, w, h)

      for (let s = 0; s < 16; s++) {
        const sx = x + rand() * w
        const sy = y + rand() * h
        const sr = 4 + rand() * 14
        const a = 0.05 + rand() * 0.08
        g.fillStyle = rand() > 0.5 ? `rgba(20,18,16,${a})` : `rgba(215,210,198,${a * 0.7})`
        g.beginPath()
        g.arc(sx, sy, sr, 0, Math.PI * 2)
        g.fill()
      }
    }
  }
  return [wrap(new THREE.CanvasTexture(c), repX, repY, true), wrap(new THREE.CanvasTexture(bc), repX, repY, false)]
}

function buildRug(): THREE.CanvasTexture {
  const [c, g] = makeCanvas(512, 512)
  g.fillStyle = "#6c2320"
  g.fillRect(0, 0, 512, 512)
  // Borders
  g.strokeStyle = "#c99a4d"
  g.lineWidth = 14
  g.strokeRect(24, 24, 464, 464)
  g.strokeStyle = "#2b1c18"
  g.lineWidth = 6
  g.strokeRect(46, 46, 420, 420)
  g.strokeStyle = "#b77f3c"
  g.lineWidth = 5
  g.strokeRect(62, 62, 388, 388)
  // Central diamond motif
  g.fillStyle = "#8a2d25"
  g.beginPath()
  g.moveTo(256, 118)
  g.lineTo(394, 256)
  g.lineTo(256, 394)
  g.lineTo(118, 256)
  g.closePath()
  g.fill()
  g.strokeStyle = "#d9b065"
  g.lineWidth = 6
  g.stroke()
  // Woven grain lines
  for (let y = 0; y < 512; y += 3) {
    g.fillStyle = y % 6 === 0 ? "rgba(0,0,0,0.09)" : "rgba(255,235,205,0.04)"
    g.fillRect(0, y, 512, 1.5)
  }
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

function buildCheckerFloor(): THREE.CanvasTexture {
  const [c, g] = makeCanvas(512, 512)
  const rand = mulberry32(404)
  const n = 8
  const sz = 512 / n
  for (let r = 0; r < n; r++) {
    for (let col = 0; col < n; col++) {
      const dark = (r + col) % 2 === 0
      const j = (rand() - 0.5) * 14
      g.fillStyle = dark
        ? `rgb(${Math.round(62 + j)},${Math.round(58 + j)},${Math.round(54 + j)})`
        : `rgb(${Math.round(148 + j)},${Math.round(134 + j)},${Math.round(112 + j)})`
      g.fillRect(col * sz + 1, r * sz + 1, sz - 2, sz - 2)
    }
  }
  g.strokeStyle = "rgba(25,20,16,0.65)"
  g.lineWidth = 2
  for (let i = 0; i <= n; i++) {
    g.beginPath()
    g.moveTo(i * sz, 0)
    g.lineTo(i * sz, 512)
    g.stroke()
    g.beginPath()
    g.moveTo(0, i * sz)
    g.lineTo(512, i * sz)
    g.stroke()
  }
  return wrap(new THREE.CanvasTexture(c), 2.5, 2.5, true)
}

export function createTextures(): TextureBundle {
  const [woodPlanks, woodBump] = buildWoodPlanks()
  const [plaster, plasterBump] = buildPlaster()
  const [flagstone, flagstoneBump] = buildFlagstone(303, [104, 102, 98], 4, 4, 2.2, 2.2)
  const [stoneWall, stoneWallBump] = buildFlagstone(309, [92, 90, 88], 4, 8, 2.0, 1.5)
  const rug = buildRug()
  const checkerFloor = buildCheckerFloor()

  return {
    woodPlanks,
    woodBump,
    plaster,
    plasterBump,
    flagstone,
    flagstoneBump,
    stoneWall,
    stoneWallBump,
    rug,
    checkerFloor,
    dispose() {
      for (const t of [woodPlanks, woodBump, plaster, plasterBump, flagstone, flagstoneBump, stoneWall, stoneWallBump, rug, checkerFloor]) {
        t.dispose()
      }
    },
  }
}
