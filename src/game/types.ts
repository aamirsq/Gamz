export type CityId = 'islamabad' | 'lahore' | 'karachi';

export type VehicleMode =
  | 'ambulance_1122'
  | 'edhi_turbo'
  | 'helicopter_1122'
  | 'drone_1122';

export type GamePhase =
  | 'title'
  | 'playing'
  | 'paused'
  | 'garage'
  | 'victory'
  | 'gameover';

export type CameraView = 'topdown' | 'gta6';

export type VehicleKind =
  | 'sedan'
  | 'taxi'
  | 'uber'
  | 'motorcycle'
  | 'rickshaw'
  | 'qingqi'
  | 'bus'
  | 'vip_escort';

export type HazardKind =
  | 'pothole'
  | 'puddle'
  | 'roadblock'
  | 'kmc_dig'
  | 'kmc_dirt'
  | 'aerial_crane'
  | 'traffic_wreck';

export type UpgradeId = 'engine' | 'siren' | 'suspension' | 'icu';

export type HospitalTier =
  | 'Major Public'
  | 'Major Private'
  | 'Major Trust'
  | 'Minor Private'
  | 'Minor Trust';

export interface HospitalInfo {
  id: string;
  cityId: CityId;
  name: string;
  shortName: string;
  area: string;
  tier: HospitalTier;
  rating: number; // Google Maps typical average rating (1..5)
  specialty: string;
}

export interface UpgradeLevels {
  engine: number;
  siren: number;
  suspension: number;
  icu: number;
}

export interface UpgradeDef {
  id: UpgradeId;
  name: string;
  effect: string;
  maxLevel: number;
  baseCost: number;
  costStep: number;
}

export interface CityPalette {
  asphalt: string;
  asphaltAlt: string;
  shoulder: string;
  curbA: string;
  curbB: string;
  laneMark: string;
  grass: string;
  grassAlt: string;
  foliageA: string;
  foliageB: string;
  water?: string;
  waterHighlight?: string;
  fogTint?: string;
  fogAlpha: number;
  rainAlpha: number;
  headlightAlpha: number;
  ambientDarkness: number;
  accent: string;
}

export interface CityConfig {
  id: CityId;
  name: string;
  roadName: string;
  defaultHospitalId: string;
  lanes: number;
  laneWidth: number;
  shoulderWidth: number;
  palette: CityPalette;
  hasCanal: boolean;
  hasSmog: boolean;
  hasRain: boolean;
  hasPalms: boolean;
  roadsideLeftSrc: string;
  roadsideRightSrc: string;
  kmcCoverage: number; // 0..1 fraction of road under KMC construction
}

export interface LevelConfig {
  index: number; // 0-based
  number: number; // 1-based
  cityId: CityId;
  vehicleMode: VehicleMode;
  defaultHospitalId: string;
  label: string;
  distanceMeters: number;
  baseDrainPerSec: number;
  trafficDensity: number;
  maxTraffic: number;
  hazardRate: number;
  vipRate: number;
  potholeRate: number;
  puddleRate: number;
  kmcDigRate: number;
  speedMult: number;
  parTimeSec: number;
  hasPoliticalBlockade?: boolean;
}

export interface VehicleSpec {
  kind: VehicleKind;
  width: number;
  height: number;
  minSpeed: number;
  maxSpeed: number;
  baseReactionDelay: number;
  stubbornness: number;
  pullSpeed: number;
  damage: number;
  nearMissBonus: number;
  weaveAmp: number;
  weaveFreq: number;
  colors: string[];
}

export interface TrafficVehicle {
  id: number;
  kind: VehicleKind;
  x: number;
  y: number;
  vx: number;
  speed: number;
  width: number;
  height: number;
  color: string;
  accentColor: string;
  lane: number;
  targetX: number;
  inSirenCone: boolean;
  sirenExposure: number;
  reactionDelay: number;
  yielding: boolean;
  yieldDir: -1 | 0 | 1;
  braking: boolean;
  nearMissed: boolean;
  collidedCooldown: number;
  hitFlash: number;
  weavePhase: number;
  cutTimer: number;
  cutDir: -1 | 0 | 1;
}

export interface RoadHazard {
  id: number;
  kind: HazardKind;
  x: number;
  y: number;
  width: number;
  height: number;
  triggered: boolean;
  label?: string;
}

export interface PlayerState {
  x: number;
  y: number;
  vx: number;
  speed: number;
  angle: number;
  sirenOn: boolean;
  nitro: number;
  nitroActive: boolean;
  vitals: number;
  vitalsTrail: number;
  invulnTimer: number;
  hitFlash: number;
  puddleTimer: number;
  dirtTimer: number;
  skidIntensity: number;
  driftActive: boolean;
  chassisDamage: number;
}

export interface LevelRewardBreakdown {
  basePay: number;
  vitalsBonus: number;
  speedBonus: number;
  nearMissBonus: number;
  totalEarned: number;
  rating: 'S' | 'A' | 'B' | 'C';
}

export interface RunSummary {
  levelNumber: number;
  cityName: string;
  vehicleMode: VehicleMode;
  hospital: HospitalInfo;
  vitals: number;
  elapsedSec: number;
  distanceMeters: number;
  targetDistanceMeters: number;
  score: number;
  bestScore: number;
  nearMisses: number;
  collisions: number;
  maxStreak: number;
  rewards: LevelRewardBreakdown | null;
}

export interface HudSnapshot {
  phase: GamePhase;
  levelIndex: number;
  levelNumber: number;
  cityId: CityId;
  cityName: string;
  roadName: string;
  vehicleMode: VehicleMode;
  vehicleLabel: string;
  hospital: HospitalInfo;
  speedKmh: number;
  distanceMeters: number;
  targetDistanceMeters: number;
  vitals: number;
  vitalsTrail: number;
  bpm: number;
  sirenOn: boolean;
  nitro: number;
  nitroActive: boolean;
  driftActive: boolean;
  inKmcZone: boolean;
  cash: number;
  score: number;
  bestScore: number;
  streak: number;
  multiplier: number;
  nearMisses: number;
  collisions: number;
  elapsedSec: number;
  puddleSlip: boolean;
  dirtBump: boolean;
  criticalAlert: boolean;
  politicalBlockadeActive: boolean;
  politicalClearProgress: number;
  quaidParkVisible: boolean;
  cameraView: CameraView;
  muted: boolean;
  upgrades: UpgradeLevels;
  highestLevel: number;
  summary: RunSummary | null;
}

export interface SavedProgress {
  bestScore: number;
  highestLevel: number;
  muted: boolean;
  cameraView?: CameraView;
}
