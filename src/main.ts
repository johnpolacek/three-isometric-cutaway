import * as THREE from "three"
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js"
import recipe from "../recipe.json"
import { createIsometricCutaway } from "./cutaway"
import { type BuiltRoom, buildRoom, type RoomId } from "./rooms"
import { createTextures } from "./textures"

type LightingMood = "hearth" | "moonlit" | "daylight"
type PatchQuality = "low" | "medium" | "high"

interface PatchGlobal extends Window {
  patch?: {
    quality?: PatchQuality
    addEventListener?: (type: string, fn: () => void) => void
  }
}

interface PatchBlockApi {
  progress(value: number, label?: string): void
  ready(): void
  state(changes: Record<string, number | string | boolean>): void
  readonly values: Record<string, number | string | boolean>
}

const MOODS: Record<
  LightingMood,
  {
    surround: [string, string]
    sky: string
    ground: string
    hemi: number
    keyColor: string
    keyIntensity: number
    exposure: number
  }
> = {
  hearth: {
    surround: ["#342319", "#090706"],
    sky: "#ffe4c2",
    ground: "#473325",
    hemi: 0.72,
    keyColor: "#dce6ff",
    keyIntensity: 2.35,
    exposure: 1.08,
  },
  moonlit: {
    surround: ["#182233", "#05070d"],
    sky: "#8db2e8",
    ground: "#1d2230",
    hemi: 0.62,
    keyColor: "#a6c8ff",
    keyIntensity: 2.05,
    exposure: 1.0,
  },
  daylight: {
    surround: ["#3c434d", "#141820"],
    sky: "#d6ebff",
    ground: "#695848",
    hemi: 1.05,
    keyColor: "#fff4df",
    keyIntensity: 2.85,
    exposure: 1.12,
  },
}

const state = {
  room: "tavern" as RoomId,
  cut_height: 2.75,
  auto_cut: true,
  fov: 24,
  lighting: "hearth" as LightingMood,
  wall_trim: 0.16,
  shadow_clip: true,
  solid_caps: true,
  cap_color: "#231b16",
  plinth: true,
  plinth_color: "#2b211a",
  azimuth: 45,
}

async function boot() {
  // Load Patch's official block helper from beside index.html (bundled in public/patch-block.js).
  const patchModUrl = new URL("./patch-block.js", window.location.href).href
  const { patchBlock } = (await import(/* @vite-ignore */ patchModUrl)) as {
    patchBlock: (opts: Record<string, unknown>) => PatchBlockApi
  }

  const renderer = new THREE.WebGLRenderer({ antialias: true, stencil: true, powerPreference: "high-performance" })
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.08
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  document.body.appendChild(renderer.domElement)

  const scene = new THREE.Scene()
  const world = new THREE.Group()
  world.name = "world"
  scene.add(world)

  const camera = new THREE.PerspectiveCamera(state.fov, window.innerWidth / window.innerHeight, 0.5, 250)
  const controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = true
  controls.dampingFactor = 0.08
  controls.maxPolarAngle = Math.PI * 0.46
  controls.minPolarAngle = 0.18
  controls.minDistance = 8
  controls.maxDistance = 42

  const hemi = new THREE.HemisphereLight("#ffe4c2", "#473325", 0.72)
  scene.add(hemi)

  const keyLight = new THREE.DirectionalLight("#dce6ff", 2.35)
  keyLight.castShadow = true
  keyLight.shadow.mapSize.set(2048, 2048)
  keyLight.shadow.camera.left = -7.5
  keyLight.shadow.camera.right = 7.5
  keyLight.shadow.camera.top = 7.5
  keyLight.shadow.camera.bottom = -7.5
  keyLight.shadow.camera.near = 4
  keyLight.shadow.camera.far = 48
  keyLight.shadow.bias = -0.00045
  keyLight.shadow.normalBias = 0.035
  keyLight.shadow.radius = 2.5
  scene.add(keyLight, keyLight.target)

  const textures = createTextures()
  let activeRoom: BuiltRoom = buildRoom(state.room, textures)
  world.add(activeRoom.group)

  const cutaway = createIsometricCutaway({
    renderer,
    scene,
    world,
    room: activeRoom.box,
    cutHeight: state.cut_height,
    wallTrim: state.wall_trim,
    azimuth: state.azimuth,
    autoCut: state.auto_cut,
    clipShadows: state.shadow_clip,
    solidCaps: state.solid_caps,
    capColor: state.cap_color,
    plinth: state.plinth,
    plinthColor: state.plinth_color,
    surround: MOODS[state.lighting].surround,
  })

  const positionKeyLight = (azDeg: number) => {
    const az = THREE.MathUtils.degToRad(azDeg + 68)
    const el = THREE.MathUtils.degToRad(56)
    keyLight.position
      .set(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az))
      .multiplyScalar(22)
      .add(cutaway.center)
    keyLight.target.position.copy(cutaway.center)
  }

  const applyMood = (mood: LightingMood) => {
    const m = MOODS[mood]
    hemi.color.set(m.sky)
    hemi.groundColor.set(m.ground)
    hemi.intensity = m.hemi
    keyLight.color.set(m.keyColor)
    keyLight.intensity = m.keyIntensity
    renderer.toneMappingExposure = m.exposure
    cutaway.setSurround(m.surround)
  }

  const applyFrame = () => {
    // Keep apparent room size steady as FOV narrows/widens!
    const dist = 19.2 * (Math.tan(THREE.MathUtils.degToRad(24 / 2)) / Math.tan(THREE.MathUtils.degToRad(state.fov / 2)))
    const { position, target, fov } = cutaway.frame({
      azimuth: state.azimuth,
      elevation: 34,
      distance: dist,
      fov: state.fov,
      targetOffset: [0, 0.1, 0],
    })
    camera.fov = fov
    camera.updateProjectionMatrix()
    camera.position.copy(position)
    controls.target.copy(target)
    controls.update()
    cutaway.setAzimuth(state.azimuth)
    positionKeyLight(state.azimuth)
  }

  const swapRoom = (id: RoomId) => {
    if (id === state.room) return
    state.room = id
    world.remove(activeRoom.group)
    activeRoom.dispose()
    activeRoom = buildRoom(id, textures)
    world.add(activeRoom.group)
    cutaway.setRoom(activeRoom.box, state.cut_height)
    positionKeyLight(state.azimuth)
  }

  const applyQuality = () => {
    const q: PatchQuality = (window as PatchGlobal).patch?.quality ?? "high"
    const maxDpr = q === "low" ? 1 : q === "medium" ? 1.25 : 2
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr))
    renderer.setSize(window.innerWidth, window.innerHeight)
    const mapSize = q === "low" ? 512 : q === "medium" ? 1024 : 2048
    if (keyLight.shadow.mapSize.x !== mapSize) {
      keyLight.shadow.mapSize.set(mapSize, mapSize)
      keyLight.shadow.map?.dispose()
      keyLight.shadow.map = null
    }
    keyLight.castShadow = q !== "low"
  }

  let visible = true
  let syncStandaloneUi: (() => void) | null = null

  const applyControl = (id: string, value: number | string | boolean) => {
    switch (id) {
      case "room":
        swapRoom(value as RoomId)
        break
      case "cut_height":
        state.cut_height = Number(value)
        cutaway.setCutHeight(state.cut_height)
        break
      case "auto_cut":
        state.auto_cut = Boolean(value)
        cutaway.setAutoCut(state.auto_cut)
        break
      case "fov": {
        const prevDist = camera.position.distanceTo(controls.target)
        const prevTan = Math.tan(THREE.MathUtils.degToRad(state.fov / 2))
        state.fov = Number(value)
        const nextTan = Math.tan(THREE.MathUtils.degToRad(state.fov / 2))
        const dir = camera.position.clone().sub(controls.target).normalize()
        camera.fov = state.fov
        camera.updateProjectionMatrix()
        camera.position.copy(controls.target).addScaledVector(dir, prevDist * (prevTan / nextTan))
        controls.update()
        break
      }
      case "lighting":
        state.lighting = value as LightingMood
        applyMood(state.lighting)
        break
      case "wall_trim":
        state.wall_trim = Number(value)
        cutaway.setWallTrim(state.wall_trim)
        break
      case "shadow_clip":
        state.shadow_clip = Boolean(value)
        cutaway.setClipShadows(state.shadow_clip)
        break
      case "solid_caps":
        state.solid_caps = Boolean(value)
        cutaway.setSolidCaps(state.solid_caps, state.cap_color)
        break
      case "cap_color":
        state.cap_color = String(value)
        cutaway.setSolidCaps(state.solid_caps, state.cap_color)
        break
      case "plinth":
        state.plinth = Boolean(value)
        cutaway.setPlinth(state.plinth, state.plinth_color)
        break
      case "plinth_color":
        state.plinth_color = String(value)
        cutaway.setPlinth(state.plinth, state.plinth_color)
        break
      case "azimuth":
        state.azimuth = Number(value)
        applyFrame()
        break
    }
    syncStandaloneUi?.()
  }

  const block = patchBlock({
    ...recipe.block,
    onSet(id: string, value: number | string | boolean) {
      applyControl(id, value)
    },
    onTrigger(id: string) {
      if (id === "reset_view") applyFrame()
    },
    onVisible(v: boolean) {
      visible = v
      if (visible) {
        lastTime = performance.now()
        schedule()
      }
    },
  })

  applyMood(state.lighting)
  applyQuality()
  applyFrame()
  ;(window as PatchGlobal).patch?.addEventListener?.("qualitychange", applyQuality)

  window.addEventListener("resize", () => {
    camera.aspect = window.innerWidth / window.innerHeight
    camera.updateProjectionMatrix()
    applyQuality()
  })

  // Keyboard: arrows/WASD orbit and tilt, +/- zoom, 1-3 switch rooms, R resets the view.
  const held = new Set<string>()
  const ROOM_KEYS: Record<string, RoomId> = { Digit1: "tavern", Digit2: "crypt", Digit3: "alchemist" }
  const MOVE_KEYS = new Set([
    "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown",
    "KeyA", "KeyD", "KeyW", "KeyS",
    "Equal", "NumpadAdd", "Minus", "NumpadSubtract",
  ])
  // Let sliders, selects, and text fields keep their own keys.
  const isEditing = (t: EventTarget | null) =>
    t instanceof HTMLElement &&
    (t.isContentEditable ||
      t.tagName === "SELECT" ||
      t.tagName === "TEXTAREA" ||
      (t instanceof HTMLInputElement && !["checkbox", "radio", "button"].includes(t.type)))

  window.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || isEditing(e.target)) return
    if (MOVE_KEYS.has(e.code)) {
      held.add(e.code)
      e.preventDefault()
      return
    }
    if (e.repeat) return
    const room = ROOM_KEYS[e.code]
    if (room) {
      applyControl("room", room)
      block.state({ room })
      e.preventDefault()
    } else if (e.code === "KeyR") {
      applyFrame()
      e.preventDefault()
    }
  })
  window.addEventListener("keyup", (e) => held.delete(e.code))
  window.addEventListener("blur", () => held.clear())

  const keyOffset = new THREE.Vector3()
  const keySpherical = new THREE.Spherical()
  const keyOrbit = (dt: number) => {
    if (!held.size) return
    const on = (...codes: string[]) => (codes.some((c) => held.has(c)) ? 1 : 0)
    const yaw = on("ArrowRight", "KeyD") - on("ArrowLeft", "KeyA")
    const pitch = on("ArrowUp", "KeyW") - on("ArrowDown", "KeyS")
    const zoom = on("Minus", "NumpadSubtract") - on("Equal", "NumpadAdd")
    keySpherical.setFromVector3(keyOffset.copy(camera.position).sub(controls.target))
    keySpherical.theta += yaw * dt * Math.PI * 0.5
    keySpherical.phi = THREE.MathUtils.clamp(
      keySpherical.phi - pitch * dt * Math.PI * 0.25,
      controls.minPolarAngle,
      controls.maxPolarAngle,
    )
    keySpherical.radius = THREE.MathUtils.clamp(
      keySpherical.radius * Math.exp(zoom * dt * 0.7),
      controls.minDistance,
      controls.maxDistance,
    )
    camera.position.copy(controls.target).add(keyOffset.setFromSpherical(keySpherical))
  }

  // Render minimal local controls ONLY when opened standalone (not embedded in Patch's iframe).
  const embedded = window.parent && window.parent !== window
  const clean = new URLSearchParams(window.location.search).has("clean")
  // The keyboard hint shows in Patch's embed too, since the keys work there.
  if (!clean) document.getElementById("hint")!.classList.add("visible")
  if (!embedded && !clean) {
    syncStandaloneUi = mountStandaloneUi(applyControl, () => applyFrame())
  }

  // Warm up shaders before signaling ready to Patch so the first frame never stalls.
  renderer.compile(scene, camera)
  renderer.render(scene, camera)
  block.ready()

  let raf = 0
  let elapsed = 0
  let lastTime = performance.now()

  const tick = (now: number) => {
    raf = 0
    if (!visible) return
    const dt = Math.max(0, Math.min(0.1, (now - lastTime) / 1000))
    lastTime = now
    elapsed += dt
    keyOrbit(dt)
    controls.update()
    cutaway.update(camera)
    activeRoom.update(elapsed)
    renderer.render(scene, camera)
    schedule()
  }

  const schedule = () => {
    if (!raf && visible) raf = requestAnimationFrame(tick)
  }
  schedule()
}

function mountStandaloneUi(
  applyControl: (id: string, value: number | string | boolean) => void,
  onReset: () => void,
) {
  const panel = document.getElementById("standalone-ui")!
  panel.classList.add("visible")

  panel.innerHTML = `
    <h1>Isometric Cutaway</h1>
    <div class="ctrl">
      <div class="ctrl-row"><label for="u-room">Room</label></div>
      <select id="u-room">
        <option value="tavern">Tavern Study</option>
        <option value="crypt">Stone Crypt</option>
        <option value="alchemist">Alchemist Loft</option>
      </select>
    </div>
    <div class="ctrl">
      <div class="ctrl-row"><label for="u-mood">Mood</label></div>
      <select id="u-mood">
        <option value="hearth">Warm Hearth</option>
        <option value="moonlit">Moonlit</option>
        <option value="daylight">Daylight</option>
      </select>
    </div>
    <div class="ctrl">
      <div class="ctrl-row"><label for="u-cut">Cut height</label><span class="val" id="v-cut"></span></div>
      <input id="u-cut" type="range" min="0.9" max="3.8" step="0.05" />
    </div>
    <div class="ctrl">
      <div class="ctrl-row"><label for="u-fov">Lens FOV</label><span class="val" id="v-fov"></span></div>
      <input id="u-fov" type="range" min="12" max="48" step="1" />
    </div>
    <div class="ctrl">
      <div class="ctrl-row"><label for="u-trim">Wall trim inset</label><span class="val" id="v-trim"></span></div>
      <input id="u-trim" type="range" min="0" max="0.45" step="0.02" />
    </div>
    <div class="ctrl-check"><label for="u-auto">Auto-cut on orbit</label><input id="u-auto" type="checkbox" /></div>
    <div class="ctrl-check"><label for="u-shad">Clip shadows</label><input id="u-shad" type="checkbox" /></div>
    <div class="ctrl-check"><label for="u-caps">Solid cut caps</label><input id="u-caps" type="checkbox" /></div>
    <div class="ctrl-check"><label for="u-plinth">Diorama plinth</label><input id="u-plinth" type="checkbox" /></div>
    <div class="ctrl-btns">
      <button id="b-tavern">Tavern</button>
      <button id="b-crypt">Crypt</button>
      <button id="b-alchemist">Alchemist</button>
      <button id="b-slice">Floorplan</button>
      <button id="b-reset" style="flex-basis: 100%">Reset View</button>
    </div>
  `

  const elRoom = document.getElementById("u-room") as HTMLSelectElement
  const elMood = document.getElementById("u-mood") as HTMLSelectElement
  const elCut = document.getElementById("u-cut") as HTMLInputElement
  const elFov = document.getElementById("u-fov") as HTMLInputElement
  const elTrim = document.getElementById("u-trim") as HTMLInputElement
  const elAuto = document.getElementById("u-auto") as HTMLInputElement
  const elShad = document.getElementById("u-shad") as HTMLInputElement
  const elCaps = document.getElementById("u-caps") as HTMLInputElement
  const elPlinth = document.getElementById("u-plinth") as HTMLInputElement

  const sync = () => {
    elRoom.value = state.room
    elMood.value = state.lighting
    elCut.value = String(state.cut_height)
    document.getElementById("v-cut")!.textContent = `${state.cut_height.toFixed(2)} m`
    elFov.value = String(state.fov)
    document.getElementById("v-fov")!.textContent = `${state.fov}°`
    elTrim.value = String(state.wall_trim)
    document.getElementById("v-trim")!.textContent = `${state.wall_trim.toFixed(2)} m`
    elAuto.checked = state.auto_cut
    elShad.checked = state.shadow_clip
    elCaps.checked = state.solid_caps
    elPlinth.checked = state.plinth
  }
  sync()

  elRoom.onchange = () => applyControl("room", elRoom.value)
  elMood.onchange = () => applyControl("lighting", elMood.value)
  elCut.oninput = () => applyControl("cut_height", Number(elCut.value))
  elFov.oninput = () => applyControl("fov", Number(elFov.value))
  elTrim.oninput = () => applyControl("wall_trim", Number(elTrim.value))
  elAuto.onchange = () => applyControl("auto_cut", elAuto.checked)
  elShad.onchange = () => applyControl("shadow_clip", elShad.checked)
  elCaps.onchange = () => applyControl("solid_caps", elCaps.checked)
  elPlinth.onchange = () => applyControl("plinth", elPlinth.checked)

  document.getElementById("b-tavern")!.onclick = () => {
    applyControl("room", "tavern")
    applyControl("lighting", "hearth")
    applyControl("cut_height", 2.75)
    applyControl("fov", 24)
    applyControl("azimuth", 45)
  }
  document.getElementById("b-slice")!.onclick = () => {
    applyControl("cut_height", 1.35)
    applyControl("fov", 16)
  }
  document.getElementById("b-crypt")!.onclick = () => {
    applyControl("room", "crypt")
    applyControl("lighting", "moonlit")
    applyControl("cut_height", 2.9)
    applyControl("fov", 22)
    applyControl("azimuth", -40)
  }
  document.getElementById("b-alchemist")!.onclick = () => {
    applyControl("room", "alchemist")
    applyControl("lighting", "daylight")
    applyControl("cut_height", 2.65)
    applyControl("fov", 26)
    applyControl("azimuth", 45)
  }
  document.getElementById("b-reset")!.onclick = onReset

  return sync
}

boot().catch((err) => console.error(err))
