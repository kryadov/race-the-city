import * as THREE from 'three'
import {
  createStage,
  syncCamera,
  setVehicleMesh,
  CAM_DIST_MIN,
  CAM_DIST_MAX,
  CAM_DIST_STEP,
  applyQuality,
  densityFor,
  type Stage,
} from './scene'
import { startLoop } from './loop'
import { ThemeController } from './theme'
import { applyDayNight, sampleDayNight, sunElevation, breatheTime, DAY_TIME, NIGHT_TIME, type TimeMode } from './daynight'
import { createDriftFx } from './driftfx'
import { createWeather, WEATHERS, type Weather, type WeatherSetting } from './weather'
import { fetchCityWeather } from './liveWeather'
import { createClouds } from './clouds'
import { createSky } from './sky'
import { burn, speedFactor, CAN_WORTH } from '../vehicle/fuel'
import { createNitro } from './nitro'
import { createCarPickups, type CarPickups } from './carPickups'
import { createCans } from './cans'
import { createFireworks } from './fireworks'
import { celebration, makeFireworkTimer, type FireworkTimer } from '../world/celebration'
import { createBubbles } from '../fx/bubbles'
import { createNitroFlame } from './nitroFlame'
import { withRetry, LOAD_ATTEMPTS } from './retry'
import { createLoading } from '../ui/loading'
import { createUpdateNotice } from '../ui/updateNotice'
import { createHud } from '../ui/hud'
import { createMenu, type Mode } from '../ui/menu'
import { createMinimap } from '../ui/minimap'
import { createRoadLabels } from '../ui/roadLabels'
import { createTouchControls } from '../ui/touchControls'
import { createPauseButton } from '../ui/pauseButton'
import { createMenuButton } from '../ui/menuButton'
import { createHelpOverlay } from '../ui/helpOverlay'
import { pickRandomCity } from './cities'
import { createAutopilot } from './autopilot'
import { createTimeTrial } from './timeTrial'
import { createRivals } from './rivals'
import { createTrialHud } from '../ui/trialHud'
import { createTaxi } from './taxi'
import { createTaxiHud } from '../ui/taxiHud'
import { createCargoRider } from './cargo'
import { createExcursion } from './excursion'
import { createExcursionHud } from '../ui/excursionHud'
import { createChase } from './chase'
import { createChaseHud } from '../ui/chaseHud'
import { createReplay } from './replay'
import { createReplayControls } from '../ui/replayControls'
import { createAircraft } from './aircraft'
import { createBirds } from './birds'
import { createRevs } from './revs'
import { countFor, crowdFor, gapFor, type Density } from './density'
import { createTrains, type Trains } from './trains'
import { createTraffic, type Traffic } from './traffic'
import { createPedestrians, type Pedestrians } from './pedestrians'
import { createBoats, type Boats } from './boats'
import { createLivingParking, type LivingParking } from './livingParking'
import { describeSolids, type SolidSource } from './diagnose'
import { createBuses, type Buses } from './buses'
import { createTrafficLights, type TrafficLights } from '../world/trafficLights'
import { createMotorcycles, type Motorcycles } from './motorcycles'
import { createCyclists, type Cyclists } from './cyclists'
import { createLivestock, type Livestock } from './livestock'
import { createCrops, type Crops } from './crops'
import {
  getDefaultCity,
  setDefaultCity,
  getRoadLabels,
  setRoadLabels,
  getDriftFx,
  setDriftFx,
  getHud,
  setHud,
  getShadows,
  setShadows,
  getWeather,
  setWeather,
  getTimeMode,
  setTimeMode,
  getClouds,
  setClouds,
  getRoadDetail,
  setRoadDetail,
  getNitro,
  setNitro,
  getFuelUse,
  setFuelUse,
  getFuelRate,
  setFuelRate,
  getDemo,
  setDemo,
  getDensity,
  setDensity,
  getQuality,
  setQuality,
  getUnits,
  setUnits,
  getZoom,
  setZoom,
  getSession,
  setSession,
  clearSession,
  resetSettings,
  type Session,
} from './prefs'
import { AudioEngine, indicatorTicked } from '../audio/audio'
import { t } from '../i18n/i18n'
import { geocode } from '../geo/geocode'
import { bboxAround, fetchOsm, overpassQuery } from '../geo/overpass'
import { readCachedRadius } from '../geo/mapRadiusCache'
import { bboxKey, cacheGet, cachePut, cacheGetStale } from '../geo/cache'
import { parseOsm } from '../geo/parse'
import type { OverpassResponse } from '../geo/parse'
import { DEMO_CITY, fetchDemoCity } from '../geo/demoCity'
import { Projector } from '../geo/project'
import { loadTerrarium } from '../terrain/terrarium'
import { FlatProvider } from '../terrain/flat'
import { griddedProvider } from '../terrain/gridded'
import type { Vec2, LatLon } from '../geo/types'
import type { ElevationProvider } from '../terrain/provider'
import { buildGround } from '../world/ground'
import { season, snowCover } from '../world/season'
import { startPose } from '../world/start'
import { buildBuildings } from '../world/buildings'
import { buildRoofClutter, type RoofClutter } from '../world/roofClutter'
import { buildArchways, type DrivableWay } from '../world/archways'
import { buildRoads, buildRailways, roadWidth } from '../world/roads'
import { buildDecks, createDeckIndex, surfaceUnder, type DeckIndex } from '../world/bridge'
import { buildBridges, pierFootprints, type PierCollider } from '../world/bridgeMesh'
import { buildRoadDetail, LAMP_MAT, POOL_MAT } from '../world/roadDetail'
import { buildManholes, openManholesOf } from '../world/manholes'
import { createDip, stepDip, makeHoleQuery, type DipState } from '../vehicle/pothole'
import { buildWater, waterBarriers, waterLevel } from '../world/water'
import { buildParking } from '../world/parking'
import { buildPitches } from '../world/pitches'
import { buildParkedCars, collectParkedCars, parkedCarColliders, makeRng as parkedRng, SEED as PARKED_SEED } from '../world/parkedCars'
import { buildProps, propFootprints, propTops } from '../world/props'
import { buildGreenery, type TreePerch } from '../world/greenery'
import { buildStreetFurniture } from '../world/streetFurniture'
import { watersideBenchSpots } from '../world/watersideBenches'
import { buildInfill } from '../world/infill'
import { buildPoiMarkers } from '../world/poiMarkers'
import { buildSea } from '../world/sea'
import { rectBounds, confineToBounds } from '../world/bounds'
import { createTileCuller, type TileCuller } from '../world/tile'
import { airspaceFor, type Airspace } from '../world/airBounds'
import { createMistWall, type MistWall } from '../world/mistWall'
import { BASE_RADIUS, DEFAULT_RADIUS, extentFor, groundSegmentsFor } from '../world/mapSize'
import { createPerfProbe, describePerfLoadError, parseFrameBudget, parseRadiusOverride, reportPerfError } from './perfProbe'
import { SpatialGrid } from '../physics/grid'
import { roofUnder } from '../physics/collide'
import { hittable, pointInPolygon, resolveAgainstCircles, bounce, type Circle } from '../physics/collide'
import { createCar, stepCar, type CarState, type CarInput } from '../vehicle/car'
import { stepFlight, flightSpawn } from '../vehicle/flight'
import { Keyboard, hotkeyFor } from '../vehicle/input'
import { VEHICLES, LEANS, HOVERS, HOVER_H, FLIES, thirstOf, type VehicleType } from '../vehicle/vehicles'
import {
  isFlying,
  vehicleAfterPick,
  sessionPose,
  restoreAircraftY,
  shouldSaveSession,
  sessionForLoad,
} from './flightMode'
import { BEACON_RED, BEACON_BLUE } from '../vehicle/models/parts'
import {
  buildVehicleMesh,
  wheelPrint,
  REAR_LIGHT_MAT,
  REAR_LIGHT_IDLE,
  REAR_LIGHT_BRAKE,
  TURN_LEFT_MAT,
  TURN_RIGHT_MAT,
} from '../vehicle/model'

// The world is a square centred on the geocoded city; its radius is chosen per
// city in loadCity (the Overpass ring probe picks 1000 / 1500 / 2000 m, demo is
// fixed at the 1000 m baseline asset). These per-city values are declared here,
// above every consumer, so the load path updates them without a temporal-dead-
// zone read at module scope (see AGENTS.md). The initial values are the
// baseline 1 km derivation (edges 965/990, reach 945, mist 994).
//
// The drivable edge. The world is built from a ±worldRadius *square* bbox, so the
// boundary is a square too (half-extents, centre→edge): a circle would leave the
// corner buildings outside it and brake you in the middle of the outer streets.
// The car brakes into the soft edge and stops at the hard one, just inside the
// ground rim; the mist wall stands a few metres past it. Built against a
// `WorldBounds` shape so a real OSM admin boundary can drop in later.
let worldRadius = BASE_RADIUS
let worldExtent = extentFor(BASE_RADIUS)
let bounds = rectBounds(worldExtent.edgeSoft, worldExtent.edgeHard)
// Must-reach markers (taxi fares, time-trial gates) live within this half-extent —
// comfortably inside the soft edge, so a target is never out past where you brake.
// It travels with `worldExtent` so the edges and the reach can never drift apart.
// The ground mesh's resolution. Everything that sits on the ground is sampled
// through griddedProvider at this same figure, so the surface the car drives on
// is the surface on screen — keep the two together or the car sinks again.
let groundSegments = groundSegmentsFor(BASE_RADIUS)
const sunScratch = new THREE.Vector3()
// Measurement hooks (`?perf=1`): a no-op probe unless the flag is set. `?radius=`
// forces one of the three map sizes for measurement, skipping the adaptive ring
// probe and the remembered radius (invalid values are ignored). `?frames=` sets
// the measurement budget (default 180).
const searchParams = new URLSearchParams(location.search)
const perfOn = searchParams.get('perf') === '1'
const perf = createPerfProbe(perfOn, parseFrameBudget(searchParams.get('frames')))
const radiusOverride = parseRadiusOverride(searchParams.get('radius'))
// Timestamp of the previous completed perf frame (ms from performance.now()),
// seeded when the city becomes playable. Frame time is the RAW interval between
// successive rendered frames — not startLoop's simulation dt, which is clamped
// to 50 ms for physics stability.
let perfLastFrameAt = 0

const app = document.getElementById('app')!
const ui = document.getElementById('ui')!
const quality = getQuality()
const stage: Stage = createStage(app, quality)
applyQuality(stage, quality, getShadows())
const loading = createLoading(ui)
const minimap = createMinimap(ui)
const roadLabels = createRoadLabels(ui)
roadLabels.setEnabled(getRoadLabels())
const hud = createHud(ui, getUnits())
const revs = createRevs() // smooth per-vehicle tacho model, in place of a gear staircase
let odometer = 0 // metres driven, carried in the session
// The start screen is up: a city drives itself as a backdrop, the player's
// driving input is ignored, and the autopilot is forced on. Cleared on Play.
let attract = true
/** Snapshot of the saved session taken when Continue was pressed (cleared once a load consumes it). */
let continueSession: Session | null = null
hud.setVisible(getHud())
const keyboard = new Keyboard()
const touch = createTouchControls(ui)
const theme = new ThemeController(stage)
// The mist wall rings the world's edge. Its height depends on the city's flight
// ceiling, so it is rebuilt per city (syncMistWall); this default stands until
// the first city lands. Its colour tracks the fog each frame (see the loop), so
// it stays right through day, night and neon without a ThemeController hook.
let mist: MistWall = createMistWall(worldExtent.mistHalf)
stage.scene.add(mist.object)
const driftFx = createDriftFx(stage.scene)
driftFx.setEnabled(getDriftFx())
const headlight = new THREE.SpotLight(0xfff2c0, 0, 70, Math.PI / 5, 0.5, 1.2)
stage.scene.add(headlight, headlight.target)
const weather = createWeather(stage.scene, stage.scene.fog as THREE.Fog, densityFor(quality))
const AUTO_WEATHER_PERIOD = 150 // seconds each weather holds before auto-cycling (rare changes)
let autoWeather = false
let autoWeatherTimer = 0
let autoWeatherIdx = 0
// Bumped on every city load, so a live-weather fetch that resolves after the player
// has moved on to another city knows it's stale and drops its result.
let cityGeneration = 0
/** How much cloud each sort of weather brings with it. */
const CLOUD_COVER: Record<string, number> = { clear: 0, rain: 1, snow: 0.85, fog: 0.6 }

/** Set the weather and the sky that goes with it. Never one without the other. */
function showWeather(w: (typeof WEATHERS)[number]): void {
  weather.setWeather(w)
  clouds.setCover(CLOUD_COVER[w] ?? 0)
}

function applyWeatherSetting(s: WeatherSetting): void {
  if (s === 'auto') {
    autoWeather = true
    autoWeatherTimer = 0
    autoWeatherIdx = 0
    showWeather(WEATHERS[0])
  } else {
    autoWeather = false
    showWeather(s) // not 'auto' here: that is the branch above
  }
}
/** Begin the auto cycle on a specific weather (the city's real one), holding it a full period first. */
function startAutoAt(w: Weather): void {
  autoWeatherIdx = Math.max(0, WEATHERS.indexOf(w))
  autoWeatherTimer = 0
  showWeather(w)
}
const clouds = createClouds(stage.scene)
clouds.setEnabled(getClouds())
// After the clouds exist: applying the weather now sets the sky to match, and
// this runs at module scope, where a const declared below is still in its
// temporal dead zone. Reaching it through a function hides that from the
// compiler — it threw at startup and took the whole app with it.
applyWeatherSetting(getWeather())
const sky = createSky(stage.scene)
const sunDir = new THREE.Vector3()
const nitro = createNitro(stage.scene)
const carPickups: CarPickups = createCarPickups(stage.scene)
carPickups.setEnabled(false) // arcade "find a car": off until the arcade mode is picked
nitro.setEnabled(getNitro())
const cans = createCans(stage.scene)
let fuel = 1
let fuelUse = getFuelUse() // when off, the tank never drains — no running dry
let fuelRate = getFuelRate() // a menu multiplier on the per-vehicle burn (1 = default)
const flame = createNitroFlame()
let density: Density = getDensity()
const sky2 = createAircraft(stage.scene, Math.random, gapFor(density, 1))
let lastPerches: TreePerch[] = []
/** Where a bird may land: the ground, a tree, or a roof — all of which move city to city. */
const makeBirds = (): ReturnType<typeof createBirds> =>
  createBirds(stage.scene, Math.random, countFor(density, 8), provider, lastPerches, (x, z) =>
    roofUnder(x, z, grid),
  )
let trains: Trains | null = null
let traffic: Traffic | null = null
let people: Pedestrians | null = null
let boats: Boats | null = null
let livingParking: LivingParking | null = null
let buses: Buses | null = null
let trafficLights: TrafficLights | null = null
let motorcycles: Motorcycles | null = null
let cyclists: Cyclists | null = null
let herds: Livestock | null = null
// Standing crop over the farmland, mown by the combine. Static world (neon via
// WorldRefs, not the mover tag), but recreated per city like the movers so the mown
// state resets with the field. Declared here, above loadCity, to stay clear of the
// module-scope temporal dead zone.
let crops: Crops | null = null
const autopilot = createAutopilot()
autopilot.setEnabled(getDemo())
const trial = createTimeTrial(stage.scene)
const fireworks = createFireworks(stage.scene)
let partyTimer: FireworkTimer | null = null // non-null only while a firework holiday is on
const bubbles = createBubbles(stage.scene)
const trialHud = createTrialHud(ui)
const taxi = createTaxi(stage.scene)
const taxiHud = createTaxiHud(ui)
const cargoRider = createCargoRider(stage.scene) // the load riding on the car mid-delivery
const excursion = createExcursion(stage.scene)
const excursionHud = createExcursionHud(ui)
const chase = createChase(stage.scene)
const chaseHud = createChaseHud(ui)
const replay = createReplay()
const replayControls = createReplayControls(ui, {
  onRecordToggle: () => {
    if (isFlying(activeVehicleNow())) return // aircraft have no replay: never record
    if (replay.recording()) replay.stopRec()
    else replay.startRec()
  },
  onPlay: () => replay.play(),
  onStopPlay: () => replay.stopPlay(),
})
/** The vehicle actually driven right now: the attract backdrop always drives a ground car. */
function activeVehicleNow(): VehicleType {
  return attract && isFlying(vehicle) ? 'car' : vehicle
}
trial.setEnabled(false) // mode starts 'free' (attract); a mode pick applies via applyMode
trialHud.setVisible(false)
excursion.setEnabled(false)
excursionHud.setVisible(false)
chase.setEnabled(false)
chaseHud.setVisible(false)
/** Build a vehicle, fit its nitro plume, and put it on stage. */
function showVehicle(type: VehicleType): void {
  const mesh = buildVehicleMesh(type)
  mesh.userData.neonMover = 'hero' // the player car flips to neon wireframe like the bots
  flame.attachTo(mesh) // before setVehicleMesh: the bbox is model-space only while untransformed
  driftFx.setPrint(wheelPrint(mesh)) // marks as wide as the tyres that lay them
  setVehicleMesh(stage, mesh)
  theme.refreshMovers() // a fresh mesh comes in day-styled; re-flip it if we're in neon
  carPickups.setAvoid(type) // arcade: never offer a pickup of the car you're already driving
}
/**
 * How far below a roof still counts as landing on it, in metres. A frame at
 * speed covers ground; without a little slack the car falls past the roofline
 * between two frames and lands in the street through the building.
 */
const ROOF_SNAP = 2.0
/**
 * Vertical clearance (m) above which a bot/pedestrian/train is "cleared" and no
 * longer solid to the car: flying over someone, or riding a bridge deck over the
 * traffic on the road beneath, must not collide. The obstacle circles are 2D, so
 * we gate them by the gap between the car's height and the obstacle's ground. Big
 * enough to still catch normal driving (incl. the 1m hover) and minor slope
 * differences, small enough that a real fly-over clears.
 */
const HAZARD_CLEAR = 3
/**
 * How far the sight line must pass under a roof before the camera counts it as
 * blocked, and over one before it counts as clear again — metres.
 */
const CAM_GRAZE = 0.8
/** Whether the camera thought it was blocked last frame; hysteresis needs it. */
let camBlocked = false
/** How lively a shunt is: enough to stop you, not enough to launch you. */
const HIT_BOUNCE = 0.3
const HIT_BLEED = 0.55
const BOOST_MULT = 10 // default top-speed multiplier at full boost (the standard blue bottle)
const BOOST_ACCEL = 2 // default acceleration bonus factor at full boost (standard blue bottle)
let boostTimer = 0
// Colour-coded nitro: the collected bottle's type sets how hard and how long the
// boost pulls. These start on the standard values and are overwritten on pickup.
let boostMult = BOOST_MULT
let boostAccel = BOOST_ACCEL
// Boost winds in and out rather than snapping: 10x arriving in one frame threw
// the car, and losing it as abruptly felt like hitting a wall. Spooling up is
// quicker than spooling down, the way a turbo behaves.
let boost = 0 // 0..1
let lastGate = 0 // to ring only on the frame a gate is taken
/** Where a finished lap's fireworks go off, relative to the car. */
const FINISH_BURSTS = [
  { x: -25, y: 40, z: -25 },
  { x: 25, y: 46, z: -18 },
  { x: 0, y: 38, z: 25 },
]
const BOOST_SPOOL_UP = 5 // per second
const BOOST_SPOOL_DOWN = 1.8
const audio = new AudioEngine()
const resumeAudio = (): void => audio.resume()
window.addEventListener('pointerdown', resumeAudio, { once: true })
window.addEventListener('keydown', resumeAudio, { once: true })
// Horn on H (by physical key, so it fires on any keyboard layout), while it's held.
const HORN_SCATTER_R = 22 // metres a honk reaches to make the crowd step aside
const HORN_SCATTER_PUSH = 3 // target sidestep, eased and clamped per agent (MAX_KNOCK)
window.addEventListener('keydown', (e) => {
  if (hotkeyFor(e.code) !== 'horn') return
  audio.horn(true)
  // A honk clears a path: nearby bot cars and walkers step aside — once per press,
  // not on every auto-repeat while it's held. Parked cars aren't traffic agents.
  if (!e.repeat && car) {
    traffic?.scatter(car.x, car.z, HORN_SCATTER_R, HORN_SCATTER_PUSH)
    people?.scatter(car.x, car.z, HORN_SCATTER_R, HORN_SCATTER_PUSH)
  }
})
window.addEventListener('keyup', (e) => {
  if (hotkeyFor(e.code) === 'horn') audio.horn(false)
})
let vehicle: VehicleType = 'car'
let prevForward = 0
let lean = 0 // current bank angle (bikes only), eased toward the target
const MAX_LEAN = 0.5 // rad (~29°) at full steer and speed
let dip: DipState = createDip() // suspension tilt as a wheel drops into an open manhole
const NO_HOLE = (): boolean => false // a query with no open covers (airborne / hovering)
let holeQuery: (x: number, z: number) => boolean = NO_HOLE // open covers to dip over, per city
let steerDir = 0 // sign of the currently-held steer
let steerHold = 0 // seconds that direction has been held
let steerVis = 0 // front-wheel angle, eased toward the input so it winds on with the hold
const STEER_EASE = 7 // per second; ~full lock after a third of a second held
let blinkClock = 0 // free-running clock for the indicator blink
let prevBlinkOn = false // last frame's blink state, for the relay-tick edge
/**
 * A full day and night, in seconds. Eight minutes: at four, you could not drive
 * across a city without the sun setting on you.
 */
const CYCLE_SECONDS = 480
// The clock runs ('cycle'), or holds near noon / midnight for a fixed-light drive
// — a lock breathes gently within its half rather than freezing (see breatheTime).
let timeMode: TimeMode = getTimeMode()
let timeOfDay = timeMode === 'day' ? DAY_TIME : timeMode === 'night' ? NIGHT_TIME : 0.35
let breathePhase = 0 // seconds into the day/night lock's gentle drift
showVehicle(vehicle)
audio.setVehicle(vehicle)
// Pausing resets the engine's idle timer, so resuming doesn't start mid-fade.
createHelpOverlay(ui) // nothing else tells you the horn is on H
const pause = createPauseButton(ui, (paused) => {
  audio.setDucked(paused) // music drops but plays on
  audio.setVehicle(vehicle) // resets the engine's idle timer, so resuming doesn't start mid-fade
})

let worldGroup: import('three').Object3D[] = []
// Per-city culler for the ~500 m world tiles (`userData.tile`). Rebuilt after
// each city's world is assembled; declared above loadCity to stay clear of the
// module-scope temporal dead zone.
let tileCuller: TileCuller | null = null
let roadDetailMesh: import('three').Object3D | null = null
let facades: import('../world/facade').FacadeMaterials | null = null
let roofClutter: RoofClutter | null = null
let tunnelSegs: { ax: number; az: number; bx: number; bz: number; r2: number }[] = []
let decks: DeckIndex = { heightAt: () => null }
// Buildings indexed for the camera-occlusion test, with their heights.
let occGrid = new SpatialGrid([], 25)
const occHeight = new Map<import('../geo/types').Vec2[], number>()
let car: CarState | null = null
let grid = new SpatialGrid([], 25)
// The same colliders the grid was fed, kept labelled by source so the paused HUD
// can name what is holding the car (see describeSolids). References only.
let solidSources: SolidSource[] = []
let provider: ElevationProvider = new FlatProvider()
// Per-city airspace: rebuilt in loadCity once the terrain and roofs are known.
let maxTerrain = 0
let tallestRoof = 0
let airspace: Airspace = airspaceFor(worldExtent.edgeHard, 0, 0)
// After grid and provider, never above them: this reads both, and a `let`
// declared further down is still in its temporal dead zone at module scope. The
// boot check caught exactly this — the same trap that took the app down in
// v0.82.0, and the reason that check exists.
let birds = makeBirds()
const rivals = createRivals(stage.scene)
// Rivals race the trial's gates — only in the 'race' mode, applied via applyMode.
// Off at start (attract is a free-roam demo).
rivals.setEnabled(false)
let stopLoop: (() => void) | null = null
let loading_ = false
// A city requested while another is still loading is remembered here and run the
// moment that load finishes, rather than silently dropped. Clicking Play/Random/
// search on the start menu while the idle backdrop is still coming in must not be
// a no-op — that left the menu sitting there with the demo still driving under it.
let queued: string | null = null
// Set when a Play / Random / city-search click wants to *play* the city being
// loaded (not just watch it as the backdrop): the load drops out of attract and
// enters this mode once the car exists.
let playAfterLoad: Mode | null = null
// The one game mode — the single source of truth. Recorded from the menu picker
// (at start) or applied live in-session; applyMode() does the mutually-exclusive work.
let mode: Mode = 'free'
let errorDismiss: ReturnType<typeof setTimeout> | undefined // clears a load-failed notice after a few seconds
let currentCity = '' // the loaded city query, for session save/restore
let cityStart = { x: 0, z: 0, heading: 0 } // this city's road start pose, for aircraft Play spawns
let lastRoads: import('../geo/types').Road[] = [] // kept so the demo can re-home on demand
let lastLandmarks: import('../geo/types').Vec2[] = [] // on-map tourism/historic points, for the excursion tour
let lastParkedCars: ReturnType<typeof collectParkedCars> = [] // parked-car set, so a density change re-feeds traffic
let lastParking: Vec2[][] = [] // parking-lot rings, so a density rebuild re-animates the living lots
let lastRailways: import('../geo/types').Railway[] = []
let lastWater: import('../geo/types').Vec2[][] = []
let lastWaterHoles: import('../geo/types').Vec2[][] = [] // islands, so re-homed boats keep off them
let lastLat = 0 // the loaded city's latitude, so a density rebuild dresses the crowd for its season
// Each water body's surface height, cached per city (waterLevel samples the whole map — too dear per frame).
let waterLevels: { ring: import('../geo/types').Vec2[]; level: number }[] = []
let lastBusStops: Vec2[] = [] // kept so a density rebuild can re-place the buses' stops

/** Rebuild the edge mist wall to cover the city's flight ceiling. */
function syncMistWall(ceilingY: number): void {
  stage.scene.remove(mist.object)
  mist.dispose()
  mist = createMistWall(worldExtent.mistHalf, ceilingY)
  mist.setColor((stage.scene.fog as THREE.Fog).color)
  stage.scene.add(mist.object)
}

/** Highest terrain sample across the map — feeds the per-city flight ceiling. */
function maxTerrainHeight(p: ElevationProvider): number {
  let max = -Infinity
  const N = 48
  for (let i = 0; i <= N; i++) {
    const x = -worldRadius + (2 * worldRadius * i) / N
    for (let j = 0; j <= N; j++) {
      const z = -worldRadius + (2 * worldRadius * j) / N
      const h = p.heightAt(x, z)
      if (h > max) max = h
    }
  }
  return Number.isFinite(max) ? max : 0
}

/** Highest roof or bridge deck over (x, z), or null when the spot is open sky. */
function roofAt(x: number, z: number): number | null {
  const r = roofUnder(x, z, grid)
  const d = decks.heightAt(x, z)
  const top = Math.max(r ?? -Infinity, d ?? -Infinity)
  return Number.isFinite(top) ? top : null
}

/** Clear-air spawn pose for an aircraft at (x, z, heading), below the ceiling. */
function spawnAircraftAt(type: VehicleType, x: number, z: number, heading: number) {
  const kind = FLIES[type]!
  const terrain = provider.heightAt(x, z)
  const roof = roofAt(x, z)
  const sp = flightSpawn(kind, x, z, heading, terrain, roof)
  return { ...sp, y: Math.min(airspace.ceilingY, sp.y) }
}

/**
 * Fresh-city spawn rule for an aircraft (no saved pose): the plane starts in
 * clear air ~60 m above the start pose; the helicopter starts on the ground at
 * it, ready to lift off. Shared by loadCity and enterPlay so the rule can't drift.
 */
function freshAircraftSpawn(type: VehicleType, x: number, z: number, heading: number) {
  const terrain = provider.heightAt(x, z)
  if (FLIES[type] === 'helicopter') return { x, z, y: terrain, heading }
  const roof = roofAt(x, z)
  const sp = flightSpawn('plane', x, z, heading, terrain, roof)
  return { ...sp, y: Math.min(airspace.ceilingY, sp.y) }
}

async function loadCity(query: string): Promise<void> {
  if (loading_) {
    queued = query // fold into the current load; it runs the moment that one lands
    return
  }
  loading_ = true
  // For the perf probe: from the start of this load to the first playable city
  // frame (after build + warm-up render), marked below.
  const loadStarted = performance.now()
  const gen = ++cityGeneration // this load's id, to spot a stale live-weather result later
  // Only the Continue button restores the saved session: an attract backdrop
  // load (or a Play/city pick) must not overwrite the player's menu choice or
  // drop the demo/backdrop at a saved pose. The snapshot was taken synchronously
  // when Continue was pressed, so an autosave during the async load cannot
  // break the restore.
  const restoreSession = continueSession
  continueSession = null
  if (errorDismiss) {
    clearTimeout(errorDismiss) // a fresh load supersedes any lingering failure notice
    errorDismiss = undefined
  }
  replay.clear() // the recorded poses belong to the outgoing city
  hud.setCity(query)
  // Let the player bail out of a slow load. Cancel aborts the Overpass fetch,
  // which throws AbortError — treated as definitive (not retried) below.
  const loadAbort = new AbortController()
  loading.setCancel(t('loading.cancel'), () => loadAbort.abort())
  try {
    // The baked offline demo (DEMO_CITY) skips every third-party service — no
    // geocoder, no Overpass, no terrain API — and takes its center, OSM and
    // heights straight from one same-origin asset. It's the guaranteed first
    // screen and the last-resort fallback, so a cold start never hangs on a
    // service that's refusing every mirror.
    const isDemo = query === DEMO_CITY
    let center: LatLon
    let osm!: OverpassResponse
    let dem!: ElevationProvider
    if (isDemo) {
      loading.show(t('loading.build'), 0.2)
      const demo = await fetchDemoCity()
      center = demo.center
      osm = demo.osm
      dem = demo.provider
      hud.setCity(demo.name) // a friendly label in place of the sentinel
    } else {
      loading.show(t('loading.geocoding'), 0.05)
      center = await withRetry(
        () => geocode(query),
        (n) => loading.show(`${t('loading.geocoding')} ${t('loading.retry')} ${n + 1}/${LOAD_ATTEMPTS}`, 0.05),
      )
      // Live weather: on 'auto', start the cycle on what this city is actually doing
      // now. Best-effort and fully async — it never blocks the load or a frame, and a
      // failure or a city-switch mid-flight just leaves the normal auto cycle running.
      if (autoWeather) {
        void fetchCityWeather(center.lat, center.lon, loadAbort.signal).then((w) => {
          if (w && autoWeather && gen === cityGeneration) startAutoAt(w)
        })
      }
      // reflect the loaded city in the address bar so the URL is shareable (the
      // demo sentinel is never pushed — it isn't a place you can link to)
      const u = new URL(location.href)
      u.searchParams.set('city', query)
      history.replaceState(null, '', u)
    }
    // Pick the city's map radius: the baked demo is fixed at the baseline 1 km
    // asset. A real city loads at the 1.5 km default (or the radius remembered
    // for its centre / forced for measurement). The adaptive ring probe used to
    // send six concurrent Overpass count queries before every load; Overpass
    // rate-limits that burst (429) and it took the city fetch down with it, so
    // the probe is no longer on the load path.
    let radius = BASE_RADIUS
    let cachedRadius: number | null = null
    if (radiusOverride !== null) {
      radius = radiusOverride
    } else if (!isDemo) {
      cachedRadius = readCachedRadius(center)
      radius = cachedRadius ?? DEFAULT_RADIUS
    }
    let ext = extentFor(radius)
    const projector = new Projector(center)
    let bbox = bboxAround(center, radius)

    if (!isDemo) {
      loading.show(t('loading.osm'), 0.2)
      let key = bboxKey(bbox, overpassQuery(bbox))
      let hit = await cacheGet(key)
      if (!hit && radiusOverride === null && cachedRadius === null && radius === DEFAULT_RADIUS) {
        // A city cached at the original 1 km bbox from an earlier version: use
        // that cache instead of forcing a wider re-fetch.
        const baseBbox = bboxAround(center, BASE_RADIUS)
        const baseHit = await cacheGet(bboxKey(baseBbox, overpassQuery(baseBbox)))
        if (baseHit) {
          radius = BASE_RADIUS
          ext = extentFor(radius)
          bbox = baseBbox
          key = bboxKey(bbox, overpassQuery(bbox))
          hit = baseHit
        }
      }
      if (hit) osm = hit
      else {
        try {
          osm = await withRetry(
            () => fetchOsm(bbox, loadAbort.signal),
            (n) => loading.show(`${t('loading.osm')} ${t('loading.retry')} ${n + 1}/${LOAD_ATTEMPTS}`, 0.2),
          )
          await cachePut(key, osm)
        } catch (e) {
          if (loadAbort.signal.aborted) throw e // a cancel is a cancel, not a cache miss
          // Every mirror refused (a 429 storm) or timed out. If we've ever cached
          // this bbox — even under an older query — drive that rather than fail.
          let stale = await cacheGetStale(bbox)
          if (!stale && radius !== BASE_RADIUS) {
            // Offline lifeline: a city cached under the older ±1 km bbox (any
            // query hash) still loads even when the wider fetch failed.
            const baseBbox = bboxAround(center, BASE_RADIUS)
            stale = await cacheGetStale(baseBbox)
            if (stale) {
              radius = BASE_RADIUS
              ext = extentFor(radius)
              bbox = baseBbox
            }
          }
          if (!stale) throw e
          osm = stale
        }
      }
    }
    loading.show(t('loading.osm'), 0.5)
    const world = parseOsm(osm, projector)

    if (!isDemo) {
      loading.show(t('loading.terrain'), 0.65)
      try {
        dem = await withRetry(
          () => loadTerrarium(center, bbox, projector),
          (n) => loading.show(`${t('loading.terrain')} ${t('loading.retry')} ${n + 1}/${LOAD_ATTEMPTS}`, 0.65),
        )
      } catch {
        dem = new FlatProvider() // graceful fallback: flat ground beats no city
      }
    }
    // Commit this city's derived map size now all the network work is done: the
    // outgoing city kept its own bounds through the awaits above, and a failed
    // switch must leave it untouched. Everything below is synchronous, so swapping
    // the live constants here cannot race a frame.
    worldRadius = radius
    worldExtent = ext
    bounds = rectBounds(ext.edgeSoft, ext.edgeHard)
    groundSegments = groundSegmentsFor(radius)
    // Snap the DEM to the ground mesh's grid, so the car and everything else
    // sit on the surface that is actually drawn rather than on the raw data.
    provider = griddedProvider(dem, worldRadius, groundSegments)
    loading.show(t('loading.build'), 0.85)

    // clear previous world (and free its GPU resources; traversal covers tile
    // meshes nested inside layer groups, including shared-material tiles)
    tileCuller = null
    for (const obj of worldGroup) {
      stage.scene.remove(obj)
      obj.traverse((o) => {
        const mesh = o as THREE.Mesh
        if (mesh.geometry) mesh.geometry.dispose()
        const mat = mesh.material
        if (mat) (Array.isArray(mat) ? mat : [mat]).forEach((m) => m.dispose())
      })
    }
    worldGroup = []
    roofClutter = null // outgoing city's rooftop clutter was just disposed with its group

    // Park lawns, pasture and cropland all dress for the season (fresh in spring,
    // ochre/golden in autumn, frost-grey/bare-brown in winter) — for this city's
    // hemisphere, since south of the equator the seasons are half a year out of
    // phase. Summer equals the year-round colours, so summer looks unchanged.
    const szn = season(new Date(), center.lat)
    const grass = new THREE.Color(szn.grass)
    const seasonalSurfaces = { meadow: new THREE.Color(szn.pasture), farmland: new THREE.Color(szn.crop) }
    // Winter snow cover, calendar-driven and latitude-gated: a white Helsinki in
    // January, a bare Barcelona in the same week (snowCover ramps out by latitude).
    const snow = snowCover(szn, center.lat)
    const ground = buildGround(provider, worldRadius, world.green, world.surfaces, groundSegments, grass, seasonalSurfaces, snow)
    facades?.dispose() // the outgoing city's facade textures
    const { mesh: buildingsMesh, footprints, tops, roofs, facades: newFacades } = buildBuildings(world.buildings, provider, snow)
    facades = newFacades
    // Rooftop clutter (AC units, vents, house chimneys, antennas, skylights,
    // beacons, service lamps): type/height-aware, seeded per roof, one global
    // instanced mesh per kind (≤7 draw calls), decorative (no colliders). Built
    // from the roofs buildBuildings returned so props know each roof's kind,
    // height and top; every eligible roof gets a night-lit prop.
    roofClutter = buildRoofClutter(roofs)
    const normalRoads = world.roads.filter((r) => !r.bridge && !r.tunnel)
    const bridgeRoads = world.roads.filter((r) => r.bridge)
    const roadsMesh = buildRoads(normalRoads, provider)
    // Decks are profiled to meet the ground at both ends, so they can be driven
    // onto — not stamped at a fixed lift with the road left underneath.
    const deckList = buildDecks(bridgeRoads, provider)
    decks = createDeckIndex(deckList)
    const bridgesMesh = buildBridges(deckList, provider)
    // Tunnels are not drawn. They run under the city, and painting one on the
    // surface lays a road into the side of whatever is built above it — Monaco
    // is full of them. Nothing else uses them either: no markings, no lamps, and
    // the traffic graph leaves them out, so nobody drives into a building.
    const tunnelsMesh = new THREE.Group()
    const railsMesh = buildRailways(world.railways, provider)
    // Where a drivable, non-tunnel road or (non-tunnel) rail runs straight through a
    // building footprint, open a passage: subtract the road corridor from that
    // building's COLLISION footprint (remainders stay solid) and stand a stone
    // archway over it. Bridges and tunnels are excluded — a bridge rides over the
    // building, a tunnel under it. Fed the SAME footprints/tops buildBuildings
    // returned, so it hands back the full building collision set with the crossed
    // ones replaced by their remainders (used for the grid below).
    const RAIL_HALF = 1.6 // half a track's ballast: room for a train through the arch
    const drivableWays: DrivableWay[] = [
      ...normalRoads.map((r) => ({ points: r.points, half: roadWidth(r.kind) / 2 })),
      ...world.railways.filter((r) => !r.tunnel).map((r) => ({ points: r.points, half: RAIL_HALF })),
    ]
    const archways = buildArchways(footprints, tops, drivableWays, provider)
    archways.object.traverse((o) => {
      o.castShadow = true
      o.receiveShadow = true
    })
    // A bridge's markings, lamps and signs belong on its deck. Everything else
    // reads the terrain, so the road running *under* an overpass keeps its own.
    // Generous margin: lamps stand beside the carriageway and markings run to
    // its very edge, so a deck query at exactly the road's width misses them.
    // One index per bridge, not one of all of them: a road's markings and lamps
    // belong on ITS deck. Asking a single index hands a bridge running under a
    // flyover the flyover's height, and paints its markings ten metres above the
    // road they belong to — which is what you saw from underneath them.
    // `deckList` is built from `bridgeRoads` in order, so the indices line up.
    const ownDeck = deckList.map((d): ElevationProvider => {
      const only = createDeckIndex([d], 5)
      return { heightAt: (x, z) => only.heightAt(x, z) ?? provider.heightAt(x, z) }
    })
    const detail = new THREE.Group()
    detail.add(buildRoadDetail(normalRoads, provider))
    if (bridgeRoads.length) detail.add(buildRoadDetail(bridgeRoads, (r) => ownDeck[r] ?? provider))
    const manholes = buildManholes(normalRoads, provider) // iron covers down the street centrelines
    detail.add(manholes)
    holeQuery = makeHoleQuery(openManholesOf(manholes)) // a wheel dips into the ajar ones
    roadDetailMesh = detail
    roadDetailMesh.visible = getRoadDetail()
    const waterMesh = buildWater(world.water, provider, world.waterHoles, worldRadius)
    // Cache each body's surface height once, so bubbles know how high to rise.
    waterLevels = world.water
      .filter((r) => r.length >= 3)
      .map((ring) => ({ ring, level: waterLevel(ring, provider, worldRadius) }))
    const parkingMesh = buildParking(world.parking, provider)
    // Sports pitches: a marked green field with goals/hoops and a few figures.
    // Static, decorative (no collider) — built before setWorld so its materials
    // are registered for the neon flip, and added to worldGroup for disposal.
    const pitchesMesh = buildPitches(world.pitches, provider)
    const parkedCarsMesh = buildParkedCars(world.parking, provider) // fixed seed: same cars each reload
    // The exact fixed-seed set buildParkedCars just drew, so traffic can avoid them (same seed → same cars).
    const parkedCarList = collectParkedCars(world.parking, parkedRng(PARKED_SEED))
    const propsMesh = buildProps(world.props, provider)
    // Benches along the embankments, facing the water — someone always sat on them.
    const watersideBenches = watersideBenchSpots(world.water, world.waterHoles, worldRadius, Math.random)
    const furnitureMesh = buildStreetFurniture(world.benches, world.busStops, world.roads, provider, Math.random, world.water, world.waterHoles, watersideBenches)
    const poiMesh = buildPoiMarkers(world.pois, provider)
    const { object: greenMesh, perches: greenPerches } = buildGreenery(world.green, world.trees, provider, center.lat, world.forests, world.props.map((p) => p.at)) // keep trees off statues/fountains
    // Fill the bare ground between buildings with the odd bench and clump of trees.
    const infillMesh = buildInfill(world.buildings, world.roads, world.trees, world.water, provider, Math.random)
    const seaMesh = buildSea(world.coast, worldRadius, provider)
    ground.receiveShadow = true
    roadsMesh.receiveShadow = true
    buildingsMesh.traverse((o) => {
      o.castShadow = true
      o.receiveShadow = true
    })
    greenMesh.traverse((o) => {
      o.castShadow = true
    })
    for (const obj of [ground, seaMesh, greenMesh, infillMesh, waterMesh, parkingMesh, pitchesMesh, parkedCarsMesh, propsMesh, furnitureMesh, poiMesh, railsMesh, tunnelsMesh, roadsMesh, bridgesMesh, roadDetailMesh, buildingsMesh, roofClutter.object, archways.object]) {
      stage.scene.add(obj)
      worldGroup.push(obj)
    }
    // Tile culling: collect every world mesh tagged `userData.tile` (nested
    // inside the layer groups above) and build this city's culler. Only tiles
    // are toggled per frame; layer roots keep their own visibility (road detail
    // setting, neon hiding buildings/roads) untouched.
    const tileObjects: THREE.Object3D[] = []
    for (const root of worldGroup) {
      root.traverse((o) => {
        if (o.userData.tile === true) tileObjects.push(o)
      })
    }
    tileCuller = createTileCuller(tileObjects)
    // Neon edge overlays are built lazily (and rebuilt on city switch): track
    // them for distance culling whenever the theme builds them.
    theme.onEdgesBuilt = () => tileCuller?.track(theme.edgeLines)
    // Standing crop over the farmland fields — mown to stubble where the combine
    // drives. Built before setWorld so its materials are registered for the neon
    // flip (it is static world, not a tagged mover). Disposed + rebuilt per city so
    // the mown strips reset with the field.
    crops?.dispose()
    crops = createCrops(stage.scene, world.surfaces, provider)
    theme.setWorld({ ground, buildings: buildingsMesh, roads: roadsMesh, greenery: greenMesh, roadDetail: roadDetailMesh, streetFurniture: furnitureMesh, poiMarkers: poiMesh, crops: crops.object, pitches: pitchesMesh, archways: archways.object, roofClutter: roofClutter.object })
    minimap.setWorld(world.roads, footprints, world.water, world.green, worldRadius)
    roadLabels.setWorld(world.roads, provider, decks, world.waterNames) // bridge names ride the deck; rivers get their name too
    // index buildings (with heights) so the camera can tell when one blocks the car
    occHeight.clear()
    for (const b of world.buildings) occHeight.set(b.footprint, b.height)
    occGrid = new SpatialGrid(
      world.buildings.map((b) => b.footprint),
      25,
    )
    // collect tunnel segments so the camera can pull in when the car drives through one
    tunnelSegs = []
    for (const road of world.roads) {
      if (!road.tunnel) continue
      const r = roadWidth(road.kind) / 2 + 1
      for (let i = 0; i < road.points.length - 1; i++) {
        const a = road.points[i], b = road.points[i + 1]
        tunnelSegs.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, r2: r * r })
      }
    }
    boostTimer = 0
    boost = 0 // don't carry a live boost into the new city

    // Per-city airspace ceiling: above the highest terrain and tallest roof.
    maxTerrain = maxTerrainHeight(provider)
    tallestRoof = 0
    for (const top of archways.tops) if (top > tallestRoof) tallestRoof = top
    airspace = airspaceFor(ext.edgeHard, maxTerrain, tallestRoof)
    syncMistWall(airspace.ceilingY)

    // Fountains and statues are as solid as walls; the grid takes polygons. It
    // takes their heights too, so a car with a jump in it can clear a bungalow
    // instead of being stopped in mid-air by ground it is nowhere near.
    // Bridge piers are solid to a car on the road BELOW, but not to one on the deck
    // above — pierFootprints caps each at the deck underside and the grid height-gates it.
    const piers = pierFootprints((bridgesMesh.userData.piers ?? []) as PierCollider[])
    // Waterfront railing collision, switched back on now it carves road-crossing
    // gaps: a thin wall along every embanked shore edge, EXCEPT where a road bridges
    // across (no more invisible wall over a bridge). Height-gated to the rail's
    // height, so a grounded car is stopped at the quay but a jump/hover still sails
    // over into the water. A natural (unembanked) shore stays open — you sink there.
    const waterWalls = waterBarriers(world.water, provider, world.roads, worldRadius)
    // Buildings a road/rail cuts through are already replaced by their carved
    // remainders in `archways.footprints`/`.tops` (parallel), so the corridor is
    // open in the grid while the rest of the building stays solid.
    // Parked cars are solid to the player too (bots already avoid them) — a
    // rotated box each, height-gated so a jump clears them.
    const parkedColliders = parkedCarColliders(parkedCarList)
    const propFps = propFootprints(world.props)
    const propTps = propTops(world.props, provider)
    grid = new SpatialGrid(
      archways.footprints.concat(
        propFps,
        piers.footprints,
        parkedColliders.footprints,
        waterWalls.footprints,
      ),
      25,
      archways.tops.concat(
        propTps,
        piers.tops,
        parkedColliders.tops,
        waterWalls.tops,
      ),
    )
    solidSources = [
      { name: 'building', polys: archways.footprints, tops: archways.tops },
      { name: 'prop', polys: propFps, tops: propTps },
      { name: 'pier', polys: piers.footprints, tops: piers.tops },
      { name: 'parked', polys: parkedColliders.footprints, tops: parkedColliders.tops },
      { name: 'quay', polys: waterWalls.footprints, tops: waterWalls.tops },
    ]
    // On the nearest road, not on the spot the geocoder named: a geocoder names
    // a place, and Tokyo's is a building — you started inside it, against a wall.
    const start = startPose(
      normalRoads,
      world.buildings.map((b) => b.footprint),
      world.water,
      world.waterHoles,
    )
    cityStart = { x: start?.x ?? 0, z: start?.z ?? 0, heading: start?.heading ?? 0 }
    // restore the saved vehicle (legacy saves have no vehicle → car) before the
    // pose is settled, so the mesh and spawn rule match what is being restored.
    const sessMatch = sessionForLoad(restoreSession, query)
    if (sessMatch) vehicle = sessMatch.vehicle ?? 'car'
    const flyingVehicle = isFlying(vehicle)
    // The attract backdrop always drives a ground car, even when the saved /
    // picked vehicle is an aircraft: show the car on stage and keep its pose on
    // the ground; enterPlay re-shows the aircraft and spawns it in the air.
    const backing = attract && flyingVehicle
    const shownVehicle = backing ? 'car' : vehicle
    showVehicle(shownVehicle)
    audio.setVehicle(shownVehicle)
    menu.setVehicle(vehicle)
    menu.setVehicleFlying(isFlying(vehicle))
    if (!flyingVehicle) menu.setMode(mode)
    car = createCar(start?.x ?? 0, start?.z ?? 0)
    car.heading = start?.heading ?? 0
    odometer = 0
    if (sessMatch) {
      car.x = sessMatch.x
      car.z = sessMatch.z
      car.heading = sessMatch.heading
      odometer = sessMatch.dist ?? 0
    }
    confineToBounds(car, bounds, 1 / 60) // a pose saved on a wider map lands inside the edge
    const spawnTerrain = provider.heightAt(car.x, car.z)
    const spawnRoof = roofAt(car.x, car.z)
    if (flyingVehicle && !backing) {
      const kind = FLIES[vehicle]!
      if (sessMatch) {
        // Resume the saved altitude, clamped to terrain and the ceiling; a
        // roof/deck is only a floor when the save was at/above it, so an
        // aircraft saved under an overpass is not lifted on top of it.
        const fallback = flightSpawn(kind, car.x, car.z, car.heading, spawnTerrain, spawnRoof).y
        car.y = restoreAircraftY(
          sessMatch.y,
          fallback,
          spawnTerrain,
          spawnRoof,
          airspace.ceilingY,
          ROOF_SNAP,
        )
        car.vy = sessMatch.vy ?? 0
      } else {
        const sp = freshAircraftSpawn(vehicle, car.x, car.z, car.heading)
        car.x = sp.x
        car.z = sp.z
        car.y = sp.y
        car.heading = sp.heading
        car.vy = 0
      }
      car.bank = undefined
      car.tumble = 0
    } else {
      car.y = provider.heightAt(car.x, car.z) + (HOVERS[shownVehicle] ? HOVER_H : 0)
      car.vy = 0
    }
    // scatter nitro pickups on road vertices around the car — must run after the
    // pose above is settled, so a resumed session gets bottles where it left off
    // On-map road vertices only: some OSM roads run past the ±worldRadius ground,
    // and a pickup scattered out there floats off the edge of the world. (Bridges
    // are skipped too — their points are the deck's, not the ground's.)
    const scatterOn = normalRoads
      .flatMap((r) => r.points)
      .filter((p) => Math.abs(p.x) <= worldRadius && Math.abs(p.z) <= worldRadius)
    cans.setSpots(scatterOn, provider, car.x, car.z)
    fuel = 1 // a new city starts with a full tank
    nitro.setSpots(
      scatterOn,
      provider,
      car.x,
      car.z,
      normalRoads, // lay a spaced nitro corridor along long straight arterials
      worldRadius,
    )
    carPickups.setSpots(scatterOn, provider, car.x, car.z) // pickable cars for arcade mode
    hud.setDistance(odometer)
    trains?.dispose() // the outgoing city's trains ran on its railways
    trains = createTrains(stage.scene, world.railways, provider, Math.random, countFor(density, 5), world.roads)
    // Traffic lights first: the traffic reads them so a bot holds at a red and
    // goes on green (the light phase is a free-running function of the clock, plus
    // a per-car max-wait fail-safe, so a mistimed signal can't gridlock the city).
    trafficLights?.dispose()
    trafficLights = createTrafficLights(stage.scene, world.roads, provider, Math.random, countFor(density, 5))
    traffic?.dispose()
    traffic = createTraffic(stage.scene, world.roads, provider, Math.random, crowdFor(density, 16), parkedCarList, decks, trafficLights)
    people?.dispose()
    people = createPedestrians(stage.scene, world.roads, provider, Math.random, crowdFor(density, 22), world.water, center.lat, decks, world.waterHoles)
    boats?.dispose()
    boats = createBoats(stage.scene, world.water, provider, Math.random, countFor(density, 4), world.waterHoles, worldRadius)
    livingParking?.dispose()
    // A few lots come alive: cars drive in/out of their bays, all motion kept
    // inside the lot polygon (never onto a road), atop the static parked cars.
    livingParking = createLivingParking(stage.scene, world.parking, provider, Math.random)
    buses?.dispose()
    buses = createBuses(stage.scene, world.roads, world.busStops, provider, Math.random, countFor(density, 4))
    motorcycles?.dispose()
    motorcycles = createMotorcycles(stage.scene, world.roads, provider, Math.random, countFor(density, 4))
    cyclists?.dispose()
    cyclists = createCyclists(stage.scene, world.roads, provider, Math.random, countFor(density, 4))
    herds?.dispose()
    herds = createLivestock(stage.scene, world.fields, provider)
    theme.refreshMovers() // the fresh crowd/traffic is day-styled — re-flip it if we're in neon
    lastRoads = world.roads
    lastParkedCars = parkedCarList
    lastParking = world.parking
    lastBusStops = world.busStops
    lastRailways = world.railways
    lastPerches = greenPerches
    birds.dispose() // the outgoing city's trees and roofs were its perches
    birds = makeBirds()
    lastWater = world.water
    lastWaterHoles = world.waterHoles
    lastLat = center.lat
    // On a firework holiday (New Year, the 4th…) light up the skyline all session.
    const party = celebration(new Date())
    partyTimer = party?.firework ? makeFireworkTimer(Math.random) : null
    autopilot.reset(world.roads, car)
    trial.reset(world.roads, provider, car, ext.reachBound) // gates within reach, not past the edge
    rivals.reset(world.roads, grid, provider, car, trial.course())
    taxi.reset(world.roads, provider, car, ext.reachBound) // a fresh fare in the new city, on the map
    // Excursion targets: the tourism/historic landmark POIs, kept on the map (must-reach markers).
    lastLandmarks = world.pois
      .filter((p) => p.kind === 'landmark')
      .map((p) => ({ x: p.x, z: p.z }))
      .filter((p) => Math.abs(p.x) <= ext.reachBound && Math.abs(p.z) <= ext.reachBound)
    excursion.reset(lastLandmarks, provider, car)
    chase.reset(world.roads, grid, provider, car) // cops spawn far off, on the road graph
    // Aircraft never run ground-only modes.
    if (flyingVehicle) {
      applyMode('free')
      menu.setMode('free')
    }
    currentCity = query
    driftFx.reset()
    dip = createDip()

    loading.show(t('loading.build'), 1)
    // warm-up: place the camera, precompile all shaders and upload geometry to the
    // GPU while the loader is still up, so the first gameplay frames don't stutter.
    const warmFlight = flyingVehicle && !backing
    syncCamera(stage, car, 0.016, provider, 0, warmFlight || !!HOVERS[shownVehicle], 0, 0, 0, warmFlight)
    stage.renderer.compile(stage.scene, stage.camera)
    stage.renderer.render(stage.scene, stage.camera)
    loading.hide()
    // Load time covers everything from loadCity start through build + warm-up
    // render, i.e. until the first playable city frame can run.
    perf.markLoad(performance.now() - loadStarted, radius)
    perfLastFrameAt = performance.now() // first frame interval starts once playable
    menu.revealCity() // a city is on the canvas now — fade the animated boot backdrop

    // A Play / Random / city-search click asked to play THIS city: now that the
    // car exists, drop out of attract and enter the chosen mode. A newer city
    // request queued behind us supersedes it — that load enters play instead, so
    // leave the flag for it rather than driving the city we're about to replace.
    if (playAfterLoad !== null && queued === null) {
      enterPlay(playAfterLoad)
      playAfterLoad = null
    }

    if (!stopLoop) {
      stopLoop = startLoop((wallDt) => {
        if (!car) return
        // Pausing feeds the whole sim a zero step: the car, the clock, the
        // weather and the pickups all freeze together, and the scene keeps
        // drawing. The engine is silenced outright, since a zero step would
        // otherwise leave its idle timer — and its drone — exactly where it was.
        // Perf measurement also holds the sim at the start pose so every radius
        // renders the exact same view (still drawing every frame — only the
        // simulation step is zero), making frame-time comparisons like-for-like.
        const dt = pause.paused() || perfOn ? 0 : wallDt
        // The attract backdrop always drives a ground car, even when an aircraft
        // is recorded as the menu pick for the next Play.
        const activeVehicle: VehicleType = activeVehicleNow()
        const flying = isFlying(activeVehicle)
        // Replay is a ground-car feature: stop/ignore recording and hide the bar
        // while an aircraft is in play (a recording button that captures nothing
        // reads as broken).
        if (flying) {
          if (replay.playing()) replay.stopPlay()
          if (replay.recording()) replay.stopRec()
        }
        replayControls.setVisible(!flying && !attract)
        const spec = VEHICLES[activeVehicle]
        const frozen = pause.paused() || attract || replay.playing() // no player driving here
        const kb = frozen ? { throttle: 0, steer: 0, brake: false, lift: 0 } : keyboard.read()
        const tc = frozen ? { throttle: 0, steer: 0, brake: false, lift: 0 } : touch.read()
        const lift = Math.max(-1, Math.min(1, (kb.lift ?? 0) + (tc.lift ?? 0)))
        let input: CarInput = {
          throttle: Math.max(-1, Math.min(1, kb.throttle + tc.throttle)),
          steer: Math.max(-1, Math.min(1, kb.steer + tc.steer)),
          brake: kb.brake || tc.brake,
          lift,
        }
        const handsOn = input.throttle !== 0 || input.steer !== 0 || input.brake
        let activeSpec = spec
        if (flying) {
          // Aircraft ignore nitro, fuel, cans and every pick-up.
          boostTimer = 0
          boost = 0
          flame.update(false, dt)
        } else {
          // nitro: collecting a bottle boosts the top speed for a short window. The
          // bottle's colour-coded type sets how hard (mult/accel) and how long (time).
          const boosted = nitro.update(car.x, car.z, dt)
          if (boosted) {
            boostTimer = boosted.time
            boostMult = boosted.mult
            boostAccel = boosted.accel
          }
          // Arcade "find a car": drive into a pickable car to become that type.
          const picked = carPickups.update(car.x, car.z, dt)
          if (picked) {
            vehicle = picked
            audio.setVehicle(picked)
            showVehicle(picked)
            car.vx = 0 // reset momentum for the new handling, like the vehicle picker
            car.vz = 0
          }
          // petrol: a can fills a third of the tank, the throttle empties it
          if (cans.update(car.x, car.z, dt)) {
            fuel = Math.min(1, fuel + CAN_WORTH)
            audio.chime(false)
          }
          if (fuelUse) fuel = burn(fuel, input.throttle, dt, thirstOf(activeVehicle) * fuelRate) // heavy haulers drink harder; menu scales it
          else fuel = 1 // fuel use off: keep the tank full so the car never runs dry
          if (boostTimer > 0) boostTimer -= dt
          const boostTarget = boostTimer > 0 ? 1 : 0
          const spool = boostTarget > boost ? BOOST_SPOOL_UP : BOOST_SPOOL_DOWN
          boost += (boostTarget - boost) * (1 - Math.exp(-spool * dt))
          if (boost < 0.002) boost = 0
          // A dry tank takes the legs off the car; a boost puts them back and
          // then some, which is what a bottle of nitrous is for.
          const dry = speedFactor(fuel)
          activeSpec =
            boost > 0
              ? {
                  ...spec,
                  maxSpeed: spec.maxSpeed * (1 + (boostMult - 1) * boost) * dry,
                  accel: spec.accel * (1 + boostAccel * boost) * dry,
                }
              : dry < 1
                ? { ...spec, maxSpeed: spec.maxSpeed * dry, accel: spec.accel * dry }
                : spec
          flame.update(boost > 0.05, dt)
        }
        hud.setFuel(fuel)
        if (trial.enabled() && !flying) {
          const st = trial.update(dt, car.x, car.z)
          trialHud.set(st)
          trialHud.setRace(rivals.enabled() ? rivals.update(dt, car, st.taken, trial.course()) : null)
          if (st.justFinished) {
            audio.chime(true) // a lap done rings higher than a gate
            // High and spread out, not overhead: the chase camera looks down at
            // the car from behind, so a burst at the bumper goes off out of shot.
            for (const b of FINISH_BURSTS) fireworks.fire(car.x + b.x, car.y + b.y, car.z + b.z)
          } else if (st.taken !== lastGate) audio.chime(false)
          lastGate = st.taken
        }
        if (taxi.enabled() && !flying) {
          const ts = taxi.update(dt, car.x, car.z)
          taxiHud.set(ts)
          if (ts.justDelivered) {
            audio.chime(true) // a fare delivered rings out
            for (const b of FINISH_BURSTS) fireworks.fire(car.x + b.x, car.y + b.y, car.z + b.z)
          } else if (ts.justFailed) {
            audio.thud() // meter ran out
          }
        }
        // The load rides on the car once a fare is aboard (the drop-off leg), typed
        // to the vehicle — a passenger in a car, gravel/fuel/milk on a hauler.
        cargoRider.update(car, activeVehicle, !flying && taxi.enabled() && taxi.state().phase === 'toDropoff')
        if (excursion.enabled() && !flying) {
          const es = excursion.update(dt, car.x, car.z)
          excursionHud.set(es)
          if (es.justVisited) {
            audio.chime(true) // a sight reached rings out
            for (const b of FINISH_BURSTS) fireworks.fire(car.x + b.x, car.y + b.y, car.z + b.z)
          } else if (es.justFailed) {
            audio.thud() // ran out of time for that sight
          }
        }
        if (chase.enabled() && !flying) {
          const cs = chase.update(dt, car)
          chaseHud.set(cs)
          if (cs.justEscaped) {
            audio.chime(true) // you got away — a win rings out
            for (const b of FINISH_BURSTS) fireworks.fire(car.x + b.x, car.y + b.y, car.z + b.z)
          } else if (cs.justBusted) {
            audio.thud() // a cop caught you
          }
        }
        // Everything solid that moves: traffic, people, trains — but only those at
        // roughly the car's height. The circles are 2D, so without this you'd hit a
        // bot while flying 10m over it, or one on the road below while up on a bridge
        // deck. Each says how high it IS (bots and walkers ride bridge decks, so the
        // ground under them is the wrong answer — that was an invisible wall across
        // the street beneath a bridge); the terrain is only the fallback.
        const carY = car.y // local const: a closure over the mutable `car` would de-narrow it
        const hazards: Circle[] = hittable(
          [
            ...(traffic?.obstacles() ?? []),
            ...(buses?.obstacles() ?? []),
            ...(motorcycles?.obstacles() ?? []),
            ...(cyclists?.obstacles() ?? []),
            ...(people?.obstacles() ?? []),
            ...(trains?.obstacles() ?? []),
          ],
          carY,
          HAZARD_CLEAR,
          (x, z) => provider.heightAt(x, z),
        )
        // The demo drives with the same three inputs a player has, through the
        // same physics — so it drifts, it hits things, and it sounds right. Any
        // touch of the controls hands the wheel straight back. It reads the
        // BOOSTED spec, or it would cruise past a nitro bottle without using it,
        // and the hazards, or it would drive into a train.
        if (!flying && (autopilot.enabled() || attract) && !pause.paused()) {
          if (handsOn) {
            // You've taken the wheel: the demo's route is from wherever it left
            // off, and steering back to it means aiming through whatever is now
            // in between — usually a building. Pick the route up from where the
            // car actually is instead.
            autopilot.rehome(car)
          } else {
            input = autopilot.drive(car, activeSpec.maxSpeed, hazards)
          }
        }
        // What counts as "the ground" for the car: a deck when it is already
        // riding one, terrain otherwise. Judged from last frame's height, so
        // driving *under* a bridge doesn't teleport the car up onto it. stepCar
        // reads this, so gravity and jumps work off decks too.
        const prevY = car.y
        const surface: ElevationProvider = {
          heightAt: (x, z) => {
            const below = surfaceUnder(x, z, prevY, provider.heightAt(x, z), decks)
            // A roof you are above is ground, the same way a deck is: you flew
            // over it, you may land on it. Judged from last frame's height, so
            // driving past a tower at street level does not hoist the car onto
            // it — you have to have got up there yourself.
            const roof = roofUnder(x, z, grid)
            return roof !== null && prevY >= roof - ROOF_SNAP ? Math.max(below, roof) : below
          },
        }
        if (flying) {
          // Aircraft use the pure flight step; Space is climb, not brake, so the
          // ground brake is suppressed. `surface` still makes decks and roofs
          // landable, the same ground the car uses.
          car = stepFlight(
            car,
            { throttle: input.throttle, steer: input.steer, brake: false, lift },
            dt,
            grid,
            surface,
            activeSpec,
            FLIES[activeVehicle]!,
            airspace,
          )
          // Traffic and people are solid to low aircraft too, same bounce as a car.
          const movers: Circle[] = hazards
          if (movers.length) {
            const freed = resolveAgainstCircles(car.x, car.z, spec.radius, movers)
            if (freed.hit) {
              car.x = freed.x
              car.z = freed.z
              const closing = Math.max(0, -(car.vx * freed.nx + car.vz * freed.nz))
              const shove = Math.min(3, 0.5 + closing * 0.12)
              traffic?.shove(car.x, car.z, -freed.nx, -freed.nz, shove)
              people?.shove(car.x, car.z, -freed.nx, -freed.nz, shove)
              const b = bounce(car.vx, car.vz, freed.nx, freed.nz, HIT_BOUNCE)
              car.vx = b.vx * HIT_BLEED
              car.vz = b.vz * HIT_BLEED
              if (Math.hypot(car.vx, car.vz) > 6) audio.thud()
            }
          }
        } else if (replay.playing()) {
          // Retrace a recorded drive: set the pose straight from the clip and skip
          // the physics — playback is about where the car WENT, not re-simulating it.
          const p = replay.step(dt)
          if (p) car = { ...car, x: p.x, z: p.z, y: p.y, heading: p.heading, vx: 0, vz: 0, vy: 0 }
        } else {
          car = stepCar(car, input, dt, grid, surface, activeSpec)
          // Traffic and people are solid. They move, so they can't live in the
          // static grid: push the car out and bounce it off. You stop; they don't
          // get run over.
          const movers: Circle[] = hazards
          if (movers.length) {
            const freed = resolveAgainstCircles(car.x, car.z, spec.radius, movers)
            if (freed.hit) {
              car.x = freed.x
              car.z = freed.z
              // Knock whatever we rammed back too, not just the player. The normal
              // points from the thing hit toward the car, so the bot is shoved the
              // other way, harder the faster we drove into it (pre-bounce speed).
              const closing = Math.max(0, -(car.vx * freed.nx + car.vz * freed.nz))
              const shove = Math.min(3, 0.5 + closing * 0.12)
              traffic?.shove(car.x, car.z, -freed.nx, -freed.nz, shove)
              people?.shove(car.x, car.z, -freed.nx, -freed.nz, shove)
              const b = bounce(car.vx, car.vz, freed.nx, freed.nz, HIT_BOUNCE)
              car.vx = b.vx * HIT_BLEED
              car.vz = b.vz * HIT_BLEED
              if (Math.hypot(car.vx, car.vz) > 6) audio.thud() // a shunt you'd feel
            }
          }
          // Keep the car inside the world. The physics grid holds footprints, not
          // the map's edge, so nothing else stops you driving off into the void.
          confineToBounds(car, bounds, dt)
          replay.capture(car, dt) // records the pose only while recording; else a no-op
        }
        replayControls.set({
          recording: replay.recording(),
          playing: replay.playing(),
          hasClip: replay.hasClip(),
          duration: replay.duration(),
        })
        const onDeck = decks.heightAt(car.x, car.z) !== null && Math.abs(car.y - prevY) < 2.5
        const fwd = car.vx * Math.cos(car.heading) + car.vz * Math.sin(car.heading)
        const lat = -car.vx * Math.sin(car.heading) + car.vz * Math.cos(car.heading)
        // Aircraft show horizontal airspeed and an altitude readout above terrain;
        // the airspace warning lights up in the soft band near the map edge.
        const airSpeed = Math.hypot(car.vx, car.vz)
        const speedNow = flying ? airSpeed : Math.abs(fwd)
        hud.setSpeed(speedNow * 3.6)
        const cheb = Math.max(Math.abs(car.x), Math.abs(car.z))
        hud.setAltitude(flying ? car.y - provider.heightAt(car.x, car.z) : null)
        hud.setAirWarning(flying && !pause.paused() && cheb > airspace.softHalf)
        // Engine revs for the tacho: a smooth, per-vehicle model (src/app/revs.ts)
        // eases toward a speed-and-throttle target so the needle glides instead of
        // ticking through gears. Fed the BASE spec, so revs read against the
        // vehicle's own top speed and a nitro overshoot simply pins the redline.
        revs.update(dt, speedNow * 3.6, input.throttle, spec)
        hud.setRpm(revs.rpm())
        odometer += Math.hypot(car.vx, car.vz) * dt // ground distance travelled
        hud.setDistance(odometer)
        // Paused? Surface the exact pose so a bug screenshot is reproducible — and
        // WHAT is solid around the car, by name. "I'm stuck and there's nothing
        // there" is unfixable from a screenshot alone: this says whether a wall is
        // holding you (and which kind — a quay rail reads very differently from a
        // building) or a bot you cannot see, or genuinely nothing at all.
        hud.setDebug(
          pause.paused()
            ? `x ${car.x.toFixed(1)}  z ${car.z.toFixed(1)}  ${Math.round((((car.heading * 180) / Math.PI) % 360 + 360) % 360)}°  y ${car.y.toFixed(1)}
` +
              describeSolids(car.x, car.z, solidSources, hazards)
            : null,
        )
        // Parked and hands off? The engine fades out after a few seconds.
        const driving = speedNow > 0.4 || input.throttle !== 0 || (flying && (Math.abs(car.vy) > 0.4 || lift !== 0))
        if (pause.paused()) audio.silenceEngine()
        else audio.updateEngine(Math.min(1, speedNow / spec.maxSpeed), dt, driving)
        audio.updateSkid(pause.paused() || flying ? 0 : Math.min(1, Math.abs(lat) / 8))
        if (speedNow - prevForward < -6) audio.thud() // sudden drop ≈ impact
        // brake lights: handbrake, or throttling backwards while still rolling forward
        const braking = !flying && (input.brake || (input.throttle < 0 && fwd > 1))
        REAR_LIGHT_MAT.emissiveIntensity = braking ? REAR_LIGHT_BRAKE : REAR_LIGHT_IDLE
        // turn signals: blink once a steer has been held the same way for >1s
        const sdir = flying ? 0 : input.steer > 0.3 ? 1 : input.steer < -0.3 ? -1 : 0
        if (sdir !== 0 && sdir === steerDir) steerHold += dt
        else {
          steerDir = sdir
          steerHold = sdir !== 0 ? dt : 0
        }
        blinkClock += dt
        const blinkOn = steerHold > 0.5 && Math.floor(blinkClock / 0.4) % 2 === 0
        if (!frozen && indicatorTicked(prevBlinkOn, blinkOn)) audio.tick() // relay tick-tock
        prevBlinkOn = blinkOn
        TURN_RIGHT_MAT.emissiveIntensity = blinkOn && steerDir > 0 ? 2.4 : 0
        TURN_LEFT_MAT.emissiveIntensity = blinkOn && steerDir < 0 ? 2.4 : 0
        // Emergency beacons strobe red↔blue. The police / ambulance / fire-truck
        // roof bars share these two lens materials, so driving the intensities
        // here lights whichever emergency vehicle is on screen.
        const beaconOn = Math.floor(blinkClock * 6) % 2 === 0
        BEACON_RED.emissiveIntensity = beaconOn ? 3 : 0.15
        BEACON_BLUE.emissiveIntensity = beaconOn ? 0.15 : 3
        prevForward = speedNow
        if (!flying) driftFx.update(car, dt, provider)
        if (timeMode === 'cycle') timeOfDay = (timeOfDay + dt / CYCLE_SECONDS) % 1
        else {
          // A day/night lock still breathes: the sun eases a little either side of
          // its hold time and back, never crossing into the other half. `dt` is 0
          // while paused, so it holds still then, exactly as the cycle does.
          breathePhase += dt
          timeOfDay = breatheTime(timeMode, breathePhase)
        }
        applyDayNight(stage, timeOfDay, theme.current === 'neon')
        mist.setColor((stage.scene.fog as THREE.Fog).color) // veil matches the fog
        // keep the sun's shadow frustum centred on the car
        sunScratch.copy(stage.sun.position).normalize().multiplyScalar(240)
        stage.sun.position.set(car.x + sunScratch.x, car.y + sunScratch.y, car.z + sunScratch.z)
        stage.sun.target.position.set(car.x, car.y, car.z)
        stage.sun.target.updateMatrixWorld()
        menu.setTime(timeOfDay)
        const night = Math.max(0, Math.min(1, (0.12 - sunElevation(timeOfDay)) / 0.45))
        headlight.intensity = night * 4
        LAMP_MAT.emissiveIntensity = night * 1.6 // street lamps glow after dusk
        POOL_MAT.opacity = night * 0.5 // and throw a soft pool of light on the road
        facades?.setNight(night) // windows come on behind them
        // Roof skylights and service lamps glow warm and antenna beacons red
        // after dusk. In neon the theme owns the roofClutter materials (wireframe
        // + amber), so leave them alone; on return to day the theme restores day
        // values and this updates them again on the next frame.
        if (roofClutter && theme.current !== 'neon') roofClutter.setNight(night)
        sky2.update(dt, stage.camera.position.x, stage.camera.position.z, night)
        birds.update(dt, stage.camera.position.x, stage.camera.position.z, car.x, car.z)
        trains?.update(dt, night)
        // Advance the lights before the traffic, so a bot obeys this frame's phase
        // (not last frame's) when it decides whether to hold at a junction.
        trafficLights?.update(dt)
        traffic?.update(dt, car.x, car.z, night, trains?.obstacles())
        // Oncoming cars flinch aside when you barrel head-on at them (only the
        // player drives, so this is off during attract/replay/pause).
        if (!frozen) traffic?.reactToDriver(car.x, car.z, car.heading, fwd)
        people?.update(dt, car.x, car.z, trains?.obstacles()) // wait at a crossing, don't walk through a train
        boats?.update(dt)
        livingParking?.update(dt)
        buses?.update(dt, night > 0)
        motorcycles?.update(dt, night > 0)
        cyclists?.update(dt, night > 0)
        herds?.update(dt)
        crops?.update(dt, car.x, car.z, activeVehicle) // mows a strip only while you're in the combine
        // Bubbles stream off the car when it's sunk under water above its roof.
        const CAR_ROOF = 1.5 // metres from the car's floor to its roof
        let surfaceY = -Infinity
        for (const w of waterLevels) {
          if (w.level > surfaceY && pointInPolygon(car.x, car.z, w.ring)) surfaceY = w.level
        }
        bubbles.update(dt, surfaceY > car.y + CAR_ROOF, car, surfaceY)
        if (night > 0) {
          const hx = Math.cos(car.heading), hz = Math.sin(car.heading)
          headlight.position.set(car.x + hx * 2, car.y + 1.3, car.z + hz * 2)
          headlight.target.position.set(car.x + hx * 24, car.y, car.z + hz * 24)
          headlight.target.updateMatrixWorld()
        }
        // pull the camera in through tunnels, and when a building blocks the car
        camBlocked = viewBlocked(car.x, car.z, car.y + 1.5, stage.camera.position, camBlocked)
        const blocked = camBlocked
        const target = flying ? 1 : inTunnel(car.x, car.z) ? 0.42 : blocked ? 0.45 : 1
        // snap in quickly when blocked, ease back out gently once clear
        stage.camDistScale += (target - stage.camDistScale) * (1 - Math.exp(-(blocked ? 9 : 4) * dt))
        // bikes bank into corners; everything else stays upright
        const leanTarget = LEANS[activeVehicle] ? input.steer * Math.min(1, Math.abs(fwd) / 12) * MAX_LEAN : 0
        lean += (leanTarget - lean) * (1 - Math.exp(-6 * dt))
        // Wheels wind on toward the lock rather than snapping to it, so the
        // angle reflects how long you've held the turn.
        steerVis += (input.steer - steerVis) * (1 - Math.exp(-STEER_EASE * dt))
        // Flying? Hold the body level instead of tilting it to the terrain that's
        // skimming by underneath — at speed that ground normal changes every frame,
        // and the car twitched in all directions in the air. On the ground (car.y ≈
        // terrain) it still pitches to the slope as before.
        const airborne = car.y > provider.heightAt(car.x, car.z) + 1.5
        // A wheel dropping into an open manhole tips the body toward it — a quick
        // dip-and-recover. Off the ground (a jump) or floating (hovercraft) nothing
        // dips, so feed a no-hole query there and the tilt eases back to level.
        const overOpenCover = flying || airborne || HOVERS[activeVehicle] ? NO_HOLE : holeQuery
        if (flying) {
          if (dip.roll !== 0 || dip.pitch !== 0) dip = { roll: 0, pitch: 0 }
        } else {
          dip = stepDip(dip, car.x, car.z, car.heading, overOpenCover, dt)
        }
        syncCamera(
          stage,
          car,
          dt,
          provider,
          lean + dip.roll,
          flying || !!HOVERS[activeVehicle] || onDeck || airborne,
          steerVis,
          (car.tumble ?? 0) + dip.pitch,
          flying ? (car.bank ?? 0) : 0,
          flying,
        )
        // sky dome: gradient + sun disc following the cycle (hidden in neon, which paints its own flat bg)
        const skyOn = theme.current !== 'neon'
        sky.setVisible(skyOn)
        if (skyOn) {
          const s = sampleDayNight(timeOfDay)
          const sunVis = Math.max(0, Math.min(1, (sunElevation(timeOfDay) + 0.05) / 0.17))
          sunDir.copy(sunScratch).normalize()
          sky.update(stage.camera.position, s.sky, s.sun, sunDir, sunVis, night)
        }
        if (autoWeather) {
          autoWeatherTimer += dt
          if (autoWeatherTimer > AUTO_WEATHER_PERIOD) {
            autoWeatherTimer = 0
            autoWeatherIdx = (autoWeatherIdx + 1) % WEATHERS.length
            showWeather(WEATHERS[autoWeatherIdx])
          }
        }
        weather.update(stage.camera.position, dt)
        if (partyTimer && car) {
          const burst = partyTimer.tick(dt)
          if (burst) fireworks.fire(car.x + burst.x, car.y + burst.y, car.z + burst.z)
        }
        fireworks.update(dt)
        clouds.update(stage.camera.position, dt, car.y) // clouds ride above the land, not above sea level
        minimap.update(
          car,
          taxi.enabled()
            ? taxi.target()
            : excursion.enabled()
              ? excursion.target()
              : chase.enabled()
                ? chase.target() // the arrow points at the nearest cop — flee the other way
                : trial.nextGate(),
          taxi.enabled() ? (taxi.state().phase === 'toPickup' ? '#39e07a' : '#ffb020') : chase.enabled() ? '#ff5040' : undefined,
        )
        roadLabels.update(stage.camera, car.x, car.z)
        tileCuller?.update(stage.camera)
        stage.renderer.render(stage.scene, stage.camera)
        if (perfOn) {
          perf.sampleInfo(stage.renderer)
          // Real end-to-end frame interval, unclamped (performance.now between
          // completed renders incl. rAF wait + render), NOT the simulation dt.
          const frameNow = performance.now()
          perf.frame(frameNow - perfLastFrameAt)
          perfLastFrameAt = frameNow
          if (perf.done()) stopLoop?.() // measurement complete: stop drawing
        }
      })
    }
  } catch (e) {
    if (loadAbort.signal.aborted) {
      if (perfOn) reportPerfError(describePerfLoadError(query, new Error('aborted')))
      // The player cancelled. Don't flash an error — just clear the overlay and
      // leave them where they were: the start menu if nothing ever loaded, else
      // the map they were already driving (a cancelled in-game switch is a no-op).
      loading.hide()
      if (!currentCity) menu.open()
      else if (playAfterLoad !== null) {
        const m = playAfterLoad
        playAfterLoad = null
        menu.close()
        replayControls.setVisible(true)
        enterPlay(m)
      }
      return
    }
    // Perf measurement must fail fast and honestly on a bad/offline city — never
    // silently fall back to the demo and report its numbers as that city's.
    if (perfOn) {
      reportPerfError(describePerfLoadError(query, e))
      loading.error(t(e instanceof Error && e.message === 'city not found' ? 'error.cityNotFound' : 'error.loadFailed'))
      errorDismiss = setTimeout(() => loading.hide(), 5000)
      return
    }
    // Nothing has ever loaded and this wasn't already the demo: fall back to the
    // baked city rather than a dead menu, so the very first screen is never empty
    // when a service refuses. The `finally` kicks the queued demo load off.
    if (!currentCity && query !== DEMO_CITY) {
      queued = DEMO_CITY
      return
    }
    const key = e instanceof Error && e.message === 'city not found' ? 'error.cityNotFound' : 'error.loadFailed'
    loading.error(t(key))
    // Don't leave the failure notice — and, on a menu-driven load, the loading
    // screen — hanging forever: clear it after 5s and bring the start menu back
    // so another city can be tried.
    errorDismiss = setTimeout(() => {
      loading.hide()
      if (!currentCity) {
        menu.open() // nothing ever loaded — offer the (fixed-layout) menu to try again
        return
      }
      // We still have the map we were driving. A failed switch must NOT yank the
      // full menu over it — if a Play/Random/search pick failed, just drop into
      // the map we were already on; an in-game city change leaves the menu hidden
      // and this is a no-op, so we keep driving.
      if (playAfterLoad !== null) {
        const m = playAfterLoad
        playAfterLoad = null
        menu.close()
        replayControls.setVisible(true)
        enterPlay(m)
      }
    }, 5000)
  } finally {
    loading_ = false
    loading.setCancel(null) // the load is over one way or another — drop the Cancel button
    if (queued !== null) {
      const next = queued
      queued = null
      void loadCity(next)
    }
  }
}

/**
 * The one place a game mode is applied. Exactly one mode is ever active, so
 * turning one on turns the rest off: clear the trial/race gates when leaving them,
 * stop the taxi meter, hide the arcade pickups. Folds together what the old
 * applyTrial / applyTaxi / onArcade / onRace handlers each did.
 *
 * `race` implies the trial: racing round gates needs gates, and there is exactly
 * one way to lay them out.
 */
function applyMode(m: Mode): void {
  // Aircraft are free-roam only: ground modes never activate while one is selected.
  if (isFlying(vehicle) && m !== 'free') m = 'free'
  mode = m
  const wantsTrial = m === 'trial' || m === 'race'
  const wantsRace = m === 'race'
  // Trial / race gates + HUD + rivals.
  trial.setEnabled(wantsTrial)
  trialHud.setVisible(wantsTrial)
  if (wantsTrial && car) trial.reset(lastRoads, provider, car, worldExtent.reachBound)
  rivals.setEnabled(wantsRace)
  if (wantsRace && car) rivals.reset(lastRoads, grid, provider, car, trial.course())
  // Taxi shift.
  taxi.setEnabled(m === 'taxi')
  taxiHud.setVisible(m === 'taxi')
  if (m === 'taxi' && car) taxi.reset(lastRoads, provider, car, worldExtent.reachBound)
  // Excursion / tour of the city sights.
  excursion.setEnabled(m === 'excursion')
  excursionHud.setVisible(m === 'excursion')
  if (m === 'excursion' && car) excursion.reset(lastLandmarks, provider, car)
  // Cops & Robbers: an AI police car hunts the player.
  chase.setEnabled(m === 'chase')
  chaseHud.setVisible(m === 'chase')
  if (m === 'chase' && car) {
    chase.reset(lastRoads, grid, provider, car)
    theme.refreshMovers() // the freshly spawned cop cars are day-styled — flip them if we're in neon
  }
  // Arcade "find a car" pickups.
  carPickups.setEnabled(m === 'arcade')
}

// A ?city= link names the backdrop (and pre-fills the search); otherwise a random
// city drives itself behind the menu until you Play.
const linkCity = new URL(location.href).searchParams.get('city') || ''

const menu = createMenu(
  ui,
  {
    onPlay: (m) => {
      if (attract) startPlay(m)
      else {
        // In-session the big button is Resume/Apply: apply the picked mode, unpause
        // (Esc paused the sim to open the menu) and drop back into the game.
        applyMode(m)
        pause.set(false)
        menu.close()
      }
    },
    onContinue: startContinue,
    onCity: (q) => {
      if (attract) playCity(q)
      else {
        // A live session: swap to the new city and keep driving.
        pause.set(false)
        menu.close()
        void loadCity(q)
      }
    },
    onRandom: () => {
      const city = pickRandomCity(currentCity)
      menu.setCity(city)
      if (attract) playCity(city)
      else {
        pause.set(false)
        menu.close()
        void loadCity(city)
      }
    },
    onVehicle: selectVehicle,
    onMode: (m) => {
      // Recorded at start (applied on Play); applied live once a session is on.
      if (isFlying(vehicle) && m !== 'free') return
      if (attract) mode = m
      else applyMode(m)
    },
    onSetDefaultCity: (q) => setDefaultCity(q),
    onShareCity: () => void navigator.clipboard?.writeText(location.href),
    onSetView: (m) => theme.set(m),
    onAudioChange: (patch) => audio.setState(patch),
    onCustomMusic: (file) => {
      audio.resume() // the picker click is a user gesture — safe to start audio
      audio.setCustomMusic(file)
    },
    onRoadLabels: (on) => {
      setRoadLabels(on)
      roadLabels.setEnabled(on)
    },
    onSetTime: (tt) => {
      timeOfDay = tt
    },
    onDriftFx: (on) => {
      setDriftFx(on)
      driftFx.setEnabled(on)
    },
    onHud: (on) => {
      setHud(on)
      hud.setVisible(on)
    },
    onShadows: (on) => {
      setShadows(on)
      applyQuality(stage, getQuality(), on) // low quality keeps shadows off regardless
    },
    onClouds: (on) => {
      setClouds(on)
      clouds.setEnabled(on)
    },
    onRoadDetail: (on) => {
      setRoadDetail(on)
      if (roadDetailMesh) roadDetailMesh.visible = on
    },
    onDensity: (d) => {
      density = d
      setDensity(d)
      // Rebuild the populations at the new size. They're laid out at creation, so
      // there is nothing to resize in place — and a city reload would be a far
      // heavier way to do it.
      if (!car) return
      trains?.dispose()
      trains = createTrains(stage.scene, lastRailways, provider, Math.random, countFor(density, 5), lastRoads)
      // Lights before traffic: the bots obey them (see the load path above).
      trafficLights?.dispose()
      trafficLights = createTrafficLights(stage.scene, lastRoads, provider, Math.random, countFor(density, 5))
      traffic?.dispose()
      traffic = createTraffic(stage.scene, lastRoads, provider, Math.random, crowdFor(density, 16), lastParkedCars, decks, trafficLights)
      people?.dispose()
      people = createPedestrians(stage.scene, lastRoads, provider, Math.random, crowdFor(density, 22), lastWater, lastLat, decks, lastWaterHoles)
      boats?.dispose()
      boats = createBoats(stage.scene, lastWater, provider, Math.random, countFor(density, 4), lastWaterHoles, worldRadius)
      livingParking?.dispose()
      livingParking = createLivingParking(stage.scene, lastParking, provider, Math.random)
      buses?.dispose()
      buses = createBuses(stage.scene, lastRoads, lastBusStops, provider, Math.random, countFor(density, 4))
      motorcycles?.dispose()
      motorcycles = createMotorcycles(stage.scene, lastRoads, provider, Math.random, countFor(density, 4))
      cyclists?.dispose()
      cyclists = createCyclists(stage.scene, lastRoads, provider, Math.random, countFor(density, 4))
      theme.refreshMovers() // density rebuild puts fresh, day-styled movers in — re-flip if neon
      birds.dispose()
      birds = makeBirds()
    },
    onDemo: (on) => {
      setDemo(on)
      autopilot.setEnabled(on)
      if (on && car) autopilot.reset(lastRoads, car)
    },
    onNitro: (on) => {
      setNitro(on)
      nitro.setEnabled(on)
      if (!on) {
        boostTimer = 0
        boost = 0
      }
    },
    onFuel: (on) => {
      fuelUse = on
      setFuelUse(on)
      if (!on) fuel = 1 // switching it off tops the tank up at once
    },
    onFuelRate: (v) => {
      fuelRate = v
      setFuelRate(v)
    },
    onUnits: (u) => {
      setUnits(u)
      hud.setUnits(u)
    },
    onQuality: (q) => {
      setQuality(q)
      // Resolution scale + shadows apply live; antialias and particle counts
      // are fixed at construction and pick the new tier up on the next load.
      applyQuality(stage, q, getShadows())
    },
    onWeather: (w) => {
      setWeather(w)
      applyWeatherSetting(w)
    },
    onTimeMode: (m) => {
      timeMode = m
      setTimeMode(m)
      breathePhase = 0 // start a fresh lock on its hold time, then breathe from there
      // Locking to day or night jumps the sky there at once; cycle picks up from here.
      if (m === 'day') timeOfDay = DAY_TIME
      else if (m === 'night') timeOfDay = NIGHT_TIME
    },
    onZoom: (v) => {
      stage.camDist = clampCamDist(v)
      setZoom(stage.camDist)
    },
    onResetLocation: () => {
      // Put the car back on the start line. Not a reload: resetting where you are
      // has nothing to do with which city you're in, and reloading threw away the
      // city as well and took a fresh download to get back.
      clearSession()
      if (!car) return
      car.x = 0
      car.z = 0
      car.heading = 0
      car.vx = 0
      car.vz = 0
      car.vy = 0
      car.bank = undefined
      car.tumble = 0
      car.tumbleRate = 0
      if (isFlying(vehicle) && !attract) {
        // Aircraft reset to the same fresh-city spawn rule at the origin.
        const sp = freshAircraftSpawn(vehicle, 0, 0, 0)
        car.x = sp.x
        car.z = sp.z
        car.y = sp.y
        car.heading = sp.heading
      } else {
        car.y = provider.heightAt(0, 0) + (HOVERS[vehicle] ? HOVER_H : 0)
      }
      dip = createDip()
      hud.setAltitude(isFlying(vehicle) && !attract ? car.y - provider.heightAt(car.x, car.z) : null)
      hud.setAirWarning(false)
      boostTimer = 0
      boost = 0
      // Everything that was arranged around the old spot follows the car back.
      const spots = lastRoads
        .filter((r) => !r.bridge && !r.tunnel)
        .flatMap((r) => r.points)
        .filter((p) => Math.abs(p.x) <= worldRadius && Math.abs(p.z) <= worldRadius) // keep pickups on the map
      nitro.setSpots(spots, provider, car.x, car.z)
      cans.setSpots(spots, provider, car.x, car.z)
      autopilot.reset(lastRoads, car)
      if (trial.enabled()) {
        trial.reset(lastRoads, provider, car, worldExtent.reachBound)
        rivals.reset(lastRoads, grid, provider, car, trial.course()) // back on the start line with you
      }
    },
    onReset: () => {
      resetSettings()
      location.reload()
    },
  },
  {
    city: linkCity || getDefaultCity(),
    vehicle,
    hasSession: !!getSession(),
    view: theme.current,
    audio: audio.getState(),
    roadLabels: getRoadLabels(),
    time: timeOfDay,
    driftFx: getDriftFx(),
    hud: getHud(),
    shadows: getShadows(),
    clouds: getClouds(),
    roadDetail: getRoadDetail(),
    nitro: getNitro(),
    fuel: getFuelUse(),
    fuelRate: getFuelRate(),
    demo: getDemo(),
    quality: getQuality(),
    density,
    units: getUnits(),
    weather: getWeather(),
    timeMode,
    zoom: getZoom(),
  },
)
theme.onChange = (m) => menu.setViewMode(m)
// A ☰ button to open the menu — the only way in on touch, where there's no Esc.
createMenuButton(ui, () => menu.toggle())

/**
 * Whether a building stands between the car and the camera. Walks the sight line
 * and tests nearby footprints against the ray's height — far cheaper than
 * raycasting the merged city mesh every frame.
 */
function viewBlocked(cx: number, cz: number, cy: number, cam: THREE.Vector3, wasBlocked: boolean): boolean {
  const dx = cam.x - cx, dz = cam.z - cz, dy = cam.y - cy
  const len = Math.hypot(dx, dz)
  if (len < 1) return false
  // Hysteresis: it takes CAM_GRAZE metres under a roof to call the view blocked,
  // and CAM_GRAZE over it to call it clear again. On a bridge the car rides at
  // roof height, so the sight line grazes the rooftops and a bare comparison
  // flips every frame — the camera then snaps in and eases out over and over,
  // and that was the shake. The car was never moving.
  const margin = wasBlocked ? -CAM_GRAZE : CAM_GRAZE
  const steps = Math.min(14, Math.max(3, Math.ceil(len / 2)))
  for (let i = 1; i <= steps; i++) {
    const t = i / steps
    const x = cx + dx * t, z = cz + dz * t, y = cy + dy * t
    for (const fp of occGrid.near(x, z)) {
      const roof = provider.heightAt(x, z) + (occHeight.get(fp) ?? 0)
      if (y + margin < roof && pointInPolygon(x, z, fp)) return true
    }
  }
  return false
}

/** Whether (x,z) is on a tunnel segment (car is under a roof). */
function inTunnel(x: number, z: number): boolean {
  for (const s of tunnelSegs) {
    const dx = s.bx - s.ax, dz = s.bz - s.az
    const l2 = dx * dx + dz * dz
    let t = l2 > 0 ? ((x - s.ax) * dx + (z - s.az) * dz) / l2 : 0
    t = Math.max(0, Math.min(1, t))
    const ex = x - (s.ax + t * dx), ez = z - (s.az + t * dz)
    if (ex * ex + ez * ez < s.r2) return true
  }
  return false
}

const clampCamDist = (d: number): number => Math.min(CAM_DIST_MAX, Math.max(CAM_DIST_MIN, d))
stage.camDist = clampCamDist(getZoom()) // restore the saved zoom
const applyZoom = (d: number): void => {
  stage.camDist = clampCamDist(d)
  setZoom(stage.camDist)
  menu.setZoom(stage.camDist) // keep the menu slider in sync with the keys
}
window.addEventListener('keydown', (e) => {
  const tgt = e.target as HTMLElement | null
  if (tgt && (tgt.tagName === 'INPUT' || tgt.isContentEditable)) return // ignore while typing a city
  const hk = hotkeyFor(e.code) // by physical key, so these fire on any layout
  if (hk === 'zoomIn') applyZoom(stage.camDist - CAM_DIST_STEP)
  else if (hk === 'zoomOut') applyZoom(stage.camDist + CAM_DIST_STEP)
  else if (hk === 'neon' && !e.repeat) theme.toggle()
  else if (e.key === 'Escape') menu.toggle() // Esc opens/closes the menu (the pause button's own Esc handler freezes the sim)
})
// --- the menu: a live city drives itself behind it while you pick ---
function selectVehicle(type: VehicleType): void {
  if (type === vehicle) return
  const wasFlying = isFlying(vehicle)
  const prevMode = mode
  const next = vehicleAfterPick(vehicle, type, mode)
  vehicle = next.vehicle
  const nowFlying = isFlying(vehicle)
  if (next.mode !== prevMode) {
    if (attract) mode = next.mode
    else applyMode(next.mode)
    menu.setMode(next.mode)
  }
  if (nowFlying) {
    if (mode !== 'free') {
      if (attract) mode = 'free'
      else applyMode('free')
    }
    menu.setMode('free')
  }
  menu.setVehicle(vehicle)
  menu.setVehicleFlying(nowFlying)
  // Attract backdrop: an aircraft pick only records what Play will use; the
  // stage keeps showing the ground car the demo drives.
  const shown: VehicleType = attract && nowFlying ? 'car' : vehicle
  showVehicle(shown)
  audio.setVehicle(shown)
  if (!car) return
  if (attract) {
    if (!nowFlying) {
      car.vx = 0
      car.vz = 0
    }
    return
  }
  car.vx = 0
  car.vz = 0
  if (nowFlying) {
    car.vy = 0
    car.bank = undefined
    car.tumble = 0
    car.tumbleRate = 0
    if (replay.playing()) replay.stopPlay()
    if (replay.recording()) replay.stopRec()
    const sp = spawnAircraftAt(vehicle, car.x, car.z, car.heading)
    car.x = sp.x
    car.z = sp.z
    car.y = sp.y
    car.heading = sp.heading
    boostTimer = 0
    boost = 0
    dip = createDip()
    hud.setAltitude(car.y - provider.heightAt(car.x, car.z))
    hud.setAirWarning(false)
  } else if (wasFlying) {
    // Back to a ground vehicle from mid-air: put it on the surface under it —
    // a roof/deck when above one, terrain otherwise — never in the sky or inside
    // a building.
    car.vy = 0
    car.bank = undefined
    car.tumble = 0
    car.tumbleRate = 0
    const groundY = provider.heightAt(car.x, car.z)
    const below = surfaceUnder(car.x, car.z, car.y, groundY, decks)
    const roof = roofUnder(car.x, car.z, grid)
    const surfaceY = roof !== null && car.y >= roof - ROOF_SNAP ? Math.max(below, roof) : below
    car.y = surfaceY + (HOVERS[vehicle] ? HOVER_H : 0)
    hud.setAltitude(null)
    hud.setAirWarning(false)
  }
}
/**
 * Drop out of the attract backdrop and start a driving session in `m`. The car
 * and roads must already exist (the city is loaded): this runs either off the Play
 * button (playing the current backdrop) or at the tail of a load kicked off by
 * Random / city-search — see `playAfterLoad`.
 */
function enterPlay(m: Mode): void {
  attract = false
  const flyingPlay = isFlying(vehicle)
  if (flyingPlay && car) {
    // The backdrop was a ground car; show the picked aircraft and spawn it by
    // the fresh-city rule at the city's start pose (plane in clear air above,
    // helicopter on the ground ready to lift off).
    if (replay.playing()) replay.stopPlay()
    showVehicle(vehicle)
    audio.setVehicle(vehicle)
    menu.setVehicle(vehicle)
    menu.setVehicleFlying(true)
    menu.setMode('free')
    car.vx = 0
    car.vz = 0
    car.vy = 0
    car.bank = undefined
    car.tumble = 0
    car.tumbleRate = 0
    const sp = freshAircraftSpawn(vehicle, cityStart.x, cityStart.z, cityStart.heading)
    car.x = sp.x
    car.z = sp.z
    car.y = sp.y
    car.heading = sp.heading
    dip = createDip()
    boostTimer = 0
    boost = 0
    hud.setAltitude(car.y - provider.heightAt(car.x, car.z))
    hud.setAirWarning(false)
  }
  applyMode(flyingPlay ? 'free' : m) // the one place a mode is applied: trial/race/taxi/arcade, mutually exclusive
  menu.setSessionLive(true) // PLAY→Resume; the "resume saved session" Continue is now redundant
  autopilot.setEnabled(getDemo()) // restore the demo setting (off by default → you drive)
  if (getDemo() && car) autopilot.reset(lastRoads, car)
}
function startPlay(m: Mode): void {
  menu.close()
  replayControls.setVisible(true) // record / replay your drive, in-game
  audio.resume() // the Play click is a user gesture — safe to start audio
  enterPlay(m) // the backdrop is already loaded — play what you're watching
}
/**
 * Load `query` and play it: drop the menu controls now, and once the city lands,
 * enter the picked mode. Backs the Random button and the city search — which used
 * to only swap the backdrop and leave the menu (and the demo) up, so a click during
 * the opening backdrop load did nothing at all.
 */
function playCity(query: string): void {
  menu.enterLoading() // keep the animated backdrop up as a loading screen
  replayControls.setVisible(true)
  audio.resume() // user gesture — safe to start audio
  playAfterLoad = mode
  void loadCity(query)
}
function startContinue(): void {
  const sess = getSession()
  if (!sess) return
  attract = false
  continueSession = sess // snapshot now; a load-time autosave must not clobber it
  menu.enterLoading() // backdrop stays up as a loading screen while the city comes in
  replayControls.setVisible(true)
  audio.resume()
  autopilot.setEnabled(getDemo())
  void loadCity(sess.city) // loadCity resumes the saved pose when the city matches
}

// Boot: a share link loads its real city; otherwise the baked demo city shows
// instantly, with no network on the critical first-paint path. The player picks a
// real city from the menu (or resumes via Continue) whenever they want one.
void loadCity(linkCity || DEMO_CITY)

// persist the session (city + car pose) so a reload resumes in place.
// Never during the attract backdrop: the menu may have an aircraft picked while
// the stage still drives a ground car, and that mismatched pose must not be saved.
const saveSession = (): void => {
  if (car && currentCity && shouldSaveSession(attract, loading_)) {
    setSession({
      city: currentCity,
      x: car.x,
      z: car.z,
      heading: car.heading,
      dist: odometer,
      vehicle,
      ...sessionPose(vehicle, car),
    })
  }
}
setInterval(saveSession, 3000)
window.addEventListener('beforeunload', saveSession)

// Poll the deployed version.json; offer a reload once a newer build is live.
const updateNotice = createUpdateNotice(ui)
// A minute, not five. The bar can only appear in the window between a deploy and
// your next reload, and on a five-minute timer that window is usually shut
// before it ever fires.
const UPDATE_POLL_MS = 60 * 1000
async function checkForUpdate(): Promise<void> {
  try {
    const url = new URL('version.json', location.href)
    url.searchParams.set('t', String(Date.now())) // bypass any cache
    const res = await fetch(url, { cache: 'no-store' })
    if (!res.ok) return
    const { version } = (await res.json()) as { version?: string }
    if (version && version !== __APP_VERSION__) updateNotice.show(version)
  } catch {
    /* offline or not deployed yet — ignore */
  }
}
setInterval(() => void checkForUpdate(), UPDATE_POLL_MS)
// And the moment you come back to the tab: browsers throttle timers in
// background tabs, so returning to a tab left open all day would otherwise sit
// there saying nothing.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) void checkForUpdate()
})
window.addEventListener('focus', () => void checkForUpdate())
void checkForUpdate()

