import { RescueAudio } from './audio';
import {
  CITIES,
  getHospitalById,
  getLevelConfig,
  MAX_LEVEL_CAMPAIGN,
  MAX_NITRO,
  PIXELS_PER_METER,
  PLAYER_HEIGHT,
  PLAYER_WIDTH,
  ROAD_EDGE_MARGIN,
  VEHICLE_MODE_LABELS,
  VEHICLE_SPECS,
} from './config';
import {
  aabbOverlap,
  advancePoliticalClearance,
  canAffordUpgrade,
  chooseYieldDirection,
  clamp,
  computeBpmFromVitals,
  computeCollisionPenalty,
  computeImpactDamage,
  computeLevelReward,
  computeNearMissReward,
  computeSpeedKmh,
  computeStreakMultiplier,
  computeVitalDrain,
  getDerivedStats,
  getRickshawBehaviorMultiplier,
  getSteeringGrip,
  getTrafficAccidentRate,
  getUpgradeCost,
  isAerialMode,
  isInsideSirenCone,
  isKmcConstructionZone,
  isNearMiss,
  shouldAllowFancyBus,
  shouldAllowTrafficAccidents,
  shouldShowOrangeTrain,
  shouldShowQuaidPark,
  shouldTriggerPoliticalBlockade,
  toggleCameraView,
} from './rules';
import { getGta6RoadBottomHalfW, renderGta6Scene } from './gta6Renderer';
import {
  CameraView,
  CityConfig,
  CityId,
  GamePhase,
  HospitalInfo,
  HudSnapshot,
  LevelConfig,
  PlayerState,
  RoadHazard,
  RunSummary,
  SavedProgress,
  TrafficVehicle,
  UpgradeId,
  UpgradeLevels,
  VehicleKind,
  VehicleMode,
} from './types';

const STORAGE_KEY = 'rescue_1122_rush_hour_v2';

interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  gravity: number;
}

interface FloatingText {
  active: boolean;
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

interface SkidMark {
  active: boolean;
  x: number;
  y: number;
  alpha: number;
  width: number;
  length: number;
}

interface RainDrop {
  x: number;
  y: number;
  speed: number;
  length: number;
}

const MAX_PARTICLES = 200;
const MAX_POPUPS = 18;
const MAX_SKIDS = 130;
const MAX_RAIN = 120;

interface RoadsideImages {
  left: HTMLImageElement | null;
  right: HTMLImageElement | null;
  leftLoaded: boolean;
  rightLoaded: boolean;
}

export class RescueGameEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private audio: RescueAudio;
  private onHudUpdate: (snapshot: HudSnapshot) => void;
  private onBeat?: (bpm: number, critical: boolean) => void;

  private width = 1280;
  private height = 720;
  private dpr = 1;
  private rafId = 0;
  private lastTime = 0;
  private lastHudPush = 0;
  private disposed = false;

  private phase: GamePhase = 'title';
  private levelIndex = 0;
  private level: LevelConfig = getLevelConfig(0);
  private city: CityConfig = CITIES.islamabad;
  private hospital: HospitalInfo = getHospitalById('isb_pims', 'islamabad');
  private selectedHospitalOverrides: Partial<Record<CityId, string>> = {};
  private vehicleMode: VehicleMode = 'ambulance_1122';
  private cameraView: CameraView = 'gta6';

  private cash = 0;
  private score = 0;
  private bestScore = 0;
  private highestLevel = 1;
  private upgrades: UpgradeLevels = { engine: 0, siren: 0, suspension: 0, icu: 0 };

  private distancePx = 0;
  private elapsedSec = 0;
  private scrollY = 0;
  private streak = 0;
  private maxStreak = 0;
  private nearMisses = 0;
  private collisions = 0;
  private summary: RunSummary | null = null;

  private trauma = 0;
  private hitstopTimer = 0;
  private animTime = 0;
  private ecgTimer = 0;
  private spawnTimer = 0;
  private hazardTimer = 0;
  private nextEntityId = 1;
  private roadblockCooldown = 0;
  private kmcCooldown = 0;
  private accidentCooldown = 0;
  private smogOffset = 0;
  private hornCooldown = 0;

  private politicalTriggered = false;
  private politicalActive = false;
  private politicalClearProgress = 0;
  private politicalBarricadeY = -300;
  private politicalClearedExitTimer = 0;

  private player: PlayerState = this.createInitialPlayer();
  private vehicles: TrafficVehicle[] = [];
  private hazards: RoadHazard[] = [];

  private particles: Particle[] = [];
  private particleCursor = 0;
  private popups: FloatingText[] = [];
  private popupCursor = 0;
  private skids: SkidMark[] = [];
  private skidCursor = 0;
  private rain: RainDrop[] = [];

  private roadsideCache: Record<CityId, RoadsideImages> = {
    islamabad: { left: null, right: null, leftLoaded: false, rightLoaded: false },
    lahore: { left: null, right: null, leftLoaded: false, rightLoaded: false },
    karachi: { left: null, right: null, leftLoaded: false, rightLoaded: false },
  };
  private quaidParkImg: HTMLImageElement | null = null;
  private quaidParkLoaded = false;

  private keys = new Set<string>();
  private touchState = { left: false, right: false, up: false, down: false, nitro: false };
  private touchDragActive = false;
  private touchDragTargetX: number | null = null;
  private resizeObserver: ResizeObserver | null = null;

  constructor(
    canvas: HTMLCanvasElement,
    onHudUpdate: (snapshot: HudSnapshot) => void,
    onBeat?: (bpm: number, critical: boolean) => void
  ) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Could not initialize 2D canvas context.');
    }
    this.ctx = context;
    this.onHudUpdate = onHudUpdate;
    this.onBeat = onBeat;

    const saved = this.loadProgress();
    this.bestScore = saved.bestScore;
    this.highestLevel = saved.highestLevel;
    this.audio = new RescueAudio(saved.muted);
    if (typeof window !== 'undefined') {
      const vp = new URLSearchParams(window.location.search).get('view');
      if (vp === 'topdown' || vp === 'gta6') {
        this.cameraView = vp;
      } else if (saved.cameraView === 'topdown' || saved.cameraView === 'gta6') {
        this.cameraView = saved.cameraView;
      }
    }

    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        active: false, x: 0, y: 0, vx: 0, vy: 0, size: 3,
        color: '#fff', alpha: 1, life: 0, maxLife: 0.4, gravity: 0,
      });
    }
    for (let i = 0; i < MAX_POPUPS; i++) {
      this.popups.push({
        active: false, x: 0, y: 0, vy: -50, text: '', color: '#fff', life: 0, maxLife: 1,
      });
    }
    for (let i = 0; i < MAX_SKIDS; i++) {
      this.skids.push({ active: false, x: 0, y: 0, alpha: 0, width: 5, length: 18 });
    }
    for (let i = 0; i < MAX_RAIN; i++) {
      this.rain.push({
        x: Math.random() * 1440,
        y: Math.random() * 900,
        speed: 680 + Math.random() * 260,
        length: 14 + Math.random() * 16,
      });
    }

    this.preloadRoadsideImages();
    this.handleResize();
    this.seedAmbientTraffic();
    this.bindEvents();
    this.mirrorBodyState();
    this.pushHudSnapshot();

    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
  }

  private preloadRoadsideImages(): void {
    (['islamabad', 'lahore', 'karachi'] as CityId[]).forEach((cid) => {
      const cfg = CITIES[cid];
      const leftImg = new Image();
      leftImg.onload = () => {
        this.roadsideCache[cid].leftLoaded = true;
      };
      leftImg.src = cfg.roadsideLeftSrc;
      this.roadsideCache[cid].left = leftImg;

      const rightImg = new Image();
      rightImg.onload = () => {
        this.roadsideCache[cid].rightLoaded = true;
      };
      rightImg.src = cfg.roadsideRightSrc;
      this.roadsideCache[cid].right = rightImg;
    });

    const qpImg = new Image();
    qpImg.onload = () => {
      this.quaidParkLoaded = true;
    };
    qpImg.src = '/assets/landmarks/mazar_quaid.jpg';
    this.quaidParkImg = qpImg;
  }

  private createInitialPlayer(): PlayerState {
    return {
      x: 0,
      y: this.height * 0.74,
      vx: 0,
      speed: 260,
      angle: 0,
      sirenOn: false,
      nitro: MAX_NITRO,
      nitroActive: false,
      vitals: 100,
      vitalsTrail: 100,
      invulnTimer: 0,
      hitFlash: 0,
      puddleTimer: 0,
      dirtTimer: 0,
      skidIntensity: 0,
      driftActive: false,
      chassisDamage: 0,
    };
  }

  private loadProgress(): SavedProgress {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { bestScore: 0, highestLevel: 1, muted: false, cameraView: 'gta6' };
      const parsed = JSON.parse(raw) as Partial<SavedProgress>;
      return {
        bestScore: typeof parsed.bestScore === 'number' ? parsed.bestScore : 0,
        highestLevel: typeof parsed.highestLevel === 'number' ? Math.max(1, parsed.highestLevel) : 1,
        muted: Boolean(parsed.muted),
        cameraView:
          parsed.cameraView === 'topdown' || parsed.cameraView === 'gta6'
            ? parsed.cameraView
            : 'gta6',
      };
    } catch {
      return { bestScore: 0, highestLevel: 1, muted: false, cameraView: 'gta6' };
    }
  }

  private saveProgress(): void {
    try {
      const payload: SavedProgress = {
        bestScore: this.bestScore,
        highestLevel: this.highestLevel,
        muted: this.audio.isMuted(),
        cameraView: this.cameraView,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage errors
    }
  }

  private mirrorBodyState(): void {
    if (typeof document === 'undefined') return;
    if (this.phase === 'victory' || this.phase === 'gameover') {
      document.body.dataset.state = 'gameover';
    } else {
      document.body.dataset.state = this.phase;
    }
  }

  private bindEvents(): void {
    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleFocusLoss);
    document.addEventListener('visibilitychange', this.handleFocusLoss);

    this.canvas.addEventListener('pointerdown', this.handleCanvasPointerDown);
    this.canvas.addEventListener('pointermove', this.handleCanvasPointerMove);
    this.canvas.addEventListener('pointerup', this.handleCanvasPointerUp);
    this.canvas.addEventListener('pointercancel', this.handleCanvasPointerUp);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    if (this.canvas.parentElement) {
      this.resizeObserver.observe(this.canvas.parentElement);
    }
    window.addEventListener('resize', this.handleResize);
  }

  private handleCanvasPointerDown = (e: PointerEvent): void => {
    if (e.pointerType !== 'touch' && e.pointerType !== 'pen') return;
    if (this.phase !== 'playing') return;
    this.audio.unlock(true);
    this.touchDragActive = true;
    this.setTouchDragTarget(e.clientX);
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      // ignore pointer capture issues
    }
  };

  private handleCanvasPointerMove = (e: PointerEvent): void => {
    if (!this.touchDragActive) return;
    if (this.phase !== 'playing') return;
    this.setTouchDragTarget(e.clientX);
  };

  private handleCanvasPointerUp = (): void => {
    this.touchDragActive = false;
    this.touchDragTargetX = null;
  };

  private handleResize = (): void => {
    const parent = this.canvas.parentElement;
    const w = parent ? parent.clientWidth : window.innerWidth;
    const h = parent ? parent.clientHeight : window.innerHeight;
    this.width = Math.max(320, w);
    this.height = Math.max(420, h);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    this.player.y = Math.round(this.height * (this.width < 600 ? 0.68 : 0.74));
  };

  private handleFocusLoss = (): void => {
    this.keys.clear();
    this.touchState = { left: false, right: false, up: false, down: false, nitro: false };
    this.touchDragActive = false;
    this.touchDragTargetX = null;
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    const code = e.code;
    if (
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Space'
    ) {
      e.preventDefault();
    }

    this.audio.unlock(true);

    if (e.repeat) {
      this.keys.add(code);
      return;
    }

    if (this.phase === 'title') {
      if (code === 'Enter' || code === 'Space') {
        this.startNewCampaign(0, true);
      }
      return;
    }

    if (code === 'KeyM') {
      this.toggleMute();
      return;
    }

    if (code === 'KeyV') {
      this.toggleCameraView();
      return;
    }

    if (this.phase === 'playing') {
      if (code === 'KeyP' || code === 'Escape') {
        this.togglePause();
        return;
      }
      if (code === 'Space') {
        this.toggleSiren();
      } else if (code === 'KeyR') {
        this.restartLevel();
      }
    } else if (this.phase === 'paused') {
      if (code === 'KeyP' || code === 'Escape') {
        this.togglePause();
      } else if (code === 'KeyR') {
        this.restartLevel();
      }
    } else if (this.phase === 'garage') {
      if (code === 'Enter' || code === 'Space') {
        this.startNextLevel();
      }
    } else if (this.phase === 'gameover' || this.phase === 'victory') {
      if (code === 'Enter' || code === 'Space') {
        if (this.phase === 'victory') {
          this.startNextLevel();
        } else {
          this.restartLevel();
        }
      }
    }

    this.keys.add(code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  // --- Public Controls API ---

  public previewCityOnTitle(cityId: CityId): void {
    if (this.phase !== 'title') return;
    if (this.city.id === cityId) return;
    this.city = CITIES[cityId];
    this.vehicleMode =
      cityId === 'karachi' ? 'edhi_turbo' : cityId === 'islamabad' ? 'ambulance_1122' : 'ambulance_1122';
    this.hospital = getHospitalById(this.selectedHospitalOverrides[cityId] ?? this.city.defaultHospitalId, cityId);
    this.seedAmbientTraffic();
    this.pushHudSnapshot();
  }

  public selectHospitalForCity(cityId: CityId, hospitalId: string): void {
    this.selectedHospitalOverrides[cityId] = hospitalId;
    if (this.city.id === cityId) {
      this.hospital = getHospitalById(hospitalId, cityId);
      this.pushHudSnapshot();
    }
  }

  public startNewCampaign(
    startLevelIndex = 0,
    fromUserGesture = true,
    hospitalId?: string
  ): void {
    if (fromUserGesture) this.audio.unlock(true);
    this.cash = 0;
    this.score = 0;
    this.upgrades = { engine: 0, siren: 0, suspension: 0, icu: 0 };
    if (hospitalId) {
      const cfg = getLevelConfig(startLevelIndex);
      this.selectedHospitalOverrides[cfg.cityId] = hospitalId;
    }
    this.startLevel(startLevelIndex, fromUserGesture);
  }

  public startLevel(index: number, fromUserGesture = true): void {
    if (fromUserGesture) this.audio.unlock(true);
    this.levelIndex = Math.max(0, index);
    this.level = getLevelConfig(this.levelIndex);
    this.city = CITIES[this.level.cityId];
    this.vehicleMode = this.level.vehicleMode;
    this.hospital = getHospitalById(
      this.selectedHospitalOverrides[this.city.id] ?? this.level.defaultHospitalId,
      this.city.id
    );

    this.distancePx = 0;
    this.elapsedSec = 0;
    this.streak = 0;
    this.maxStreak = 0;
    this.nearMisses = 0;
    this.collisions = 0;
    this.summary = null;
    this.trauma = 0;
    this.hitstopTimer = 0;
    this.spawnTimer = 0.6;
    this.hazardTimer = 1.4;
    this.roadblockCooldown = 4.5;
    this.kmcCooldown = 0;
    this.accidentCooldown = 7.5;
    this.politicalTriggered = false;
    this.politicalActive = false;
    this.politicalClearProgress = 0;
    this.politicalBarricadeY = -300;
    this.politicalClearedExitTimer = 0;

    this.vehicles = [];
    this.hazards = [];
    this.clearPools();

    this.player = this.createInitialPlayer();
    this.player.x = 0;
    this.player.sirenOn = true;
    this.keys.clear();
    this.touchState = { left: false, right: false, up: false, down: false, nitro: false };
    this.touchDragActive = false;
    this.touchDragTargetX = null;

    this.seedInitialLevelTraffic();

    this.phase = 'playing';
    this.audio.setPaused(false);
    this.mirrorBodyState();
    this.pushHudSnapshot();

    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  }

  public startNextLevel(): void {
    this.startLevel(this.levelIndex + 1, true);
  }

  public restartLevel(): void {
    this.startLevel(this.levelIndex, true);
  }

  public goToTitle(): void {
    this.phase = 'title';
    this.levelIndex = 0;
    this.level = getLevelConfig(0);
    this.city = CITIES.islamabad;
    this.vehicleMode = 'ambulance_1122';
    this.hospital = getHospitalById(this.selectedHospitalOverrides.islamabad ?? 'isb_pims', 'islamabad');
    this.summary = null;
    this.vehicles = [];
    this.hazards = [];
    this.clearPools();
    this.player = this.createInitialPlayer();
    this.player.x = this.getRoadHalfWidth() * 0.34;
    this.player.sirenOn = true;
    this.seedAmbientTraffic();
    this.audio.setPaused(false);
    this.mirrorBodyState();
    this.pushHudSnapshot();
  }

  public togglePause(): void {
    if (this.phase === 'playing') {
      this.phase = 'paused';
      this.keys.clear();
      this.audio.setPaused(true);
      this.mirrorBodyState();
      this.pushHudSnapshot();
    } else if (this.phase === 'paused') {
      this.phase = 'playing';
      this.lastTime = performance.now();
      this.audio.setPaused(false);
      this.mirrorBodyState();
      this.pushHudSnapshot();
    }
  }

  public toggleSiren(): void {
    this.audio.unlock(true);
    this.player.sirenOn = !this.player.sirenOn;
    if (this.player.sirenOn && this.hornCooldown <= 0) {
      this.audio.playHorn();
      this.hornCooldown = 0.6;
    }
    this.pushHudSnapshot();
  }

  public toggleMute(): void {
    this.audio.unlock(true);
    this.audio.setMuted(!this.audio.isMuted());
    this.saveProgress();
    this.pushHudSnapshot();
  }

  public toggleCameraView(): void {
    this.cameraView = toggleCameraView(this.cameraView);
    this.saveProgress();
    this.pushHudSnapshot();
  }

  public setCameraView(view: CameraView): void {
    if (this.cameraView === view) return;
    this.cameraView = view;
    this.saveProgress();
    this.pushHudSnapshot();
  }

  public buyUpgrade(id: UpgradeId): boolean {
    this.audio.unlock(true);
    if (!canAffordUpgrade(this.cash, id, this.upgrades)) return false;
    const cost = getUpgradeCost(id, this.upgrades[id]);
    this.cash -= cost;
    this.upgrades = { ...this.upgrades, [id]: this.upgrades[id] + 1 };
    this.audio.playUpgrade();
    this.pushHudSnapshot();
    return true;
  }

  public setTouchInput(partial: Partial<typeof this.touchState>): void {
    this.audio.unlock(true);
    this.touchState = { ...this.touchState, ...partial };
  }

  public setTouchDragTarget(clientX: number | null): void {
    if (clientX === null) {
      this.touchDragTargetX = null;
      return;
    }
    const rect = this.canvas.getBoundingClientRect();
    const localX = clientX - rect.left;
    const roadHalf = this.getRoadHalfWidth();
    const limitX = roadHalf - PLAYER_WIDTH / 2 - ROAD_EDGE_MARGIN * 0.35;
    if (this.cameraView === 'gta6') {
      const roadBottomHalfW = this.getGta6RoadBottomHalfW();
      const norm = clamp((localX - this.width / 2) / Math.max(80, roadBottomHalfW * 0.92), -1, 1);
      this.touchDragTargetX = clamp(norm * limitX, -limitX, limitX);
      return;
    }
    this.touchDragTargetX = clamp(localX - this.getRoadCenter(), -limitX, limitX);
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleFocusLoss);
    document.removeEventListener('visibilitychange', this.handleFocusLoss);
    this.canvas.removeEventListener('pointerdown', this.handleCanvasPointerDown);
    this.canvas.removeEventListener('pointermove', this.handleCanvasPointerMove);
    this.canvas.removeEventListener('pointerup', this.handleCanvasPointerUp);
    this.canvas.removeEventListener('pointercancel', this.handleCanvasPointerUp);
    window.removeEventListener('resize', this.handleResize);
    this.resizeObserver?.disconnect();
    this.audio.dispose();
  }

  // --- Geometry Helpers ---

  private getRoadCenter(): number {
    if (this.phase === 'title' && this.width >= 1024) {
      return Math.round(this.width * 0.64);
    }
    return this.width / 2;
  }

  private getRoadWidth(): number {
    const raw = this.city.lanes * this.city.laneWidth;
    if (this.width < 560) {
      return Math.max(246, Math.min(raw, this.width - 66));
    }
    return Math.min(raw, this.width * 0.54);
  }

  private getRoadHalfWidth(): number {
    return this.getRoadWidth() / 2;
  }

  private getLaneWidth(): number {
    return this.getRoadWidth() / this.city.lanes;
  }

  private laneCenterX(laneIndex: number): number {
    const lw = this.getLaneWidth();
    return -this.getRoadHalfWidth() + lw * (laneIndex + 0.5);
  }

  private clearPools(): void {
    for (const p of this.particles) p.active = false;
    for (const t of this.popups) t.active = false;
    for (const s of this.skids) s.active = false;
  }

  private seedAmbientTraffic(): void {
    this.vehicles = [];
    const lanes = this.city.lanes;
    const pool: VehicleKind[] = shouldAllowFancyBus(this.city.id)
      ? ['bus', 'rickshaw', 'taxi', 'uber', 'motorcycle', 'sedan']
      : this.city.id === 'lahore'
        ? ['uber', 'taxi', 'qingqi', 'rickshaw', 'motorcycle', 'sedan']
        : ['uber', 'taxi', 'sedan', 'motorcycle', 'vip_escort', 'sedan'];
    for (let i = 0; i < 6; i++) {
      const lane = i % lanes;
      if (lane === Math.min(lanes - 1, 2)) continue;
      this.spawnSpecificVehicle(pool[i % pool.length], lane, 80 + i * 118);
    }
  }

  private seedInitialLevelTraffic(): void {
    const lanes = this.city.lanes;
    const safeLane = Math.floor(lanes / 2);
    for (let i = 0; i < 3; i++) {
      let lane = i % lanes;
      if (lane === safeLane) lane = (lane + 1) % lanes;
      this.spawnSpecificVehicle(
        i === 0 ? 'taxi' : i === 1 ? 'motorcycle' : 'uber',
        lane,
        140 - i * 160
      );
    }
  }

  private pickVehicleKind(): VehicleKind {
    const r = Math.random();
    if (this.city.id === 'islamabad') {
      if (r < 0.28) return 'sedan';
      if (r < 0.48) return 'uber';
      if (r < 0.62) return 'taxi';
      if (r < 0.8) return 'motorcycle';
      if (r < 0.92) return 'vip_escort';
      return 'rickshaw';
    }
    if (this.city.id === 'lahore') {
      // No fancy buses in Lahore; lively mix of bikes, qingqi, rickshaws, taxis, Ubers & private cars
      if (r < 0.24) return 'motorcycle';
      if (r < 0.42) return 'qingqi';
      if (r < 0.59) return 'rickshaw';
      if (r < 0.72) return 'taxi';
      if (r < 0.86) return 'uber';
      return 'sedan';
    }
    // Karachi ONLY: Fancy decorated truck-art buses on the road!
    if (shouldAllowFancyBus(this.city.id) && r < 0.24) return 'bus';
    if (r < 0.42) return 'rickshaw';
    if (r < 0.56) return 'taxi';
    if (r < 0.68) return 'uber';
    if (r < 0.81) return 'motorcycle';
    if (r < 0.92) return 'sedan';
    return 'qingqi';
  }

  private spawnSpecificVehicle(kind: VehicleKind, lane: number, y: number): void {
    const spec = VEHICLE_SPECS[kind];
    const x = this.laneCenterX(lane);
    const speed =
      (spec.minSpeed + Math.random() * (spec.maxSpeed - spec.minSpeed)) * this.level.speedMult;
    const color = spec.colors[Math.floor(Math.random() * spec.colors.length)];
    const accents = ['#facc15', '#ec4899', '#10b981', '#38bdf8', '#fb923c'];
    const accentColor = accents[Math.floor(Math.random() * accents.length)];
    const isRickshaw = kind === 'rickshaw' || kind === 'qingqi';
    const rickMult = isRickshaw ? getRickshawBehaviorMultiplier(this.city.id) : null;
    const isStubborn = Math.random() < spec.stubbornness * (rickMult?.stubbornnessMult ?? 1);
    const reactionDelay =
      spec.baseReactionDelay * (isStubborn ? 1.55 : 0.85) * (rickMult?.reactionDelayMult ?? 1);
    const cutBase = (2 + Math.random() * 3.5) * (rickMult?.cutIntervalMult ?? 1);

    this.vehicles.push({
      id: this.nextEntityId++,
      kind,
      x,
      y,
      vx: 0,
      speed,
      width: spec.width,
      height: spec.height,
      color,
      accentColor,
      lane,
      targetX: x,
      inSirenCone: false,
      sirenExposure: 0,
      reactionDelay,
      yielding: false,
      yieldDir: 0,
      braking: false,
      nearMissed: false,
      collidedCooldown: 0,
      hitFlash: 0,
      weavePhase: Math.random() * Math.PI * 2,
      cutTimer: cutBase,
      cutDir: 0,
    });
  }

  private trySpawnTraffic(): void {
    if (this.vehicles.length >= this.level.maxTraffic) return;
    const lanes = this.city.lanes;
    const kind = this.pickVehicleKind();
    const spec = VEHICLE_SPECS[kind];

    const openLanes: number[] = [];
    let blockedCount = 0;
    for (let l = 0; l < lanes; l++) {
      const lx = this.laneCenterX(l);
      let occupied = false;
      for (const v of this.vehicles) {
        if (Math.abs(v.x - lx) < this.getLaneWidth() * 0.62 && v.y < 140) {
          occupied = true;
          break;
        }
      }
      if (occupied) blockedCount++;
      else openLanes.push(l);
    }

    if (openLanes.length === 0 || blockedCount >= lanes - 1) return;

    const lane = openLanes[Math.floor(Math.random() * openLanes.length)];
    this.spawnSpecificVehicle(kind, lane, -spec.height - 40);
  }

  private trySpawnHazard(distanceMeters: number): void {
    if (isAerialMode(this.vehicleMode)) {
      // High-altitude hazards for Islamabad Air Chopper & Drone: construction cranes / towers
      const lane = Math.floor(Math.random() * this.city.lanes);
      this.hazards.push({
        id: this.nextEntityId++,
        kind: 'aerial_crane',
        x: this.laneCenterX(lane),
        y: -110,
        width: this.getLaneWidth() * 0.85,
        height: 44,
        triggered: false,
        label: this.vehicleMode === 'drone_1122' ? 'NO-FLY ZONE' : 'CRANE BOOM',
      });
      return;
    }

    // Karachi 50% KMC Municipal Construction & Digging Zones
    const inKmc = isKmcConstructionZone(distanceMeters, this.city.kmcCoverage);
    if (inKmc && this.kmcCooldown <= 0) {
      const lane = Math.random() < 0.55 ? 0 : this.city.lanes - 1;
      const digW = this.getLaneWidth() * 1.15;
      this.hazards.push({
        id: this.nextEntityId++,
        kind: 'kmc_dig',
        x: this.laneCenterX(lane),
        y: -140,
        width: digW,
        height: 150,
        triggered: false,
        label: 'KMC DIGGING',
      });
      // Adjacent dusty gravel patch in next lane over
      const nextLane = lane === 0 ? 1 : lane - 1;
      this.hazards.push({
        id: this.nextEntityId++,
        kind: 'kmc_dirt',
        x: this.laneCenterX(nextLane),
        y: -140,
        width: this.getLaneWidth() * 0.88,
        height: 130,
        triggered: false,
      });
      this.kmcCooldown = 2.0;
      return;
    }

    const roll = Math.random();
    if (roll < this.level.vipRate && this.roadblockCooldown <= 0) {
      const side = Math.random() < 0.5 ? 0 : this.city.lanes - 1;
      this.hazards.push({
        id: this.nextEntityId++,
        kind: 'roadblock',
        x: this.laneCenterX(side),
        y: -90,
        width: this.getLaneWidth() * 0.88,
        height: 44,
        triggered: false,
      });
      this.roadblockCooldown = 8.5;
      return;
    }

    // Later stages (Lv 4+): periodic multi-car traffic accidents partially blocking a lane
    if (
      shouldAllowTrafficAccidents(this.level.number) &&
      this.accidentCooldown <= 0 &&
      Math.random() < getTrafficAccidentRate(this.level.number)
    ) {
      const lanes = this.city.lanes;
      const lane = clamp(
        Math.floor(Math.random() * lanes),
        0,
        lanes - 1
      );
      const ax = this.laneCenterX(lane);
      const activeWrecks = this.hazards.filter((h) => h.kind === 'traffic_wreck').length;
      if (activeWrecks < 2) {
        this.hazards.push({
          id: this.nextEntityId++,
          kind: 'traffic_wreck',
          x: ax,
          y: -120,
          width: Math.min(this.getLaneWidth() * 1.18, 92),
          height: 92,
          triggered: false,
          label: 'ACCIDENT',
        });
        this.accidentCooldown = Math.max(7.5, 14 - this.level.number * 0.55);
        return;
      }
    }

    const r2 = Math.random();
    if (r2 < this.level.puddleRate) {
      const lane = Math.floor(Math.random() * this.city.lanes);
      this.hazards.push({
        id: this.nextEntityId++,
        kind: 'puddle',
        x: this.laneCenterX(lane),
        y: -110,
        width: this.getLaneWidth() * 0.82,
        height: 92,
        triggered: false,
      });
    } else if (r2 < this.level.puddleRate + this.level.potholeRate) {
      const lane = Math.floor(Math.random() * this.city.lanes);
      this.hazards.push({
        id: this.nextEntityId++,
        kind: 'pothole',
        x: this.laneCenterX(lane) + (Math.random() - 0.5) * 20,
        y: -80,
        width: 44,
        height: 36,
        triggered: false,
      });
    }
  }

  // --- Particle & Popup Spawners ---

  private spawnParticle(
    x: number,
    y: number,
    vx: number,
    vy: number,
    size: number,
    color: string,
    maxLife: number,
    gravity = 0
  ): void {
    const p = this.particles[this.particleCursor];
    this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;
    p.active = true;
    p.x = x;
    p.y = y;
    p.vx = vx;
    p.vy = vy;
    p.size = size;
    p.color = color;
    p.alpha = 1;
    p.life = 0;
    p.maxLife = maxLife;
    p.gravity = gravity;
  }

  private spawnBurst(x: number, y: number, count: number, color: string, speed = 170): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = speed * (0.35 + Math.random() * 0.75);
      this.spawnParticle(
        x, y, Math.cos(a) * spd, Math.sin(a) * spd,
        2.5 + Math.random() * 3.5, color, 0.28 + Math.random() * 0.25, 140
      );
    }
  }

  private spawnPopup(x: number, y: number, text: string, color: string): void {
    const f = this.popups[this.popupCursor];
    this.popupCursor = (this.popupCursor + 1) % MAX_POPUPS;
    f.active = true;
    f.x = x;
    f.y = y;
    f.vy = -58;
    f.text = text;
    f.color = color;
    f.life = 0;
    f.maxLife = 0.95;
  }

  private addSkid(x: number, y: number, alpha = 0.38, width = 5, length = 18): void {
    const s = this.skids[this.skidCursor];
    this.skidCursor = (this.skidCursor + 1) % MAX_SKIDS;
    s.active = true;
    s.x = x;
    s.y = y;
    s.alpha = alpha;
    s.width = width;
    s.length = length;
  }

  // --- Loop ---

  private loop = (now: number): void => {
    if (this.disposed) return;
    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

    this.update(dt);
    this.render();

    if (now - this.lastHudPush >= 95) {
      this.pushHudSnapshot();
      this.lastHudPush = now;
    }

    this.rafId = requestAnimationFrame(this.loop);
  };

  private update(dt: number): void {
    this.animTime += dt;
    this.trauma = Math.max(0, this.trauma - dt * 1.9);
    this.hornCooldown = Math.max(0, this.hornCooldown - dt);

    if (this.phase === 'paused') return;

    if (this.phase === 'title') {
      this.updateTitleCruise(dt);
      return;
    }

    if (this.phase !== 'playing') {
      this.scrollY += 95 * dt;
      this.updateParticles(dt, 95);
      this.updateRain(dt);
      this.audio.updateLoops(dt, false, 0, false, false, 0, this.vehicleMode);
      return;
    }

    if (this.hitstopTimer > 0) {
      this.hitstopTimer -= dt;
      this.player.hitFlash = Math.max(0, this.player.hitFlash - dt * 10);
      this.updateParticles(dt * 0.25, 0);
      return;
    }

    const stats = getDerivedStats(this.upgrades, this.vehicleMode);
    const aerial = isAerialMode(this.vehicleMode);

    this.elapsedSec += dt;
    this.roadblockCooldown = Math.max(0, this.roadblockCooldown - dt);
    this.kmcCooldown = Math.max(0, this.kmcCooldown - dt);
    this.accidentCooldown = Math.max(0, this.accidentCooldown - dt);
    this.player.invulnTimer = Math.max(0, this.player.invulnTimer - dt);
    this.player.hitFlash = Math.max(0, this.player.hitFlash - dt * 8);
    this.player.puddleTimer = Math.max(0, this.player.puddleTimer - dt);
    this.player.dirtTimer = Math.max(0, this.player.dirtTimer - dt);

    const steerLeft = this.keys.has('ArrowLeft') || this.keys.has('KeyA') || this.touchState.left;
    const steerRight = this.keys.has('ArrowRight') || this.keys.has('KeyD') || this.touchState.right;
    const throttle = this.keys.has('ArrowUp') || this.keys.has('KeyW') || this.touchState.up;
    const brake = this.keys.has('ArrowDown') || this.keys.has('KeyS') || this.touchState.down;
    const wantNitro =
      this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchState.nitro;

    // Check trigger for hard-level political convoy / rally blockade near hospital
    const preDistanceMeters = this.distancePx / PIXELS_PER_METER;
    const preRemainingMeters = this.level.distanceMeters - preDistanceMeters;
    if (
      !aerial &&
      shouldTriggerPoliticalBlockade(
        preRemainingMeters,
        Boolean(this.level.hasPoliticalBlockade),
        this.politicalTriggered
      )
    ) {
      this.politicalTriggered = true;
      this.politicalActive = true;
      this.politicalClearProgress = 0;
      this.politicalBarricadeY = this.player.y - 165;
      this.audio.playHorn();
      this.trauma = Math.min(1, this.trauma + 0.45);
      this.spawnPopup(
        this.getRoadCenter() + this.player.x,
        this.player.y - 78,
        'POLITICAL RALLY! ROAD CLOSED!',
        '#fbbf24'
      );
      this.pushHudSnapshot();
    }

    if (this.politicalActive) {
      // Road is completely closed — traffic and ambulance stop completely!
      this.player.nitroActive = false;
      this.player.speed = Math.max(0, this.player.speed - 720 * dt);
      this.politicalClearProgress = advancePoliticalClearance(
        this.politicalClearProgress,
        this.player.sirenOn,
        this.upgrades.siren,
        dt
      );
      if (this.politicalClearProgress >= 100) {
        this.politicalActive = false;
        this.politicalClearedExitTimer = 1.6;
        this.player.speed = 240;
        this.audio.playHorn();
        this.spawnBurst(this.getRoadCenter(), this.politicalBarricadeY, 18, '#34d399', 180);
        this.spawnPopup(
          this.getRoadCenter() + this.player.x,
          this.player.y - 78,
          'Shoulder Open! GO GO GO!',
          '#34d399'
        );
        this.pushHudSnapshot();
      }
    } else {
      if (this.politicalClearedExitTimer > 0) {
        this.politicalClearedExitTimer = Math.max(0, this.politicalClearedExitTimer - dt);
      }

      if (wantNitro && this.player.nitro > 4) {
        this.player.nitroActive = true;
        this.player.nitro = Math.max(0, this.player.nitro - (this.vehicleMode === 'edhi_turbo' ? 28 : 38) * dt);
      } else {
        this.player.nitroActive = false;
        this.player.nitro = Math.min(MAX_NITRO, this.player.nitro + stats.nitroRechargePerSec * dt);
      }

      const dirtDrag = !aerial && this.player.dirtTimer > 0 ? 0.8 : 1;
      const targetCruise = (this.player.nitroActive
        ? stats.topSpeed + stats.nitroBoostSpeed
        : throttle
          ? stats.topSpeed
          : brake
            ? 165
            : stats.topSpeed * 0.72) * dirtDrag;

      const accelRate = this.player.nitroActive ? stats.accel * 1.9 : brake ? stats.accel * 1.6 : stats.accel;
      if (this.player.speed < targetCruise) {
        this.player.speed = Math.min(targetCruise, this.player.speed + accelRate * dt);
      } else {
        this.player.speed = Math.max(targetCruise, this.player.speed - accelRate * 0.9 * dt);
      }
    }

    const grip = aerial ? 1.05 : getSteeringGrip(this.player.puddleTimer > 0, this.player.dirtTimer > 0);
    const maxLatSpeed = (355 + this.upgrades.engine * 14) * stats.lateralSpeedMult;
    let targetVx = 0;
    let activeSteer = false;

    if (this.politicalActive) {
      // Locked in bumper-to-bumper jam with slight wheel wiggle
      const steerDir = (steerRight ? 1 : 0) - (steerLeft ? 1 : 0);
      targetVx = steerDir * 42;
      activeSteer = steerDir !== 0;
    } else if (this.touchDragTargetX !== null) {
      // Direct touch-screen drag steering toward finger position
      const dx = this.touchDragTargetX - this.player.x;
      targetVx = clamp(dx * 9.5, -maxLatSpeed * 1.25, maxLatSpeed * 1.25);
      activeSteer = Math.abs(dx) > 4;
    } else {
      const steerDir = (steerRight ? 1 : 0) - (steerLeft ? 1 : 0);
      targetVx = steerDir * maxLatSpeed * (this.player.puddleTimer > 0 && !aerial ? 1.18 : 1);
      activeSteer = steerDir !== 0;
    }

    const blend = Math.min(1, dt * (activeSteer ? 13.5 : 10.5) * grip);
    this.player.vx += (targetVx - this.player.vx) * blend;
    this.player.x += this.player.vx * dt;

    // Fast & Furious Edhi Turbo drift detection
    this.player.driftActive =
      !this.politicalActive &&
      this.vehicleMode === 'edhi_turbo' &&
      Math.abs(this.player.vx) > 220 &&
      this.player.speed > 420;

    if (this.player.driftActive) {
      this.player.nitro = Math.min(MAX_NITRO, this.player.nitro + 12 * dt); // drifting refills turbo!
    }

    const targetAngle = clamp(this.player.vx / (this.player.driftActive ? 980 : 1450), -0.28, 0.28);
    this.player.angle += (targetAngle - this.player.angle) * Math.min(1, dt * 14);

    // Road curb collision (aerial units glide cleanly over curbs!)
    const roadHalf = this.getRoadHalfWidth();
    const limitX = roadHalf - PLAYER_WIDTH / 2 - ROAD_EDGE_MARGIN * 0.35;
    if (this.player.x < -limitX) {
      this.player.x = -limitX;
      if (!aerial && this.player.vx < -95) {
        this.applyDamage(6, true, 'Curb Scrape!');
      }
      this.player.vx = Math.abs(this.player.vx) * 0.3;
    } else if (this.player.x > limitX) {
      this.player.x = limitX;
      if (!aerial && this.player.vx > 95) {
        this.applyDamage(6, true, 'Curb Scrape!');
      }
      this.player.vx = -Math.abs(this.player.vx) * 0.3;
    }

    const worldStep = this.player.speed * dt;
    this.scrollY += worldStep;
    this.distancePx += worldStep;
    this.smogOffset += dt * 32;

    const roadCenter = this.getRoadCenter();
    const px = roadCenter + this.player.x;

    // Exhaust flames / Edhi Turbo drift smoke
    if (this.player.nitroActive && !aerial) {
      const colA = this.vehicleMode === 'edhi_turbo' ? '#22d3ee' : '#38bdf8';
      const colB = this.vehicleMode === 'edhi_turbo' ? '#f43f5e' : '#f59e0b';
      [-10, 10].forEach((ox) => {
        this.spawnParticle(
          px + ox + (Math.random() - 0.5) * 4,
          this.player.y + PLAYER_HEIGHT / 2 - 2,
          (Math.random() - 0.5) * 32,
          170 + Math.random() * 90,
          this.vehicleMode === 'edhi_turbo' ? 5 + Math.random() * 4 : 4 + Math.random() * 3,
          Math.random() < 0.5 ? colA : colB,
          0.18 + Math.random() * 0.1
        );
      });
    }

    if (this.player.driftActive) {
      this.spawnParticle(
        px - 14, this.player.y + PLAYER_HEIGHT / 2 - 8,
        -this.player.vx * 0.18 + (Math.random() - 0.5) * 28, 70,
        5 + Math.random() * 5, 'rgba(226, 232, 240, 0.72)', 0.32
      );
      this.spawnParticle(
        px + 14, this.player.y + PLAYER_HEIGHT / 2 - 8,
        -this.player.vx * 0.18 + (Math.random() - 0.5) * 28, 70,
        5 + Math.random() * 5, 'rgba(226, 232, 240, 0.72)', 0.32
      );
    }

    if (!aerial && (brake || this.player.puddleTimer > 0 || Math.abs(this.player.vx) > 250)) {
      const alpha = this.player.puddleTimer > 0 ? 0.25 : brake || this.player.driftActive ? 0.46 : 0.22;
      this.addSkid(px - 13, this.player.y + PLAYER_HEIGHT / 2 - 6, alpha);
      this.addSkid(px + 13, this.player.y + PLAYER_HEIGHT / 2 - 6, alpha);
    }

    // Passive vital drain (slightly slowed while gridlocked at rally blockade)
    const drain = computeVitalDrain(
      this.politicalActive ? this.level.baseDrainPerSec * 0.65 : this.level.baseDrainPerSec,
      this.upgrades,
      dt
    );
    this.player.vitals = Math.max(0, this.player.vitals - drain);
    if (this.player.vitalsTrail > this.player.vitals) {
      this.player.vitalsTrail = Math.max(
        this.player.vitals,
        this.player.vitalsTrail - Math.max(8, (this.player.vitalsTrail - this.player.vitals) * 2.2) * dt
      );
    } else {
      this.player.vitalsTrail = this.player.vitals;
    }

    // ECG heartbeat rhythm
    const bpm = computeBpmFromVitals(this.player.vitals);
    if (bpm > 0) {
      this.ecgTimer += dt;
      if (this.ecgTimer >= 60 / bpm) {
        this.ecgTimer -= 60 / bpm;
        const critical = this.player.vitals < 30;
        this.onBeat?.(bpm, critical);
        if (critical) this.audio.playEcgBeep(true);
        else if (this.player.vitals < 55) this.audio.playEcgBeep(false);
      }
    }

    // Spawn traffic & hazards until near hospital exit (and pause while jammed by rally)
    const distanceMeters = this.distancePx / PIXELS_PER_METER;
    const remainingMeters = this.level.distanceMeters - distanceMeters;
    if (!this.politicalActive && remainingMeters > 165) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        this.trySpawnTraffic();
        this.spawnTimer = Math.max(0.24, (1 / this.level.trafficDensity) * (0.72 + Math.random() * 0.56));
      }

      if (this.level.hazardRate > 0) {
        this.hazardTimer -= dt;
        if (this.hazardTimer <= 0) {
          this.trySpawnHazard(distanceMeters);
          this.hazardTimer = Math.max(1.0, (2.4 / Math.max(0.3, this.level.hazardRate)) * (0.7 + Math.random() * 0.5));
        }
      }
    }

    if (this.politicalClearedExitTimer > 0) {
      this.politicalBarricadeY += worldStep;
    }

    if (this.player.chassisDamage >= 25 && !aerial && Math.random() < (this.player.chassisDamage > 60 ? 0.55 : 0.26)) {
      const px = this.getRoadCenter() + this.player.x;
      this.spawnParticle(
        px + (Math.random() - 0.5) * 14,
        this.player.y - PLAYER_HEIGHT / 2 + 12,
        (Math.random() - 0.5) * 28,
        -25 - Math.random() * 25,
        4 + Math.random() * 4,
        this.player.chassisDamage > 60 ? 'rgba(55, 65, 81, 0.72)' : 'rgba(203, 213, 225, 0.58)',
        0.55
      );
    }

    this.updateTraffic(dt, stats, aerial);
    this.updateHazards(worldStep, aerial);
    this.updateParticles(dt, worldStep * 0.45);
    this.updatePopups(dt);
    this.updateSkids(worldStep);
    this.updateRain(dt);

    this.audio.updateLoops(
      dt,
      true,
      this.player.speed / stats.topSpeed,
      this.player.sirenOn,
      this.player.nitroActive,
      this.upgrades.siren,
      this.vehicleMode
    );

    if (this.player.vitals <= 0) {
      this.triggerGameOver();
      return;
    }

    if (distanceMeters >= this.level.distanceMeters) {
      this.triggerLevelComplete();
    }
  }

  private updateTitleCruise(dt: number): void {
    const cruiseSpeed = 240;
    this.scrollY += cruiseSpeed * dt;
    this.player.speed = cruiseSpeed;
    this.player.sirenOn = true;
    this.player.x = this.getRoadHalfWidth() * 0.34 + Math.sin(this.animTime * 0.65) * 18;
    this.player.angle = Math.cos(this.animTime * 0.65) * 0.04;

    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0 && this.vehicles.length < 7) {
      const lanes = this.city.lanes;
      const lane = Math.floor(Math.random() * lanes);
      if (lane !== Math.min(lanes - 1, 2)) {
        this.spawnSpecificVehicle(this.pickVehicleKind(), lane, -145);
      }
      this.spawnTimer = 1.05;
    }

    for (let i = this.vehicles.length - 1; i >= 0; i--) {
      const v = this.vehicles[i];
      v.y += (cruiseSpeed - v.speed * 0.65) * dt;
      if (v.kind === 'motorcycle') {
        v.weavePhase += dt * 2.0;
        v.x = this.laneCenterX(v.lane) + Math.sin(v.weavePhase) * 14;
      }
      if (v.y > this.height + 160 || v.y < -220) {
        this.vehicles.splice(i, 1);
      }
    }
    this.updateRain(dt);
  }

  private updateTraffic(
    dt: number,
    stats: ReturnType<typeof getDerivedStats>,
    aerial: boolean
  ): void {
    const roadHalf = this.getRoadHalfWidth();
    const roadCenter = this.getRoadCenter();

    for (let i = this.vehicles.length - 1; i >= 0; i--) {
      const v = this.vehicles[i];
      const spec = VEHICLE_SPECS[v.kind];

      v.collidedCooldown = Math.max(0, v.collidedCooldown - dt);
      v.hitFlash = Math.max(0, v.hitFlash - dt * 8);

      if (this.politicalActive) {
        // Freeze traffic bumper-to-bumper with red brake lights during rally blockade
        v.braking = true;
        v.speed = Math.max(0, v.speed - 450 * dt);
        v.y += (this.player.speed - v.speed) * dt;
        continue;
      }

      v.y += (this.player.speed - v.speed) * dt;

      if (!aerial && this.player.sirenOn) {
        v.inSirenCone = isInsideSirenCone(
          this.player.x, this.player.y, v.x, v.y, stats.sirenRange, stats.sirenHalfAngleRad
        );
      } else {
        v.inSirenCone = false;
      }

      if (v.inSirenCone) {
        v.sirenExposure += dt;
        const effectiveDelay = v.reactionDelay * stats.sirenReactionFactor;
        if (v.sirenExposure >= effectiveDelay) {
          if (!v.yielding) {
            v.yielding = true;
            v.yieldDir = chooseYieldDirection(v.x, roadHalf);
          }
          v.braking = true;
          v.speed = Math.max(spec.minSpeed * 0.65, v.speed - 95 * dt);
        }
      } else if (v.yielding) {
        v.braking = false;
        v.sirenExposure = Math.max(0, v.sirenExposure - dt * 0.5);
        if (v.y > this.player.y + 80) v.yielding = false;
      } else {
        v.braking = false;
        v.sirenExposure = Math.max(0, v.sirenExposure - dt * 0.35);
      }

      const isRickshaw = v.kind === 'rickshaw' || v.kind === 'qingqi';
      const rickMult = isRickshaw ? getRickshawBehaviorMultiplier(this.city.id) : null;

      if (v.yielding && v.yieldDir !== 0) {
        const edgeX = v.yieldDir * (roadHalf - v.width / 2 - 14);
        const dx = edgeX - v.x;
        if (Math.abs(dx) > 4) {
          const pull =
            spec.pullSpeed * (1 + this.upgrades.siren * 0.14) * (rickMult?.pullSpeedMult ?? 1);
          v.vx = clamp(dx * 3.5, -pull, pull);
        } else {
          v.vx *= 0.85;
        }
      } else if (v.kind === 'motorcycle') {
        v.weavePhase += dt * spec.weaveFreq;
        const laneTarget = this.laneCenterX(v.lane) + Math.sin(v.weavePhase) * spec.weaveAmp;
        v.vx = (laneTarget - v.x) * 4.5;
      } else if (isRickshaw && !v.yielding) {
        v.cutTimer -= dt;
        const cutMult = rickMult?.cutIntervalMult ?? 1;
        const weaveMult = rickMult?.weaveAmpMult ?? 1;
        if (v.cutTimer <= 0 && v.y > 40 && v.y < this.player.y - 110) {
          v.lane = clamp(v.lane + (Math.random() < 0.5 ? -1 : 1), 0, this.city.lanes - 1);
          v.cutTimer = (2.8 + Math.random() * 2.5) * cutMult;
        }
        v.weavePhase += dt * spec.weaveFreq;
        const weaveOffset = Math.sin(v.weavePhase) * spec.weaveAmp * weaveMult;
        const maxLat = 110 * (this.city.id === 'lahore' ? 0.8 : 1);
        v.vx = clamp((this.laneCenterX(v.lane) + weaveOffset - v.x) * 2.8, -maxLat, maxLat);
      } else {
        v.vx *= 0.9;
      }

      // AI traffic brakes and swerves around active traffic_wreck accidents ahead
      if (!aerial && !v.yielding) {
        for (const hz of this.hazards) {
          if (hz.kind !== 'traffic_wreck') continue;
          const dy = hz.y - v.y;
          if (dy > -160 && dy < -20 && Math.abs(v.x - hz.x) < hz.width * 0.72) {
            v.braking = true;
            v.speed = Math.max(40, v.speed - 190 * dt);
            const steerAway = hz.x <= 0 ? 1 : -1;
            const nextLane = clamp(v.lane + steerAway, 0, this.city.lanes - 1);
            v.vx = clamp((this.laneCenterX(nextLane) - v.x) * 3.2, -130, 130);
          }
        }
      }

      v.x = clamp(v.x + v.vx * dt, -roadHalf + v.width / 2 + 8, roadHalf - v.width / 2 - 8);

      for (let j = i - 1; j >= 0; j--) {
        const o = this.vehicles[j];
        if (Math.abs(v.x - o.x) < (v.width + o.width) * 0.52) {
          const distY = Math.abs(v.y - o.y);
          const minY = (v.height + o.height) * 0.55 + 14;
          if (distY < minY) {
            // Live traffic-vs-traffic collision accident in later stages (Lv 4+)!
            const activeWrecks = this.hazards.filter((h) => h.kind === 'traffic_wreck').length;
            const inFrontZone = v.y > 40 && v.y < this.player.y - 165 && o.y > 40;
            const speedGap = Math.abs(v.speed - o.speed);
            if (
              !aerial &&
              shouldAllowTrafficAccidents(this.level.number) &&
              this.accidentCooldown <= 0 &&
              activeWrecks < 2 &&
              inFrontZone &&
              speedGap > 38 &&
              Math.random() < getTrafficAccidentRate(this.level.number) * 0.65
            ) {
              const wreckX = (v.x + o.x) * 0.5;
              const wreckY = (v.y + o.y) * 0.5;
              this.hazards.push({
                id: this.nextEntityId++,
                kind: 'traffic_wreck',
                x: clamp(wreckX, -roadHalf + 48, roadHalf - 48),
                y: wreckY,
                width: Math.min(this.getLaneWidth() * 1.18, 92),
                height: 92,
                triggered: false,
                label: 'ACCIDENT',
              });
              this.spawnBurst(roadCenter + wreckX, wreckY, 16, '#fbbf24', 190);
              this.spawnPopup(roadCenter + wreckX, wreckY - 46, 'Traffic Accident Ahead!', '#fbbf24');
              this.accidentCooldown = Math.max(8, 14 - this.level.number * 0.5);
              if (this.hornCooldown <= 0) {
                this.audio.playCrash(0.55);
                this.hornCooldown = 1.0;
              }
              this.vehicles.splice(i, 1);
              this.vehicles.splice(j, 1);
              i--;
              break;
            }
            if (v.y < o.y) {
              o.speed = Math.min(o.speed, v.speed * 0.96);
              o.y += (minY - distY) * 0.25;
            } else {
              v.speed = Math.min(v.speed, o.speed * 0.96);
              v.y += (minY - distY) * 0.25;
            }
          }
        }
      }

      // Ground collisions only when NOT flying in Helicopter / Drone
      if (!aerial) {
        if (
          v.collidedCooldown <= 0 &&
          aabbOverlap(
            this.player.x, this.player.y, PLAYER_WIDTH - 4, PLAYER_HEIGHT - 8,
            v.x, v.y, v.width - 4, v.height - 6
          )
        ) {
          v.collidedCooldown = 0.65;
          v.hitFlash = 1;
          this.applyDamage(spec.damage, false, v.kind === 'bus' ? 'Bus Crash!' : 'Collision!');
          const pushDir = this.player.x < v.x ? -1 : 1;
          this.player.vx = pushDir * 240;
          v.x = clamp(v.x - pushDir * 20, -roadHalf + v.width / 2 + 6, roadHalf - v.width / 2 - 6);
          this.player.speed = Math.max(175, this.player.speed * 0.72);
          this.hitstopTimer = 0.045;
          this.spawnBurst(roadCenter + (this.player.x + v.x) * 0.5, (this.player.y + v.y) * 0.5, 16, '#fbbf24', 220);
        } else if (
          !v.nearMissed &&
          this.player.speed > 260 &&
          isNearMiss(
            this.player.x, this.player.y, PLAYER_WIDTH, PLAYER_HEIGHT,
            v.x, v.y, v.width, v.height, 44
          )
        ) {
          v.nearMissed = true;
          this.nearMisses++;
          this.streak++;
          if (this.streak > this.maxStreak) this.maxStreak = this.streak;
          const reward = computeNearMissReward(spec.nearMissBonus, this.streak);
          this.cash += reward.cash;
          this.score += reward.score;
          this.player.nitro = Math.min(MAX_NITRO, this.player.nitro + 10);
          this.audio.playNearMiss(reward.multiplier);
          this.spawnPopup(
            roadCenter + this.player.x,
            this.player.y - 46,
            reward.multiplier > 1 ? `+$${reward.cash} Near Miss x${reward.multiplier}` : `+$${reward.cash} Near Miss`,
            '#34d399'
          );
          if (Math.random() < 0.4 && this.hornCooldown <= 0) {
            this.audio.playHorn();
            this.hornCooldown = 0.9;
          }
        }
      }

      if (v.y > this.height + 220 || v.y < -360) {
        this.vehicles.splice(i, 1);
      }
    }
  }

  private updateHazards(worldStep: number, aerial: boolean): void {
    const roadCenter = this.getRoadCenter();
    for (let i = this.hazards.length - 1; i >= 0; i--) {
      const h = this.hazards[i];
      h.y += worldStep;

      const hit = aabbOverlap(
        this.player.x, this.player.y, PLAYER_WIDTH - 6, PLAYER_HEIGHT - 10,
        h.x, h.y, h.width, h.height
      );

      if (hit) {
        if (aerial) {
          if (h.kind === 'aerial_crane' && !h.triggered) {
            h.triggered = true;
            this.applyDamage(16, false, h.label || 'Air Hazard!');
            this.hitstopTimer = 0.045;
            this.spawnBurst(roadCenter + h.x, h.y, 16, '#fbbf24', 200);
          }
        } else if (h.kind === 'puddle' && !h.triggered) {
          h.triggered = true;
          this.player.puddleTimer = 0.95;
          this.audio.playSplash();
          this.spawnBurst(roadCenter + this.player.x, this.player.y + 18, 12, '#7dd3fc', 160);
          this.spawnPopup(roadCenter + this.player.x, this.player.y - 36, 'Hydroplane!', '#7dd3fc');
        } else if (h.kind === 'kmc_dirt') {
          this.player.dirtTimer = 0.35;
        } else if (h.kind === 'kmc_dig' && !h.triggered) {
          h.triggered = true;
          this.applyDamage(17, true, 'KMC Dig Trench!');
          this.audio.playPothole();
          this.player.speed = Math.max(160, this.player.speed * 0.68);
          this.spawnBurst(roadCenter + h.x, h.y, 16, '#d97706', 180);
        } else if (h.kind === 'pothole' && !h.triggered) {
          h.triggered = true;
          this.applyDamage(11, true, 'Pothole!');
          this.audio.playPothole();
          this.player.speed = Math.max(200, this.player.speed * 0.86);
          this.spawnBurst(roadCenter + this.player.x, this.player.y + 12, 10, '#94a3b8', 130);
        } else if (h.kind === 'traffic_wreck' && !h.triggered) {
          h.triggered = true;
          this.applyDamage(20, false, 'Accident Wreck!');
          this.hitstopTimer = 0.055;
          this.player.speed = Math.max(150, this.player.speed * 0.58);
          this.spawnBurst(roadCenter + h.x, h.y, 20, '#f97316', 220);
        } else if (h.kind === 'roadblock' && !h.triggered) {
          h.triggered = true;
          this.applyDamage(19, false, 'VIP Barrier!');
          this.hitstopTimer = 0.05;
          this.player.speed = Math.max(165, this.player.speed * 0.65);
          this.spawnBurst(roadCenter + h.x, h.y, 18, '#fb923c', 210);
        }
      }

      if (h.y > this.height + 200) {
        this.hazards.splice(i, 1);
      }
    }
  }

  private applyDamage(rawDamage: number, isHazardBump: boolean, reason: string): void {
    if (this.player.invulnTimer > 0 && !isHazardBump) return;
    const dmg = computeImpactDamage(rawDamage, this.upgrades, isHazardBump);
    const penalty = computeCollisionPenalty(rawDamage, this.cash, isHazardBump);
    this.cash = penalty.nextCash;
    this.player.vitals = Math.max(0, this.player.vitals - dmg);
    this.player.chassisDamage = clamp(
      this.player.chassisDamage + (isHazardBump ? 10 : rawDamage >= 20 ? 24 : 16),
      0,
      100
    );
    this.player.hitFlash = 1;
    if (!isHazardBump) {
      this.player.invulnTimer = 0.5;
      this.collisions++;
      this.streak = 0;
      this.audio.playCrash(Math.min(1.2, dmg / 14));
      this.trauma = Math.min(1, this.trauma + 0.68);
    } else {
      this.trauma = Math.min(1, this.trauma + 0.36);
    }
    this.spawnPopup(
      this.getRoadCenter() + this.player.x,
      this.player.y - 54,
      `-$${penalty.cashPenalty} · -${dmg}% ${reason}`,
      '#f87171'
    );
    this.pushHudSnapshot();
  }

  private updateParticles(dt: number, scrollStep: number): void {
    for (const p of this.particles) {
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt + scrollStep * dt;
      p.vy += p.gravity * dt;
      p.alpha = 1 - p.life / p.maxLife;
    }
  }

  private updatePopups(dt: number): void {
    for (const f of this.popups) {
      if (!f.active) continue;
      f.life += dt;
      if (f.life >= f.maxLife) {
        f.active = false;
        continue;
      }
      f.y += f.vy * dt;
    }
  }

  private updateSkids(worldStep: number): void {
    for (const s of this.skids) {
      if (!s.active) continue;
      s.y += worldStep;
      s.alpha -= 0.0025;
      if (s.y > this.height + 60 || s.alpha <= 0.02) s.active = false;
    }
  }

  private updateRain(dt: number): void {
    if (!this.city.hasRain) return;
    for (const r of this.rain) {
      r.x -= r.speed * 0.16 * dt;
      r.y += r.speed * dt;
      if (r.y > this.height + 30 || r.x < -30) {
        r.x = Math.random() * (this.width + 180);
        r.y = -30;
      }
    }
  }

  private triggerLevelComplete(): void {
    const rewards = computeLevelReward({
      levelNumber: this.level.number,
      vitals: this.player.vitals,
      elapsedSec: this.elapsedSec,
      parTimeSec: this.level.parTimeSec,
      nearMisses: this.nearMisses,
      collisions: this.collisions,
    });
    this.cash += rewards.totalEarned;
    this.score += rewards.totalEarned + Math.round(this.player.vitals * 10);
    if (this.score > this.bestScore) this.bestScore = this.score;
    if (this.level.number + 1 > this.highestLevel) this.highestLevel = this.level.number + 1;
    this.saveProgress();

    this.summary = {
      levelNumber: this.level.number,
      cityName: this.city.name,
      vehicleMode: this.vehicleMode,
      hospital: this.hospital,
      vitals: Math.round(this.player.vitals),
      elapsedSec: this.elapsedSec,
      distanceMeters: this.level.distanceMeters,
      targetDistanceMeters: this.level.distanceMeters,
      score: this.score,
      bestScore: this.bestScore,
      nearMisses: this.nearMisses,
      collisions: this.collisions,
      maxStreak: this.maxStreak,
      rewards,
    };

    this.audio.playVictory();
    this.audio.updateLoops(0.016, false, 0, false, false, 0, this.vehicleMode);
    this.phase = this.level.number === MAX_LEVEL_CAMPAIGN ? 'victory' : 'garage';
    this.mirrorBodyState();
    this.pushHudSnapshot();
  }

  private triggerGameOver(): void {
    if (this.score > this.bestScore) this.bestScore = this.score;
    this.saveProgress();

    this.summary = {
      levelNumber: this.level.number,
      cityName: this.city.name,
      vehicleMode: this.vehicleMode,
      hospital: this.hospital,
      vitals: 0,
      elapsedSec: this.elapsedSec,
      distanceMeters: Math.min(this.level.distanceMeters, Math.round(this.distancePx / PIXELS_PER_METER)),
      targetDistanceMeters: this.level.distanceMeters,
      score: this.score,
      bestScore: this.bestScore,
      nearMisses: this.nearMisses,
      collisions: this.collisions,
      maxStreak: this.maxStreak,
      rewards: null,
    };

    this.audio.playDefeat();
    this.audio.updateLoops(0.016, false, 0, false, false, 0, this.vehicleMode);
    this.phase = 'gameover';
    this.mirrorBodyState();
    this.pushHudSnapshot();
  }

  private pushHudSnapshot(): void {
    const distanceMeters = Math.min(this.level.distanceMeters, Math.round(this.distancePx / PIXELS_PER_METER));
    const inKmcZone =
      this.phase === 'playing' &&
      !isAerialMode(this.vehicleMode) &&
      isKmcConstructionZone(distanceMeters, this.city.kmcCoverage);

    this.onHudUpdate({
      phase: this.phase,
      levelIndex: this.levelIndex,
      levelNumber: this.level.number,
      cityId: this.city.id,
      cityName: this.city.name,
      roadName: this.city.roadName,
      vehicleMode: this.vehicleMode,
      vehicleLabel: VEHICLE_MODE_LABELS[this.vehicleMode],
      hospital: this.hospital,
      speedKmh: computeSpeedKmh(this.player.speed),
      distanceMeters,
      targetDistanceMeters: this.level.distanceMeters,
      vitals: Math.round(this.player.vitals),
      vitalsTrail: Math.round(this.player.vitalsTrail),
      bpm: computeBpmFromVitals(this.player.vitals),
      sirenOn: this.player.sirenOn,
      nitro: Math.round(this.player.nitro),
      nitroActive: this.player.nitroActive,
      driftActive: this.player.driftActive,
      inKmcZone,
      cash: Math.round(this.cash),
      score: Math.round(this.score),
      bestScore: Math.round(this.bestScore),
      streak: this.streak,
      multiplier: computeStreakMultiplier(this.streak),
      nearMisses: this.nearMisses,
      collisions: this.collisions,
      elapsedSec: this.elapsedSec,
      puddleSlip: this.player.puddleTimer > 0,
      dirtBump: this.player.dirtTimer > 0,
      criticalAlert: this.player.vitals < 30 && this.phase === 'playing',
      politicalBlockadeActive: this.politicalActive,
      politicalClearProgress: Math.round(this.politicalClearProgress),
      quaidParkVisible: shouldShowQuaidPark(this.city.id, this.vehicleMode),
      cameraView: this.cameraView,
      muted: this.audio.isMuted(),
      upgrades: { ...this.upgrades },
      highestLevel: this.highestLevel,
      summary: this.summary,
    });
  }

  // --- Rendering ---

  private render(): void {
    if (this.cameraView === 'gta6') {
      this.renderGta6View();
      return;
    }

    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    const roadW = this.getRoadWidth();
    const roadCenter = this.getRoadCenter();
    const roadLeft = roadCenter - roadW / 2;
    const roadRight = roadLeft + roadW;
    const aerial = isAerialMode(this.vehicleMode);

    ctx.save();

    if (this.trauma > 0.01) {
      const shake = this.trauma * this.trauma * 18;
      ctx.translate((Math.random() - 0.5) * shake * 2, (Math.random() - 0.5) * shake * 2);
    }

    // 1. Realistic generated aerial roadside strips belonging to each city
    this.drawEnvironment(ctx, w, h, roadLeft, roadRight);

    // 1b. Karachi Drone-Only Landmark: Mazar-e-Quaid / Quaid Park beside motorway
    if (shouldShowQuaidPark(this.city.id, this.vehicleMode)) {
      this.drawQuaidParkLandmark(ctx, w, h, roadRight);
    }

    // 1c. Lahore-Only Elevated Orange Line Metro Train passing beside motorway
    if (shouldShowOrangeTrain(this.city.id)) {
      this.drawLahoreOrangeTrain(ctx, w, h, roadRight);
    }

    // 2. Road surface, shoulders, curbs & lane lines
    this.drawRoad(ctx, h, roadLeft, roadW);

    // 3. Highway exit direction sign + off-highway Hospital / Police / Fire Complex
    const remainingPx = this.level.distanceMeters * PIXELS_PER_METER - this.distancePx;
    const remainingMeters = remainingPx / PIXELS_PER_METER;
    if (this.phase !== 'title' && remainingPx < h + 460) {
      this.drawHospitalCourtyard(ctx, roadLeft, roadW, this.player.y - remainingPx, remainingMeters);
    }
    // Exit sign 140m–260m before hospital so driver knows to pull off left
    const exitSignPx = remainingPx - 140 * PIXELS_PER_METER;
    if (this.phase !== 'title' && exitSignPx > -h && exitSignPx < h + 160) {
      this.drawExitDirectionSign(ctx, roadLeft, this.player.y - exitSignPx);
    }

    // 3b. Hard-level Political Convoy / Rally Road Closure across ALL lanes
    if (this.politicalActive || this.politicalClearedExitTimer > 0) {
      this.drawPoliticalBlockade(ctx, roadLeft, roadW, this.politicalBarricadeY);
    }

    // 4. Tire skid marks
    for (const s of this.skids) {
      if (!s.active) continue;
      ctx.fillStyle = `rgba(12, 14, 18, ${s.alpha.toFixed(3)})`;
      ctx.fillRect(s.x - s.width / 2, s.y, s.width, s.length);
    }

    // 5. Ground hazards (drawn beneath aerial player & ground vehicles)
    for (const hz of this.hazards) {
      if (hz.kind !== 'aerial_crane') {
        this.drawHazard(ctx, roadCenter + hz.x, hz.y, hz);
      }
    }

    // 6. Active Siren Soundwave Cone (ground units)
    if (!aerial && this.player.sirenOn) {
      this.drawSirenCone(ctx, roadCenter + this.player.x, this.player.y);
    }

    // 7. Traffic vehicles (dimmed slightly when flying overhead in Chopper/Drone!)
    ctx.save();
    if (aerial) ctx.globalAlpha = 0.78;
    for (const v of this.vehicles) {
      this.drawVehicle(ctx, roadCenter + v.x, v.y, v);
    }
    ctx.restore();

    // 8. High-altitude aerial hazards (crane booms / no-fly beacons)
    for (const hz of this.hazards) {
      if (hz.kind === 'aerial_crane') {
        this.drawHazard(ctx, roadCenter + hz.x, hz.y, hz);
      }
    }

    // 9. Fast & Furious Speed Lines when Edhi Turbo boosts or drives > 130 km/h
    if (
      this.phase === 'playing' &&
      (this.player.nitroActive || (this.vehicleMode === 'edhi_turbo' && this.player.speed > 560))
    ) {
      ctx.strokeStyle = this.vehicleMode === 'edhi_turbo' ? 'rgba(56, 189, 248, 0.28)' : 'rgba(248, 250, 252, 0.16)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const sx = roadLeft + ((i * 89 + Math.floor(this.animTime * 40)) % Math.max(40, roadW));
        const sy = ((i * 193 + this.scrollY * 1.4) % (h + 120)) - 60;
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx, sy + 52);
      }
      ctx.stroke();
    }

    // 10. Player Vehicle (Rescue 1122 Van / Edhi 115 Turbo / Helicopter / Drone)
    this.drawPlayerVehicle(ctx, roadCenter + this.player.x, this.player.y);

    // 11. Pooled Particles
    for (const p of this.particles) {
      if (!p.active) continue;
      ctx.globalAlpha = Math.max(0, p.alpha);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 12. Atmosphere (Lahore smog, Karachi monsoon rain, dusk darkness)
    this.drawAtmosphere(ctx, w, h);

    // 13. Floating score / near-miss popups
    ctx.font = '800 18px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    for (const f of this.popups) {
      if (!f.active) continue;
      ctx.globalAlpha = Math.max(0, 1 - f.life / f.maxLife);
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.strokeText(f.text, f.x, f.y);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
    }
    ctx.globalAlpha = 1;

    // 14. Critical vitals red vignette
    if (this.phase === 'playing' && this.player.vitals < 30) {
      const pulse = 0.14 + Math.abs(Math.sin(this.animTime * 6)) * 0.22;
      const vg = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.25, w / 2, h / 2, Math.max(w, h) * 0.72);
      vg.addColorStop(0, 'rgba(220, 38, 38, 0)');
      vg.addColorStop(1, `rgba(220, 38, 38, ${pulse.toFixed(3)})`);
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, w, h);
    }

    ctx.restore();
  }

  private getGta6RoadBottomHalfW(): number {
    return getGta6RoadBottomHalfW(this.width, this.getRoadWidth());
  }

  private renderGta6View(): void {
    const distanceMeters = Math.min(this.level.distanceMeters, Math.round(this.distancePx / PIXELS_PER_METER));
    const inKmcZone =
      this.phase === 'playing' &&
      !isAerialMode(this.vehicleMode) &&
      isKmcConstructionZone(distanceMeters, this.city.kmcCoverage);

    renderGta6Scene({
      ctx: this.ctx,
      width: this.width,
      height: this.height,
      phase: this.phase,
      city: this.city,
      vehicleMode: this.vehicleMode,
      hospital: this.hospital,
      player: this.player,
      vehicles: this.vehicles,
      hazards: this.hazards,
      scrollY: this.scrollY,
      animTime: this.animTime,
      trauma: this.trauma,
      distancePx: this.distancePx,
      targetDistanceMeters: this.level.distanceMeters,
      worldRoadHalfW: this.getRoadHalfWidth(),
      worldRoadW: this.getRoadWidth(),
      lanes: this.city.lanes,
      inKmcZone,
      politicalActive: this.politicalActive,
      politicalClearedExitTimer: this.politicalClearedExitTimer,
      politicalClearProgress: this.politicalClearProgress,
      politicalBarricadeY: this.politicalBarricadeY,
      rain: this.rain,
      popups: this.popups,
    });
  }

  private drawEnvironment(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    roadLeft: number,
    roadRight: number
  ): void {
    const pal = this.city.palette;
    ctx.fillStyle = pal.grass;
    ctx.fillRect(0, 0, w, h);

    const imgs = this.roadsideCache[this.city.id];
    const scrollScale = isAerialMode(this.vehicleMode) ? 0.85 : 1.0;

    // Left realistic seamless aerial city strip
    if (imgs.leftLoaded && imgs.left && roadLeft > 8) {
      const tileW = Math.max(roadLeft, 180);
      const scale = tileW / imgs.left.width;
      const tileH = Math.max(400, Math.round(imgs.left.height * scale));
      const yOff = ((this.scrollY * scrollScale) % tileH + tileH) % tileH;
      for (let y = yOff - tileH; y < h + tileH; y += tileH) {
        ctx.drawImage(imgs.left, roadLeft - tileW, y, tileW, tileH);
      }
      // Subtle edge vignette toward road curb for clean figure-ground pop
      const lv = ctx.createLinearGradient(roadLeft - 38, 0, roadLeft, 0);
      lv.addColorStop(0, 'rgba(0,0,0,0)');
      lv.addColorStop(1, 'rgba(0,0,0,0.45)');
      ctx.fillStyle = lv;
      ctx.fillRect(roadLeft - 38, 0, 38, h);
    }

    // Right realistic seamless aerial city strip
    const rightSpace = w - roadRight;
    if (imgs.rightLoaded && imgs.right && rightSpace > 8) {
      const tileW = Math.max(rightSpace, 180);
      const scale = tileW / imgs.right.width;
      const tileH = Math.max(400, Math.round(imgs.right.height * scale));
      const yOff = ((this.scrollY * scrollScale) % tileH + tileH) % tileH;
      for (let y = yOff - tileH; y < h + tileH; y += tileH) {
        ctx.drawImage(imgs.right, roadRight, y, tileW, tileH);
      }
      const rv = ctx.createLinearGradient(roadRight, 0, roadRight + 38, 0);
      rv.addColorStop(0, 'rgba(0,0,0,0.45)');
      rv.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = rv;
      ctx.fillRect(roadRight, 0, 38, h);
    }

    // Strong visual contrast: clean bright futuristic ISB/LHR vs weathered dusty KHI
    if (this.city.id === 'karachi') {
      ctx.fillStyle = 'rgba(28, 22, 16, 0.34)';
      if (roadLeft > 0) ctx.fillRect(0, 0, roadLeft, h);
      if (rightSpace > 0) ctx.fillRect(roadRight, 0, rightSpace, h);
    } else {
      ctx.fillStyle = 'rgba(248, 250, 252, 0.05)';
      if (roadLeft > 0) ctx.fillRect(0, 0, roadLeft, h);
      if (rightSpace > 0) ctx.fillRect(roadRight, 0, rightSpace, h);
    }
  }

  private drawQuaidParkLandmark(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    roadRight: number
  ): void {
    if (!this.quaidParkLoaded || !this.quaidParkImg) return;
    const rightSpace = w - roadRight;
    if (rightSpace < 90) return;

    const size = Math.min(340, Math.max(180, rightSpace - 24));
    const lx = roadRight + Math.max(12, (rightSpace - size) / 2);
    const cycle = h + size + 520;
    const rawY = ((this.scrollY * 0.58) % cycle + cycle) % cycle - size - 160;

    ctx.save();
    // Soft elevated drop shadow for drone aerial perspective
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    this.roundRect(ctx, lx + 8, rawY + 10, size, size, 12);
    ctx.fill();

    // Framed landscaped park tile
    ctx.beginPath();
    this.roundRect(ctx, lx, rawY, size, size, 10);
    ctx.clip();
    ctx.drawImage(this.quaidParkImg, lx, rawY, size, size);
    ctx.restore();

    // Crisp plaque border + Drone-only landmark label
    ctx.save();
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.72)';
    ctx.lineWidth = 2.5;
    this.roundRect(ctx, lx, rawY, size, size, 10);
    ctx.stroke();

    const plaqueW = Math.min(size - 16, 212);
    const plaqueX = lx + (size - plaqueW) / 2;
    const plaqueY = rawY + size - 32;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    this.roundRect(ctx, plaqueX, plaqueY, plaqueW, 24, 5);
    ctx.fill();
    ctx.fillStyle = '#34d399';
    ctx.font = '800 13px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('MAZAR-E-QUAID · QUAID PARK', lx + size / 2, plaqueY + 17);
    ctx.restore();
  }

  private drawExitDirectionSign(ctx: CanvasRenderingContext2D, roadLeft: number, signY: number): void {
    // Painted left-shoulder exit direction sign pointing off the highway
    const sw = Math.min(186, Math.max(122, roadLeft - 10));
    const sx = Math.max(6, roadLeft - sw - 8);

    ctx.save();
    ctx.fillStyle = '#047857';
    this.roundRect(ctx, sx, signY - 30, sw, 52, 6);
    ctx.fill();
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 14px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('← EXIT · HOSPITAL [H]', sx + sw / 2, signY - 9);
    ctx.fillStyle = '#fde047';
    ctx.font = '700 11px "JetBrains Mono", monospace';
    ctx.fillText(`${this.hospital.shortName.toUpperCase()} · 140m`, sx + sw / 2, signY + 12);

    // Painted tapered slip-lane arrow along left highway edge
    ctx.fillStyle = 'rgba(248, 250, 252, 0.72)';
    ctx.beginPath();
    ctx.moveTo(roadLeft + 10, signY + 4);
    ctx.lineTo(roadLeft + 26, signY + 4);
    ctx.lineTo(roadLeft + 26, signY - 22);
    ctx.lineTo(roadLeft + 34, signY - 22);
    ctx.lineTo(roadLeft + 18, signY - 40);
    ctx.lineTo(roadLeft + 2, signY - 22);
    ctx.lineTo(roadLeft + 10, signY - 22);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  private drawPoliticalBlockade(
    ctx: CanvasRenderingContext2D,
    roadLeft: number,
    roadW: number,
    y: number
  ): void {
    const partRatio = clamp(this.politicalClearProgress / 100, 0, 1);
    const gapHalf = this.politicalActive ? partRatio * 34 : 52;
    const midX = roadLeft + roadW / 2;

    ctx.save();
    // Asphalt shadow under barricade
    ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
    ctx.fillRect(roadLeft - 14, y - 34, roadW + 28, 72);

    // Left & right parked dark convoy SUVs with flashing strobes
    const suvOffset = gapHalf + 26;
    [
      midX - suvOffset - 22,
      midX + suvOffset + 22,
      roadLeft + 26,
      roadLeft + roadW - 26,
    ].forEach((sx, idx) => {
      if (sx < roadLeft + 12 || sx > roadLeft + roadW - 12) return;
      ctx.fillStyle = '#0f172a';
      this.roundRect(ctx, sx - 20, y - 16, 40, 24, 5);
      ctx.fill();
      const strobe = Math.sin(this.animTime * 16 + idx) > 0;
      ctx.fillStyle = strobe ? '#ef4444' : '#fbbf24';
      ctx.fillRect(sx - 10, y - 7, 20, 5);
    });

    // Colorful political rally cloth banners stretching across road (parting as siren clears!)
    const bannerColors = ['#16a34a', '#dc2626', '#f59e0b', '#1d4ed8'];
    const leftSpan = Math.max(0, midX - gapHalf - (roadLeft - 10));
    const rightSpan = Math.max(0, roadLeft + roadW + 10 - (midX + gapHalf));

    if (leftSpan > 8) {
      ctx.fillStyle = '#b91c1c';
      ctx.fillRect(roadLeft - 10, y - 36, leftSpan, 24);
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 2;
      ctx.strokeRect(roadLeft - 10, y - 36, leftSpan, 24);
    }
    if (rightSpan > 8) {
      ctx.fillStyle = '#15803d';
      ctx.fillRect(midX + gapHalf, y - 36, rightSpan, 24);
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 2;
      ctx.strokeRect(midX + gapHalf, y - 36, rightSpan, 24);
    }

    // Center banner text while blocked
    if (this.politicalActive && partRatio < 0.88) {
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 15px "Barlow Condensed", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('POLITICAL RALLY · ROAD CLOSED', midX, y - 19);
    }

    // Waving rally crowd figures & partisan flags
    const count = Math.max(6, Math.floor(roadW / 32));
    for (let i = 0; i < count; i++) {
      const fx = roadLeft + 16 + (i / Math.max(1, count - 1)) * (roadW - 32);
      if (Math.abs(fx - midX) < gapHalf + 6) continue;
      const bob = Math.sin(this.animTime * 9 + i * 1.4) * 3;
      const py = y + 20 + bob;
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.arc(fx, py, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = bannerColors[i % bannerColors.length];
      ctx.fillRect(fx - 5, py + 5, 10, 8);
      // Waving party flag pole
      ctx.fillStyle = bannerColors[(i + 1) % bannerColors.length];
      ctx.fillRect(fx + 5, py - 10 + bob * 0.5, 9, 6);
    }

    ctx.restore();
  }

  private drawRoad(ctx: CanvasRenderingContext2D, h: number, roadLeft: number, roadW: number): void {
    const pal = this.city.palette;

    ctx.fillStyle = pal.shoulder;
    ctx.fillRect(roadLeft - 18, 0, roadW + 36, h);

    // Painted curbstones
    const curbH = 38;
    const curbOff = this.scrollY % (curbH * 2);
    for (let y = curbOff - curbH * 2; y < h + curbH * 2; y += curbH) {
      const isA = Math.floor((y - curbOff) / curbH) % 2 === 0;
      ctx.fillStyle = isA ? pal.curbA : pal.curbB;
      ctx.fillRect(roadLeft - 9, y, 9, curbH);
      ctx.fillRect(roadLeft + roadW, y, 9, curbH);
    }

    ctx.fillStyle = pal.asphalt;
    ctx.fillRect(roadLeft, 0, roadW, h);

    // Karachi dusty construction strip tint when active inside KMC work zone
    const distanceMeters = this.distancePx / PIXELS_PER_METER;
    if (this.phase === 'playing' && isKmcConstructionZone(distanceMeters, this.city.kmcCoverage)) {
      ctx.fillStyle = 'rgba(180, 130, 72, 0.14)';
      ctx.fillRect(roadLeft, 0, roadW, h);
    }

    const lw = this.getLaneWidth();
    ctx.fillStyle = pal.asphaltAlt;
    for (let l = 0; l < this.city.lanes; l++) {
      const lx = roadLeft + l * lw;
      ctx.fillRect(lx + lw * 0.22, 0, lw * 0.14, h);
      ctx.fillRect(lx + lw * 0.64, 0, lw * 0.14, h);
    }

    ctx.strokeStyle = pal.laneMark;
    ctx.lineWidth = 3;
    const stride = 82;
    const dOff = this.scrollY % stride;
    ctx.setLineDash([36, 46]);
    ctx.lineDashOffset = -dOff;
    for (let l = 1; l < this.city.lanes; l++) {
      const lx = roadLeft + l * lw;
      ctx.beginPath();
      ctx.moveTo(lx, 0);
      ctx.lineTo(lx, h);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    ctx.fillStyle = 'rgba(255,255,255,0.58)';
    ctx.fillRect(roadLeft + 5, 0, 3, h);
    ctx.fillRect(roadLeft + roadW - 8, 0, 3, h);
  }

  private drawHospitalCourtyard(
    ctx: CanvasRenderingContext2D,
    roadLeft: number,
    roadW: number,
    gateY: number,
    remainingMeters: number
  ): void {
    // Keep MAIN HIGHWAY completely OPEN (never draw a centered overhead canopy blocking mobile view!)
    // Draw subtle left-side exit slip apron + full off-highway civic emergency block:
    // Police Station (top) + Hospital Building with bold [H] roof & Waving Medic (center) + Fire Station (bottom)
    const isNarrow = this.width < 600;
    const complexW = isNarrow ? 156 : Math.min(248, Math.max(176, roadLeft - 14));
    const complexX = isNarrow ? 6 : roadLeft - complexW - 6;

    // Painted off-highway slip apron linking left highway lane into Hospital bay
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(Math.max(0, roadLeft - 24), gateY - 68, 28, 136);
    ctx.strokeStyle = '#10b981';
    ctx.lineWidth = 3;
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.moveTo(roadLeft - 18, gateY - 62);
    ctx.lineTo(roadLeft + 10, gateY - 62);
    ctx.moveTo(roadLeft - 18, gateY + 62);
    ctx.lineTo(roadLeft + 10, gateY + 62);
    ctx.stroke();
    ctx.setLineDash([]);

    // Thin roadside arrival threshold line (non-blocking, crisp visual goal)
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(roadLeft, gateY - 5, roadW, 10);
    ctx.fillStyle = '#10b981';
    for (let x = roadLeft; x < roadLeft + roadW; x += 28) {
      ctx.fillRect(x, gateY - 5, 14, 10);
    }

    // 1. POLICE STATION (directly above/beside hospital)
    const policeY = gateY - 216;
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(complexX, policeY, complexW, 78);
    ctx.fillStyle = '#1e3a8a';
    this.roundRect(ctx, complexX + 6, policeY + 6, complexW - 44, 64, 6);
    ctx.fill();
    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 13px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('POLICE STATION', complexX + (complexW - 38) / 2, policeY + 34);
    // Flashing blue/red rooftop beacon
    ctx.fillStyle = Math.sin(this.animTime * 14) > 0 ? '#38bdf8' : '#ef4444';
    ctx.beginPath();
    ctx.arc(complexX + (complexW - 38) / 2, policeY + 52, 5, 0, Math.PI * 2);
    ctx.fill();
    // Parked Police cruiser beside curb
    ctx.fillStyle = '#f8fafc';
    this.roundRect(ctx, complexX + complexW - 32, policeY + 20, 24, 38, 4);
    ctx.fill();
    ctx.fillStyle = '#1d4ed8';
    ctx.fillRect(complexX + complexW - 32, policeY + 34, 24, 8);

    // 2. HOSPITAL BUILDING WITH BOLD [H] ON TOP (main center block)
    ctx.fillStyle = '#f1f5f9';
    ctx.fillRect(complexX, gateY - 126, complexW, 252);
    ctx.strokeStyle = 'rgba(100, 116, 139, 0.28)';
    ctx.lineWidth = 1;
    for (let ty = gateY - 126; ty <= gateY + 126; ty += 24) {
      ctx.beginPath();
      ctx.moveTo(complexX, ty);
      ctx.lineTo(complexX + complexW, ty);
      ctx.stroke();
    }

    // Hospital rooftop block with bold [H]
    const bldgW = Math.max(70, complexW * 0.56);
    ctx.fillStyle = '#ffffff';
    this.roundRect(ctx, complexX + 6, gateY - 104, bldgW, 208, 8);
    ctx.fill();
    ctx.strokeStyle = '#059669';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Big roof Helipad circle + Bold H emblem
    const hx = complexX + 6 + bldgW / 2;
    const hy = gateY - 18;
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(hx, hy, Math.min(34, bldgW * 0.36), 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 32px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('H', hx, hy + 11);

    // Hospital short name + Google Maps Rating badge on rooftop
    ctx.fillStyle = '#064e3b';
    ctx.font = '800 12px "Barlow Condensed", sans-serif';
    ctx.fillText(this.hospital.shortName.toUpperCase(), hx, gateY + 38);
    ctx.fillStyle = '#d97706';
    ctx.font = '800 12px "Barlow Condensed", sans-serif';
    ctx.fillText(`★ ${this.hospital.rating.toFixed(1)}`, hx, gateY + 56);

    // Emerald dashed drop-off bay directly beside hospital entrance (off-highway)
    const bayLeft = complexX + bldgW + 10;
    const bayWidth = Math.max(34, complexW - bldgW - 14);
    ctx.fillStyle = 'rgba(16, 185, 129, 0.24)';
    ctx.fillRect(bayLeft, gateY - 56, bayWidth, 112);
    ctx.strokeStyle = '#10b981';
    ctx.lineWidth = 3;
    ctx.setLineDash([8, 6]);
    ctx.strokeRect(bayLeft, gateY - 56, bayWidth, 112);
    ctx.setLineDash([]);

    // Parked white ambulance on apron
    ctx.fillStyle = '#ffffff';
    this.roundRect(ctx, bayLeft + 4, gateY - 102, Math.min(44, bayWidth - 6), 22, 4);
    ctx.fill();
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Animated MEDICAL PERSON (Medic) stepping out waving bright guide batons as ambulance arrives!
    const medicProgress = clamp((220 - remainingMeters) / 140, 0, 1);
    const medicX = bayLeft + 8 + medicProgress * Math.min(26, bayWidth - 16);
    const medicWave = Math.sin(this.animTime * 11) * 7;
    const medicY = gateY;

    // Guide pulsing circle under medic
    ctx.strokeStyle = 'rgba(16, 185, 129, 0.72)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(medicX, medicY, 13 + Math.sin(this.animTime * 6) * 3, 0, Math.PI * 2);
    ctx.stroke();

    // Medic body (white coat / emerald scrubs)
    ctx.fillStyle = '#059669';
    ctx.beginPath();
    ctx.arc(medicX, medicY, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.arc(medicX, medicY, 4.5, 0, Math.PI * 2);
    ctx.fill();
    // Waving illuminated green marshaling batons
    ctx.strokeStyle = '#22c55e';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(medicX + 4, medicY - 4);
    ctx.lineTo(medicX + 12, medicY - 11 + medicWave);
    ctx.moveTo(medicX + 4, medicY + 4);
    ctx.lineTo(medicX + 12, medicY + 11 - medicWave);
    ctx.stroke();

    // 3. FIRE STATION (directly below/beside hospital)
    const fireY = gateY + 138;
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(complexX, fireY, complexW, 78);
    ctx.fillStyle = '#b91c1c';
    this.roundRect(ctx, complexX + 6, fireY + 6, complexW - 44, 64, 6);
    ctx.fill();
    ctx.fillStyle = '#fef08a';
    ctx.font = '800 13px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('FIRE STATION 1122', complexX + (complexW - 38) / 2, fireY + 34);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(complexX + 16, fireY + 46, 22, 16);
    ctx.fillRect(complexX + 44, fireY + 46, 22, 16);
    // Parked red Fire Engine beside curb
    ctx.fillStyle = '#dc2626';
    this.roundRect(ctx, complexX + complexW - 32, fireY + 16, 24, 46, 4);
    ctx.fill();
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(complexX + complexW - 26, fireY + 28, 12, 24);
  }

  private drawHazard(ctx: CanvasRenderingContext2D, x: number, y: number, hz: RoadHazard): void {
    if (hz.kind === 'traffic_wreck') {
      ctx.save();
      ctx.translate(x, y);

      // Debris / shattered glass speckles & oil slick around collision
      ctx.fillStyle = 'rgba(15, 23, 42, 0.45)';
      ctx.beginPath();
      ctx.ellipse(0, 0, hz.width * 0.46, hz.height * 0.42, 0.15, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(226, 232, 240, 0.62)';
      for (let d = 0; d < 8; d++) {
        const dx = Math.cos(d * 1.1) * (16 + (d % 3) * 10);
        const dy = Math.sin(d * 1.7) * (14 + (d % 2) * 12);
        ctx.fillRect(dx, dy, 3, 3);
      }

      // Crashed car #1 (angled sedan)
      ctx.save();
      ctx.translate(-16, -6);
      ctx.rotate(-0.46);
      this.drawCarShell(ctx, 16, 30, '#cbd5e1', { windshieldTint: '#0f172a' });
      ctx.fillStyle = Math.sin(this.animTime * 10) > 0 ? '#fbbf24' : '#78350f';
      ctx.fillRect(-13, 25, 6, 4);
      ctx.fillRect(7, 25, 6, 4);
      ctx.restore();

      // Crashed car #2 (angled taxi/car colliding into side)
      ctx.save();
      ctx.translate(18, 6);
      ctx.rotate(0.58);
      this.drawCarShell(ctx, 16, 30, '#facc15', { roofColor: '#eab308' });
      ctx.fillStyle = Math.sin(this.animTime * 10 + 1.5) > 0 ? '#ef4444' : '#7f1d1d';
      ctx.fillRect(-13, -29, 6, 4);
      ctx.fillRect(7, -29, 6, 4);
      ctx.restore();

      // Smoke plume puff hovering over crumpled hoods
      const smokeR = 12 + Math.sin(this.animTime * 5) * 3;
      ctx.fillStyle = 'rgba(148, 163, 184, 0.42)';
      ctx.beginPath();
      ctx.arc(0, -10, smokeR, 0, Math.PI * 2);
      ctx.arc(7, -18, smokeR * 0.72, 0, Math.PI * 2);
      ctx.fill();

      // Compact warning triangle behind wreck
      ctx.fillStyle = '#f97316';
      ctx.beginPath();
      ctx.moveTo(0, hz.height * 0.48 - 10);
      ctx.lineTo(8, hz.height * 0.48);
      ctx.lineTo(-8, hz.height * 0.48);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#fef08a';
      ctx.font = '800 12px "Barlow Condensed", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('ACCIDENT', 0, -hz.height * 0.42);
      ctx.restore();
      return;
    }

    if (hz.kind === 'kmc_dirt') {
      ctx.fillStyle = 'rgba(146, 102, 56, 0.52)';
      this.roundRect(ctx, x - hz.width / 2, y - hz.height / 2, hz.width, hz.height, 14);
      ctx.fill();
      ctx.fillStyle = 'rgba(214, 180, 128, 0.35)';
      ctx.fillRect(x - hz.width * 0.25, y - 20, hz.width * 0.5, 8);
      ctx.fillRect(x - hz.width * 0.3, y + 18, hz.width * 0.45, 7);
      return;
    }

    if (hz.kind === 'kmc_dig') {
      ctx.save();
      ctx.translate(x, y);
      // Excavated mud trench
      ctx.fillStyle = '#3f2e1e';
      this.roundRect(ctx, -hz.width / 2, -hz.height / 2, hz.width, hz.height, 10);
      ctx.fill();
      // Deep inner dug pit
      ctx.fillStyle = '#1f160e';
      this.roundRect(ctx, -hz.width * 0.38, -hz.height * 0.35, hz.width * 0.76, hz.height * 0.7, 6);
      ctx.fill();
      // Orange/white striped jersey barricades top & bottom
      [-hz.height / 2, hz.height / 2 - 14].forEach((by) => {
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(-hz.width / 2, by, hz.width, 14);
        ctx.fillStyle = '#f97316';
        for (let sx = -hz.width / 2; sx < hz.width / 2; sx += 20) {
          ctx.fillRect(sx, by, 10, 14);
        }
      });
      // Parked yellow KMC excavator silhouette
      ctx.fillStyle = '#eab308';
      this.roundRect(ctx, -18, -16, 36, 30, 5);
      ctx.fill();
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(-10, -10, 20, 16);
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, -16);
      ctx.lineTo(18, -36);
      ctx.lineTo(30, -24);
      ctx.stroke();

      // Blinking hazard beacons
      const blink = Math.sin(this.animTime * 11) > 0;
      ctx.fillStyle = blink ? '#fde047' : '#b45309';
      ctx.beginPath();
      ctx.arc(-hz.width / 2 + 10, -hz.height / 2 + 7, 5, 0, Math.PI * 2);
      ctx.arc(hz.width / 2 - 10, hz.height / 2 - 7, 5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#fef08a';
      ctx.font = '800 12px "Barlow Condensed", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('KMC DIGGING', 0, hz.height / 2 - 22);
      ctx.restore();
      return;
    }

    if (hz.kind === 'aerial_crane') {
      ctx.save();
      ctx.translate(x, y);
      // Construction tower crane steel boom spanning air lane
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.fillRect(-hz.width / 2 + 10, 8, hz.width, 16);
      ctx.fillStyle = '#eab308';
      ctx.fillRect(-hz.width / 2, -10, hz.width, 16);
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 2;
      for (let gx = -hz.width / 2; gx < hz.width / 2; gx += 16) {
        ctx.beginPath();
        ctx.moveTo(gx, -10);
        ctx.lineTo(gx + 8, 6);
        ctx.lineTo(gx + 16, -10);
        ctx.stroke();
      }
      const blink = Math.sin(this.animTime * 12) > 0;
      ctx.fillStyle = blink ? '#ef4444' : '#7f1d1d';
      ctx.beginPath();
      ctx.arc(-hz.width / 2 + 8, -2, 6, 0, Math.PI * 2);
      ctx.arc(hz.width / 2 - 8, -2, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fef08a';
      ctx.font = '800 12px "Barlow Condensed", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(hz.label || 'NO-FLY', 0, -16);
      ctx.restore();
      return;
    }

    if (hz.kind === 'puddle') {
      ctx.fillStyle = 'rgba(56, 189, 248, 0.34)';
      ctx.beginPath();
      ctx.ellipse(x, y, hz.width / 2, hz.height / 2, 0.12, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(186, 230, 253, 0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(x - 6, y - 8, hz.width * 0.32, hz.height * 0.25, -0.1, 0, Math.PI * 2);
      ctx.stroke();
      return;
    }

    if (hz.kind === 'pothole') {
      ctx.fillStyle = '#0f1115';
      ctx.beginPath();
      ctx.ellipse(x, y, hz.width / 2, hz.height / 2, -0.18, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 2.5;
      ctx.stroke();
      return;
    }

    // VIP Protocol roadblock
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(-hz.width / 2, -12, hz.width, 20);
    ctx.fillStyle = '#ea580c';
    for (let sx = -hz.width / 2; sx < hz.width / 2 - 4; sx += 22) {
      ctx.fillRect(sx, -12, 11, 20);
    }
    const blink = Math.sin(this.animTime * 11) > 0;
    ctx.fillStyle = blink ? '#fde047' : '#b45309';
    ctx.beginPath();
    ctx.arc(-hz.width / 2 + 12, -12, 5, 0, Math.PI * 2);
    ctx.arc(hz.width / 2 - 12, -12, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawSirenCone(ctx: CanvasRenderingContext2D, px: number, py: number): void {
    const stats = getDerivedStats(this.upgrades, this.vehicleMode);
    const range = stats.sirenRange;
    const halfA = stats.sirenHalfAngleRad;

    ctx.save();
    ctx.translate(px, py - PLAYER_HEIGHT / 2 + 6);
    const grad = ctx.createLinearGradient(0, 0, 0, -range);
    const redPhase = Math.sin(this.animTime * 14) > 0;
    const colA = this.vehicleMode === 'edhi_turbo' ? 'rgba(34, 211, 238, 0.24)' : redPhase ? 'rgba(239, 68, 68, 0.22)' : 'rgba(59, 130, 246, 0.22)';
    const colB = redPhase ? 'rgba(59, 130, 246, 0.08)' : 'rgba(239, 68, 68, 0.08)';
    grad.addColorStop(0, colA);
    grad.addColorStop(0.6, colB);
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(-14, 0);
    ctx.arc(0, 0, range, -Math.PI / 2 - halfA, -Math.PI / 2 + halfA);
    ctx.closePath();
    ctx.fill();

    for (let i = 0; i < 3; i++) {
      const p = (this.animTime * 1.45 + i * 0.33) % 1;
      const r = 34 + p * (range - 34);
      const alpha = (1 - p) * 0.48;
      ctx.strokeStyle =
        i % 2 === 0
          ? `rgba(248, 113, 113, ${alpha.toFixed(3)})`
          : `rgba(96, 165, 250, ${alpha.toFixed(3)})`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, r, -Math.PI / 2 - halfA, -Math.PI / 2 + halfA);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawLahoreOrangeTrain(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    roadRight: number
  ): void {
    const rightSpace = w - roadRight;
    if (rightSpace < 30) return;

    const trackW = Math.min(54, Math.max(30, rightSpace - 8));
    const tx = roadRight + Math.min(18, Math.max(2, (rightSpace - trackW) * 0.25));

    ctx.save();
    // Elevated concrete viaduct drop shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
    ctx.fillRect(tx + 8, 0, trackW, h);

    // Viaduct concrete deck + raised parapets
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(tx, 0, trackW, h);
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(tx, 0, 5, h);
    ctx.fillRect(tx + trackW - 5, 0, 5, h);
    // Lahore Orange Line signature trim stripe on parapet
    ctx.fillStyle = '#f97316';
    ctx.fillRect(tx + 1, 0, 2, h);

    // Scrolling rail sleepers & twin steel rails
    const sleeperGap = 22;
    const sOff = ((this.scrollY * 0.92) % sleeperGap + sleeperGap) % sleeperGap;
    ctx.fillStyle = '#475569';
    for (let y = sOff - sleeperGap; y < h + sleeperGap; y += sleeperGap) {
      ctx.fillRect(tx + 9, y, trackW - 18, 4);
    }
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(tx + trackW * 0.3, 0, 2.5, h);
    ctx.fillRect(tx + trackW * 0.7 - 2.5, 0, 2.5, h);

    // Periodic articulated 4-car Lahore Orange Line Metro Train gliding past!
    const carCount = 4;
    const carH = 122;
    const gap = 8;
    const trainTotalH = carCount * carH + (carCount - 1) * gap;
    const cycle = h + trainTotalH + 560;
    const headY = ((this.animTime * 270) % cycle) - trainTotalH - 220;

    const trainW = trackW - 12;
    const trainX = tx + 6;

    // Train soft shadow on viaduct deck
    ctx.fillStyle = 'rgba(15, 23, 42, 0.34)';
    this.roundRect(ctx, trainX + 4, headY + 4, trainW, trainTotalH, 10);
    ctx.fill();

    // Glowing train LED headlight beam (traveling downward past ambulance)
    const beamY = headY + trainTotalH;
    const tg = ctx.createLinearGradient(0, beamY, 0, beamY + 86);
    tg.addColorStop(0, 'rgba(254, 249, 195, 0.45)');
    tg.addColorStop(1, 'rgba(254, 249, 195, 0)');
    ctx.fillStyle = tg;
    ctx.beginPath();
    ctx.moveTo(trainX + 4, beamY);
    ctx.lineTo(trainX + trainW - 4, beamY);
    ctx.lineTo(trainX + trainW + 10, beamY + 86);
    ctx.lineTo(trainX - 10, beamY + 86);
    ctx.closePath();
    ctx.fill();

    for (let i = 0; i < carCount; i++) {
      const cy = headY + i * (carH + gap);
      const isRearCap = i === 0;
      const isFrontCap = i === carCount - 1;

      // Rubber accordion gangway between cars
      if (i > 0) {
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(trainX + 5, cy - gap, trainW - 10, gap);
        ctx.fillStyle = '#334155';
        ctx.fillRect(trainX + 7, cy - gap + 2, trainW - 14, 2);
      }

      // Main sleek orange metro car roof shell
      ctx.fillStyle = '#f97316';
      this.roundRect(ctx, trainX, cy, trainW, carH, isRearCap || isFrontCap ? 14 : 4);
      ctx.fill();

      // White sleek center aerodynamic roof band
      ctx.fillStyle = '#f8fafc';
      this.roundRect(ctx, trainX + 5, cy + 6, trainW - 10, carH - 12, 4);
      ctx.fill();

      // Deep orange racing pinstripe spine
      ctx.fillStyle = '#ea580c';
      ctx.fillRect(trainX + trainW / 2 - 4, cy + 10, 8, carH - 20);

      // Rooftop HVAC air conditioning units
      ctx.fillStyle = '#cbd5e1';
      this.roundRect(ctx, trainX + 7, cy + 20, trainW - 14, 22, 3);
      ctx.fill();
      this.roundRect(ctx, trainX + 7, cy + carH - 42, trainW - 14, 22, 3);
      ctx.fill();
      ctx.fillStyle = '#64748b';
      ctx.fillRect(trainX + 10, cy + 24, trainW - 20, 14);
      ctx.fillRect(trainX + 10, cy + carH - 38, trainW - 20, 14);

      // Curved cab windshields on front & rear nose
      if (isFrontCap) {
        ctx.fillStyle = '#0f172a';
        this.roundRect(ctx, trainX + 4, cy + carH - 15, trainW - 8, 10, 5);
        ctx.fill();
        ctx.fillStyle = '#fef08a';
        ctx.fillRect(trainX + 6, cy + carH - 4, 7, 3);
        ctx.fillRect(trainX + trainW - 13, cy + carH - 4, 7, 3);
      } else if (isRearCap) {
        ctx.fillStyle = '#0f172a';
        this.roundRect(ctx, trainX + 4, cy + 5, trainW - 8, 10, 5);
        ctx.fill();
        ctx.fillStyle = '#ef4444';
        ctx.fillRect(trainX + 6, cy + 1, 7, 3);
        ctx.fillRect(trainX + trainW - 13, cy + 1, 7, 3);
      }
    }

    // Compact vertical plaque on viaduct rail wall
    if (trackW >= 36 && headY > -120 && headY < h) {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
      this.roundRect(ctx, tx - 4, headY + trainTotalH / 2 - 12, trackW + 8, 20, 4);
      ctx.fill();
      ctx.fillStyle = '#fb923c';
      ctx.font = '800 10px "Barlow Condensed", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('ORANGE LINE', tx + trackW / 2, headY + trainTotalH / 2 + 2);
    }

    ctx.restore();
  }

  private drawCarShell(
    ctx: CanvasRenderingContext2D,
    hw: number,
    hh: number,
    bodyColor: string,
    opts?: {
      roofColor?: string;
      sunroof?: boolean;
      spoiler?: boolean;
      isSuv?: boolean;
      windshieldTint?: string;
    }
  ): void {
    const noseTaper = opts?.isSuv ? 3.5 : 6;
    const tailTaper = opts?.isSuv ? 2 : 4.5;

    // 4 subtle protruding tires inside wheel arches
    ctx.fillStyle = '#090b10';
    [-hh + 15, hh - 21].forEach((ty) => {
      ctx.fillRect(-hw - 2.2, ty, 3.8, 12);
      ctx.fillRect(hw - 1.6, ty, 3.8, 12);
    });

    // Sculpted aerodynamic body contour (NOT a flat rectangle!)
    ctx.fillStyle = bodyColor;
    ctx.beginPath();
    ctx.moveTo(-hw + noseTaper, -hh);
    ctx.quadraticCurveTo(0, -hh - 4, hw - noseTaper, -hh);
    ctx.quadraticCurveTo(hw + 1, -hh + 12, hw, -hh + 26);
    ctx.lineTo(hw, hh - 18);
    ctx.quadraticCurveTo(hw, hh - 4, hw - tailTaper, hh);
    ctx.quadraticCurveTo(0, hh + 2.5, -hw + tailTaper, hh);
    ctx.quadraticCurveTo(-hw, hh - 4, -hw, hh - 18);
    ctx.lineTo(-hw, -hh + 26);
    ctx.quadraticCurveTo(-hw - 1, -hh + 12, -hw + noseTaper, -hh);
    ctx.closePath();
    ctx.fill();

    // Subtle body outline for crisp separation from asphalt
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.35)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Protruding wing mirrors
    ctx.fillStyle = bodyColor;
    ctx.beginPath();
    ctx.ellipse(-hw - 3, -hh + 24, 3.5, 2, -0.25, 0, Math.PI * 2);
    ctx.ellipse(hw + 3, -hh + 24, 3.5, 2, 0.25, 0, Math.PI * 2);
    ctx.fill();

    // Sculpted hood crease lines
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(-hw + 9, -hh + 5);
    ctx.lineTo(-hw + 7, -hh + 19);
    ctx.moveTo(hw - 9, -hh + 5);
    ctx.lineTo(hw - 7, -hh + 19);
    ctx.stroke();

    // Curved front wraparound windshield with glass glare
    const glass = opts?.windshieldTint ?? '#0f172a';
    ctx.fillStyle = glass;
    ctx.beginPath();
    ctx.moveTo(-hw + 6, -hh + 17);
    ctx.quadraticCurveTo(0, -hh + 13.5, hw - 6, -hh + 17);
    ctx.lineTo(hw - 4.5, -hh + 30);
    ctx.quadraticCurveTo(0, -hh + 27, -hw + 4.5, -hh + 30);
    ctx.closePath();
    ctx.fill();
    // Diagonal windshield reflection streak
    ctx.fillStyle = 'rgba(226, 232, 240, 0.25)';
    ctx.beginPath();
    ctx.moveTo(-hw + 9, -hh + 17.5);
    ctx.lineTo(-hw + 16, -hh + 16.5);
    ctx.lineTo(-hw + 11, -hh + 28.5);
    ctx.lineTo(-hw + 6.5, -hh + 28.5);
    ctx.closePath();
    ctx.fill();

    // Rear curved glass
    ctx.fillStyle = glass;
    ctx.beginPath();
    ctx.moveTo(-hw + 5.5, hh - 24);
    ctx.quadraticCurveTo(0, hh - 21.5, hw - 5.5, hh - 24);
    ctx.lineTo(hw - 7.5, hh - 13);
    ctx.quadraticCurveTo(0, hh - 11.5, -hw + 7.5, hh - 13);
    ctx.closePath();
    ctx.fill();

    // Roof crown panel
    const roofH = hh - 24 - (-hh + 30);
    ctx.fillStyle = opts?.roofColor ?? bodyColor;
    this.roundRect(ctx, -hw + 5.5, -hh + 30, (hw - 5.5) * 2, roofH, 5);
    ctx.fill();

    if (opts?.sunroof) {
      ctx.fillStyle = '#0f172a';
      this.roundRect(ctx, -hw + 9, -hh + 34, (hw - 9) * 2, Math.min(13, roofH - 8), 3);
      ctx.fill();
    }

    if (opts?.spoiler) {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(-hw + 3, hh - 6, hw * 2 - 6, 3.5);
    }

    // Contoured front headlights
    ctx.fillStyle = '#fef9c3';
    ctx.beginPath();
    ctx.ellipse(-hw + 8.5, -hh + 2.5, 4.5, 2, -0.25, 0, Math.PI * 2);
    ctx.ellipse(hw - 8.5, -hh + 2.5, 4.5, 2, 0.25, 0, Math.PI * 2);
    ctx.fill();
  }

  private drawVehicle(ctx: CanvasRenderingContext2D, x: number, y: number, v: TrafficVehicle): void {
    const hw = v.width / 2;
    const hh = v.height / 2;

    if (this.city.palette.headlightAlpha > 0.08) {
      const hg = ctx.createLinearGradient(x, y - hh, x, y - hh - 80);
      hg.addColorStop(0, `rgba(254, 243, 199, ${this.city.palette.headlightAlpha.toFixed(2)})`);
      hg.addColorStop(1, 'rgba(254, 243, 199, 0)');
      ctx.fillStyle = hg;
      ctx.beginPath();
      ctx.moveTo(x - hw + 4, y - hh);
      ctx.lineTo(x + hw - 4, y - hh);
      ctx.lineTo(x + hw + 18, y - hh - 80);
      ctx.lineTo(x - hw - 18, y - hh - 80);
      ctx.closePath();
      ctx.fill();
    }

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(clamp(v.vx / 900, -0.18, 0.18));

    // Soft contoured ground shadow
    ctx.fillStyle = 'rgba(0,0,0,0.34)';
    ctx.beginPath();
    ctx.ellipse(3.5, 5, hw * 0.96, hh * 0.96, 0, 0, Math.PI * 2);
    ctx.fill();

    if (v.inSirenCone && !v.yielding && Math.sin(this.animTime * 16) > 0) {
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.72)';
      ctx.lineWidth = 2.5;
      this.roundRect(ctx, -hw - 5, -hh - 5, v.width + 10, v.height + 10, 11);
      ctx.stroke();
    } else if (v.yielding) {
      ctx.strokeStyle = 'rgba(52, 211, 153, 0.65)';
      ctx.lineWidth = 2;
      this.roundRect(ctx, -hw - 4, -hh - 4, v.width + 8, v.height + 8, 10);
      ctx.stroke();
    }

    const baseCol = v.hitFlash > 0.25 ? '#ffffff' : v.color;

    if (v.kind === 'motorcycle') {
      // Exposed tires + mudguard
      ctx.fillStyle = '#090b10';
      ctx.fillRect(-3.2, -hh, 6.4, 14);
      ctx.fillRect(-3.5, hh - 13, 7, 13);
      // Chrome handlebars + grips
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(-10, -hh + 13);
      ctx.lineTo(10, -hh + 13);
      ctx.stroke();
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(-11.5, -hh + 11.5, 4, 3);
      ctx.fillRect(7.5, -hh + 11.5, 4, 3);
      // Sculpted tank & seat
      ctx.fillStyle = baseCol;
      ctx.beginPath();
      ctx.ellipse(0, -4, 5.5, 13, 0, 0, Math.PI * 2);
      ctx.fill();
      // Rider shoulders & arms reaching handlebars
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.ellipse(0, 3, 9.5, 6.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-7, 2);
      ctx.lineTo(-8, -hh + 13);
      ctx.moveTo(7, 2);
      ctx.lineTo(8, -hh + 13);
      ctx.stroke();
      // Glossy helmet with dark visor highlight
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.arc(0, 0, 5.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(0, -1.5, 4.4, Math.PI * 1.15, Math.PI * 1.85);
      ctx.fill();
    } else if (v.kind === 'rickshaw') {
      // Authentic Pakistani CNG Auto-Rickshaw (tapered teardrop nose, single front wheel, curved ribbed canopy)
      ctx.fillStyle = '#090b10';
      ctx.fillRect(-3.5, -hh - 1, 7, 10); // single front tire
      ctx.fillRect(-hw - 1.5, hh - 16, 4, 12); // rear left tire
      ctx.fillRect(hw - 2.5, hh - 16, 4, 12); // rear right tire

      // Teardrop emerald-green front cowling nose
      ctx.fillStyle = v.hitFlash > 0.25 ? '#ffffff' : '#15803d';
      ctx.beginPath();
      ctx.moveTo(0, -hh + 1);
      ctx.quadraticCurveTo(hw + 1, -hh + 14, hw - 1, -hh + 28);
      ctx.lineTo(-hw + 1, -hh + 28);
      ctx.quadraticCurveTo(-hw - 1, -hh + 14, 0, -hh + 1);
      ctx.closePath();
      ctx.fill();

      // Small curved windshield & headlight lens
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(0, -hh + 4, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.moveTo(-hw + 5, -hh + 16);
      ctx.quadraticCurveTo(0, -hh + 12, hw - 5, -hh + 16);
      ctx.lineTo(hw - 4, -hh + 22);
      ctx.lineTo(-hw + 4, -hh + 22);
      ctx.closePath();
      ctx.fill();

      // Curved yellow/green stitched ribbed canvas roof canopy
      ctx.fillStyle = baseCol;
      ctx.beginPath();
      ctx.moveTo(-hw + 1, -hh + 22);
      ctx.quadraticCurveTo(0, -hh + 18, hw - 1, -hh + 22);
      ctx.quadraticCurveTo(hw + 1, 0, hw - 2, hh - 3);
      ctx.quadraticCurveTo(0, hh + 2, -hw + 2, hh - 3);
      ctx.quadraticCurveTo(-hw - 1, 0, -hw + 1, -hh + 22);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(20, 83, 45, 0.55)';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // Canopy structural ribs
      ctx.beginPath();
      ctx.moveTo(-hw + 2, -hh + 33);
      ctx.lineTo(hw - 2, -hh + 33);
      ctx.moveTo(-hw + 2, hh - 13);
      ctx.lineTo(hw - 2, hh - 13);
      ctx.stroke();
      // Rear green trim bar
      ctx.fillStyle = '#14532d';
      this.roundRect(ctx, -hw + 4, hh - 7, v.width - 8, 5, 2);
      ctx.fill();
    } else if (v.kind === 'qingqi') {
      // Chingchi Motorcycle-Rickshaw (exposed bike front + open striped canvas canopy)
      ctx.fillStyle = '#090b10';
      ctx.fillRect(-3, -hh, 6, 12); // front bike tire
      ctx.fillRect(-hw - 1.5, hh - 16, 4, 12);
      ctx.fillRect(hw - 2.5, hh - 16, 4, 12);

      // Front handlebars & bike rider with helmet
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(-10, -hh + 10);
      ctx.lineTo(10, -hh + 10);
      ctx.stroke();
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.ellipse(0, -hh + 18, 8.5, 5.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.arc(0, -hh + 16, 5, 0, Math.PI * 2);
      ctx.fill();

      // Steel framed rear passenger canopy with red/blue awning stripes
      ctx.fillStyle = '#f8fafc';
      this.roundRect(ctx, -hw, -hh + 25, v.width, v.height - 27, 6);
      ctx.fill();
      ctx.fillStyle = baseCol;
      ctx.fillRect(-hw + 2, -hh + 27, v.width - 4, 8);
      ctx.fillRect(-hw + 2, hh - 12, v.width - 4, 8);
      ctx.fillStyle = '#1d4ed8';
      ctx.fillRect(-hw + 2, -hh + 41, v.width - 4, 7);
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 1.6;
      this.roundRect(ctx, -hw, -hh + 25, v.width, v.height - 27, 6);
      ctx.stroke();
    } else if (v.kind === 'taxi') {
      // Iconic Pakistani Yellow-Black Taxi with checkered shoulder band & glowing TAXI roof lamp!
      this.drawCarShell(ctx, hw, hh, '#facc15', { roofColor: '#eab308' });
      // Black front & rear bumper trim
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(-hw + 7, -hh + 1, v.width - 14, 3);
      ctx.fillRect(-hw + 7, hh - 3.5, v.width - 14, 3);
      // Alternating black-and-white checkered stripes on both side doors
      for (let i = 0; i < 6; i++) {
        ctx.fillStyle = i % 2 === 0 ? '#0f172a' : '#f8fafc';
        ctx.fillRect(-hw + 1, -hh + 29 + i * 5.2, 3, 5.2);
        ctx.fillRect(hw - 4, -hh + 29 + i * 5.2, 3, 5.2);
      }
      // Illuminated amber rooftop TAXI sign box
      ctx.fillStyle = '#0f172a';
      this.roundRect(ctx, -11, -7, 22, 11, 2);
      ctx.fill();
      ctx.fillStyle = '#fef08a';
      ctx.font = '800 7px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText('TAXI', 0, 1);
    } else if (v.kind === 'uber') {
      // Modern Uber / Ride-Share Car (sleek metallic shell, sunroof, teal/white rideshare beacon!)
      this.drawCarShell(ctx, hw, hh, baseCol, { sunroof: true, spoiler: true });
      // Glowing rideshare windshield sticker & rooftop badge
      ctx.fillStyle = '#0f172a';
      this.roundRect(ctx, -9, -5, 18, 12, 3);
      ctx.fill();
      ctx.strokeStyle = '#10b981';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = '#f8fafc';
      ctx.font = '800 8px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText('U', 0, 3.5);
    } else if (v.kind === 'bus') {
      // KARACHI-ONLY FANCY PAKISTANI TRUCK-ART BUS (ornate taj crown, fairy lights, luggage rack, floral mandalas!)
      // Extended chrome wing mirrors
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-hw, -hh + 12);
      ctx.lineTo(-hw - 7, -hh + 9);
      ctx.moveTo(hw, -hh + 12);
      ctx.lineTo(hw + 7, -hh + 9);
      ctx.stroke();
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(-hw - 8.5, -hh + 6, 3, 6);
      ctx.fillRect(hw + 5.5, -hh + 6, 3, 6);

      // Ornate contoured bus roof shell
      ctx.fillStyle = v.hitFlash > 0.25 ? '#ffffff' : '#0f766e';
      this.roundRect(ctx, -hw, -hh, v.width, v.height, 11);
      ctx.fill();
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2.2;
      this.roundRect(ctx, -hw + 2, -hh + 2, v.width - 4, v.height - 4, 9);
      ctx.stroke();

      // Painted arched Taj/Crown crest protruding at front roofline
      ctx.fillStyle = '#f59e0b';
      ctx.beginPath();
      ctx.moveTo(-hw + 4, -hh + 10);
      ctx.quadraticCurveTo(0, -hh - 8, hw - 4, -hh + 10);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ec4899';
      ctx.beginPath();
      ctx.arc(0, -hh + 4, 5, 0, Math.PI * 2);
      ctx.fill();

      // Tinted front panoramic windshield
      ctx.fillStyle = '#0f172a';
      this.roundRect(ctx, -hw + 5, -hh + 10, v.width - 10, 12, 3);
      ctx.fill();

      // Roof brass luggage rack packed with colorful bundles & spare tire
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 1.6;
      ctx.strokeRect(-hw + 6, -hh + 28, v.width - 12, 62);
      ctx.fillStyle = '#38bdf8';
      this.roundRect(ctx, -hw + 9, -hh + 31, 18, 22, 3);
      ctx.fill();
      ctx.fillStyle = '#f43f5e';
      this.roundRect(ctx, 2, -hh + 31, 18, 18, 3);
      ctx.fill();
      ctx.fillStyle = '#eab308';
      this.roundRect(ctx, -hw + 9, -hh + 56, 22, 16, 3);
      ctx.fill();
      // Spare tire tied on rack
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(11, -hh + 70, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#94a3b8';
      ctx.beginPath();
      ctx.arc(11, -hh + 70, 4, 0, Math.PI * 2);
      ctx.fill();

      // Ornate floral truck-art medallions along rear roof deck
      const artCols = ['#ec4899', '#facc15', '#22d3ee', '#fb923c'];
      [hh - 36, hh - 16].forEach((my, idx) => {
        ctx.fillStyle = artCols[idx % artCols.length];
        ctx.beginPath();
        ctx.moveTo(0, my - 9);
        ctx.lineTo(14, my);
        ctx.lineTo(0, my + 9);
        ctx.lineTo(-14, my);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#f8fafc';
        ctx.beginPath();
        ctx.arc(0, my, 3.5, 0, Math.PI * 2);
        ctx.fill();
      });

      // Blinking multi-color fairy lights lining both edges of the bus!
      const fairyCols = ['#fde047', '#f43f5e', '#22d3ee', '#4ade80'];
      for (let fy = -hh + 18; fy < hh - 8; fy += 14) {
        const phase = Math.floor(this.animTime * 6 + fy * 0.1) % fairyCols.length;
        ctx.fillStyle = fairyCols[phase];
        ctx.beginPath();
        ctx.arc(-hw + 3.5, fy, 2.2, 0, Math.PI * 2);
        ctx.arc(hw - 3.5, fy, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (v.kind === 'vip_escort') {
      this.drawCarShell(ctx, hw, hh, '#111827', {
        isSuv: true,
        roofColor: '#0f172a',
        windshieldTint: '#020617',
      });
      // Roof rails + alternating amber/red escort grille strobe
      ctx.fillStyle = '#475569';
      ctx.fillRect(-hw + 7, -hh + 30, 2.2, hh * 1.15 - 24);
      ctx.fillRect(hw - 9.2, -hh + 30, 2.2, hh * 1.15 - 24);
      ctx.fillStyle = Math.sin(this.animTime * 16) > 0 ? '#fbbf24' : '#ef4444';
      ctx.fillRect(-10, -hh + 2, 20, 4);
    } else {
      // Sculpted private car (sedan / hatchback)
      this.drawCarShell(ctx, hw, hh, baseCol, { sunroof: v.id % 3 === 0 });
    }

    // Glowing contoured brake / tail lamps
    ctx.fillStyle = `rgba(239, 68, 68, ${v.braking ? 1 : 0.45})`;
    if (v.kind !== 'motorcycle') {
      ctx.fillRect(-hw + 5, hh - 4.2, v.kind === 'bus' ? 12 : 8, 3.8);
      ctx.fillRect(hw - (v.kind === 'bus' ? 17 : 13), hh - 4.2, v.kind === 'bus' ? 12 : 8, 3.8);
    } else {
      ctx.fillRect(-2.5, hh - 3, 5, 3);
    }
    ctx.restore();
  }

  private drawPlayerVehicle(ctx: CanvasRenderingContext2D, x: number, y: number): void {
    if (this.vehicleMode === 'helicopter_1122') {
      this.drawHelicopter(ctx, x, y);
      return;
    }
    if (this.vehicleMode === 'drone_1122') {
      this.drawDrone(ctx, x, y);
      return;
    }
    this.drawGroundAmbulance(ctx, x, y, this.vehicleMode === 'edhi_turbo');
  }

  private drawGroundAmbulance(ctx: CanvasRenderingContext2D, x: number, y: number, isEdhi: boolean): void {
    const hw = PLAYER_WIDTH / 2;
    const hh = PLAYER_HEIGHT / 2;
    const redFlash = Math.sin(this.animTime * 16) > 0;

    // Headlight cones
    const hg = ctx.createLinearGradient(x, y - hh, x, y - hh - 200);
    hg.addColorStop(0, isEdhi ? 'rgba(186, 230, 253, 0.55)' : 'rgba(254, 249, 195, 0.45)');
    hg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = hg;
    ctx.beginPath();
    ctx.moveTo(x - hw + 4, y - hh);
    ctx.lineTo(x + hw - 4, y - hh);
    ctx.lineTo(x + hw + 56, y - hh - 200);
    ctx.lineTo(x - hw - 56, y - hh - 200);
    ctx.closePath();
    ctx.fill();

    // Edhi Fast & Furious cyan underglow!
    if (isEdhi) {
      const ug = ctx.createRadialGradient(x, y, 8, x, y, 76);
      ug.addColorStop(0, 'rgba(34, 211, 238, 0.45)');
      ug.addColorStop(1, 'rgba(34, 211, 238, 0)');
      ctx.fillStyle = ug;
      ctx.beginPath();
      ctx.arc(x, y, 76, 0, Math.PI * 2);
      ctx.fill();
    }

    // Flashing red/blue light reflections on asphalt
    if (this.player.sirenOn) {
      const rx = redFlash ? x - 26 : x + 26;
      const g1 = ctx.createRadialGradient(rx, y - 16, 4, rx, y - 16, 118);
      g1.addColorStop(0, redFlash ? 'rgba(239, 68, 68, 0.34)' : 'rgba(59, 130, 246, 0.34)');
      g1.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g1;
      ctx.beginPath();
      ctx.arc(rx, y - 16, 118, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(this.player.angle);

    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    this.roundRect(ctx, -hw + 5, -hh + 8, PLAYER_WIDTH, PLAYER_HEIGHT, 10);
    ctx.fill();

    // Exposed ambulance wheels + side mirrors
    ctx.fillStyle = '#090b10';
    [-hh + 15, hh - 21].forEach((ty) => {
      ctx.fillRect(-hw - 2, ty, 3.5, 13);
      ctx.fillRect(hw - 1.5, ty, 3.5, 13);
    });
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.ellipse(-hw - 3, -hh + 22, 3.5, 2, -0.25, 0, Math.PI * 2);
    ctx.ellipse(hw + 3, -hh + 22, 3.5, 2, 0.25, 0, Math.PI * 2);
    ctx.fill();

    // Sculpted rounded ambulance shell
    ctx.fillStyle = this.player.hitFlash > 0.25 ? '#fca5a5' : '#f8fafc';
    ctx.beginPath();
    ctx.moveTo(-hw + 5, -hh);
    ctx.quadraticCurveTo(0, -hh - 3.5, hw - 5, -hh);
    ctx.quadraticCurveTo(hw + 1, -hh + 12, hw, -hh + 24);
    ctx.lineTo(hw, hh - 10);
    ctx.quadraticCurveTo(hw, hh, hw - 5, hh);
    ctx.lineTo(-hw + 5, hh);
    ctx.quadraticCurveTo(-hw, hh, -hw, hh - 10);
    ctx.lineTo(-hw, -hh + 24);
    ctx.quadraticCurveTo(-hw - 1, -hh + 12, -hw + 5, -hh);
    ctx.closePath();
    ctx.fill();

    if (isEdhi) {
      // Iconic EDHI 115 Fast & Furious Livery!
      ctx.fillStyle = '#0284c7';
      ctx.fillRect(-hw, -hh + 22, 5, PLAYER_HEIGHT - 24);
      ctx.fillRect(hw - 5, -hh + 22, 5, PLAYER_HEIGHT - 24);
      ctx.fillStyle = '#16a34a';
      this.roundRect(ctx, -hw + 3, -hh + 2, PLAYER_WIDTH - 6, 13, 4);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(-hw - 3, hh - 9, PLAYER_WIDTH + 6, 7);
      ctx.fillStyle = '#22d3ee';
      ctx.fillRect(-hw - 1, hh - 8, PLAYER_WIDTH + 2, 2);
    } else {
      ctx.fillStyle = '#059669';
      ctx.fillRect(-hw, -hh + 26, 4, PLAYER_HEIGHT - 32);
      ctx.fillRect(hw - 4, -hh + 26, 4, PLAYER_HEIGHT - 32);
      ctx.fillStyle = '#dc2626';
      this.roundRect(ctx, -hw + 3, -hh + 2, PLAYER_WIDTH - 6, 12, 4);
      ctx.fill();
    }

    // Windshield
    ctx.fillStyle = '#0f172a';
    this.roundRect(ctx, -hw + 4, -hh + 16, PLAYER_WIDTH - 8, 13, 3);
    ctx.fill();

    // Visible physical collision damage (scuffs, dents & spiderweb windshield cracks!)
    if (this.player.chassisDamage >= 15) {
      ctx.strokeStyle = 'rgba(30, 41, 59, 0.72)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-hw + 4, -hh + 6);
      ctx.lineTo(-4, -hh + 10);
      ctx.moveTo(hw - 5, -hh + 8);
      ctx.lineTo(5, -hh + 4);
      ctx.stroke();
    }
    if (this.player.chassisDamage >= 35) {
      // Cracked windshield spiderweb + side scrapes
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.85)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-7, -hh + 21);
      ctx.lineTo(-14, -hh + 17);
      ctx.moveTo(-7, -hh + 21);
      ctx.lineTo(-2, -hh + 27);
      ctx.moveTo(-7, -hh + 21);
      ctx.lineTo(4, -hh + 18);
      ctx.stroke();
    }
    if (this.player.chassisDamage >= 60) {
      // Scorched bumper dent mark
      ctx.fillStyle = 'rgba(15, 23, 42, 0.6)';
      ctx.beginPath();
      ctx.ellipse(-6, -hh + 4, 8, 3.5, 0.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Roof Cross / Crescent
    ctx.fillStyle = isEdhi ? '#16a34a' : '#dc2626';
    ctx.fillRect(-10, -1, 20, 7);
    ctx.fillRect(-3.5, -7.5, 7, 20);

    ctx.fillStyle = isEdhi ? '#0369a1' : '#064e3b';
    ctx.font = '800 11px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(isEdhi ? 'EDHI 115' : '1122', 0, hh - 11);

    // Lightbar
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(-15, -hh + 31, 30, 7);
    if (this.player.sirenOn) {
      ctx.fillStyle = redFlash ? '#ef4444' : '#7f1d1d';
      ctx.fillRect(-14, -hh + 32, 12, 5);
      ctx.fillStyle = !redFlash ? '#3b82f6' : '#1e3a8a';
      ctx.fillRect(2, -hh + 32, 12, 5);
    }

    ctx.restore();
  }

  private drawHelicopter(ctx: CanvasRenderingContext2D, x: number, y: number): void {
    // High-altitude offset shadow on ground far below
    ctx.save();
    ctx.translate(x + 36, y + 48);
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath();
    ctx.ellipse(0, 0, 26, 46, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(this.player.angle * 0.9);

    // Landing skids
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-22, -26);
    ctx.lineTo(-22, 24);
    ctx.moveTo(22, -26);
    ctx.lineTo(22, 24);
    ctx.stroke();

    // Tail boom
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(-6, 18, 12, 42);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(-12, 52, 24, 6);

    // Main fuselage pod
    ctx.fillStyle = this.player.hitFlash > 0.25 ? '#fca5a5' : '#f8fafc';
    ctx.beginPath();
    ctx.ellipse(0, -4, 22, 34, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#059669';
    ctx.fillRect(-18, 2, 36, 12);

    // Cockpit glass
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.ellipse(0, -20, 16, 12, 0, Math.PI, 0, false);
    ctx.fill();

    // Roof red cross
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(-9, -4, 18, 6);
    ctx.fillRect(-3, -10, 6, 18);

    // Spinning 4-blade main rotor blur + crisp blades
    ctx.fillStyle = 'rgba(15, 23, 42, 0.22)';
    ctx.beginPath();
    ctx.arc(0, -4, 58, 0, Math.PI * 2);
    ctx.fill();

    ctx.rotate(this.animTime * 24);
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-56, 0);
    ctx.lineTo(56, 0);
    ctx.moveTo(0, -56);
    ctx.lineTo(0, 56);
    ctx.stroke();
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.arc(0, 0, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawDrone(ctx: CanvasRenderingContext2D, x: number, y: number): void {
    // High-altitude offset shadow
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.beginPath();
    ctx.arc(x + 28, y + 38, 34, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(this.player.angle * 1.1);

    // Glowing autonomous telemetry ring
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 44 + Math.sin(this.animTime * 8) * 3, 0, Math.PI * 2);
    ctx.stroke();

    // Carbon X-frame arms
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(-30, -30);
    ctx.lineTo(30, 30);
    ctx.moveTo(30, -30);
    ctx.lineTo(-30, 30);
    ctx.stroke();

    // 4 spinning quad-rotors
    [
      [-30, -30],
      [30, -30],
      [-30, 30],
      [30, 30],
    ].forEach(([rx, ry], idx) => {
      ctx.fillStyle = 'rgba(56, 189, 248, 0.28)';
      ctx.beginPath();
      ctx.arc(rx, ry, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.save();
      ctx.translate(rx, ry);
      ctx.rotate(this.animTime * (idx % 2 === 0 ? 32 : -32));
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(-15, 0);
      ctx.lineTo(15, 0);
      ctx.stroke();
      ctx.restore();
    });

    // Central white/emerald medical pod
    ctx.fillStyle = this.player.hitFlash > 0.25 ? '#fca5a5' : '#f8fafc';
    this.roundRect(ctx, -18, -24, 36, 48, 12);
    ctx.fill();
    ctx.strokeStyle = '#059669';
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.fillStyle = '#dc2626';
    ctx.fillRect(-9, -3, 18, 6);
    ctx.fillRect(-3, -9, 6, 18);

    ctx.restore();
  }

  private drawAtmosphere(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const pal = this.city.palette;
    if (pal.ambientDarkness > 0.01) {
      ctx.fillStyle = `rgba(12, 18, 28, ${pal.ambientDarkness.toFixed(2)})`;
      ctx.fillRect(0, 0, w, h);
    }
    if (this.city.hasSmog && pal.fogTint) {
      ctx.fillStyle = pal.fogTint;
      ctx.fillRect(0, 0, w, h);
    }
    if (this.city.hasRain) {
      ctx.strokeStyle = 'rgba(186, 230, 253, 0.42)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (const r of this.rain) {
        ctx.moveTo(r.x, r.y);
        ctx.lineTo(r.x - r.length * 0.2, r.y + r.length);
      }
      ctx.stroke();
    }
  }

  private roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }
}
