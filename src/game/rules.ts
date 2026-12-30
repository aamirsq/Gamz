import { BASE_ACCEL, BASE_TOP_SPEED, UPGRADES } from './config';
import { CameraView, CityId, LevelRewardBreakdown, UpgradeId, UpgradeLevels, VehicleMode } from './types';

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function isAerialMode(mode: VehicleMode): boolean {
  return mode === 'helicopter_1122' || mode === 'drone_1122';
}

export function shouldShowQuaidPark(cityId: CityId, mode: VehicleMode): boolean {
  return cityId === 'karachi' && mode === 'drone_1122';
}

export function shouldShowOrangeTrain(cityId: CityId): boolean {
  return cityId === 'lahore';
}

export function shouldAllowFancyBus(cityId: CityId): boolean {
  return cityId === 'karachi';
}

export function getRickshawBehaviorMultiplier(cityId: CityId): {
  reactionDelayMult: number;
  stubbornnessMult: number;
  pullSpeedMult: number;
  cutIntervalMult: number;
  weaveAmpMult: number;
} {
  if (cityId === 'lahore') {
    // Lahore rickshaws behave 50% better than Karachi rickshaws
    return {
      reactionDelayMult: 0.5,
      stubbornnessMult: 0.5,
      pullSpeedMult: 1.5,
      cutIntervalMult: 1.5,
      weaveAmpMult: 0.5,
    };
  }
  if (cityId === 'islamabad') {
    return {
      reactionDelayMult: 0.45,
      stubbornnessMult: 0.4,
      pullSpeedMult: 1.6,
      cutIntervalMult: 1.8,
      weaveAmpMult: 0.4,
    };
  }
  // Karachi baseline (most chaotic)
  return {
    reactionDelayMult: 1.0,
    stubbornnessMult: 1.0,
    pullSpeedMult: 1.0,
    cutIntervalMult: 1.0,
    weaveAmpMult: 1.0,
  };
}

export function shouldAllowTrafficAccidents(levelNumber: number): boolean {
  return levelNumber >= 4;
}

export function getTrafficAccidentRate(levelNumber: number): number {
  if (!shouldAllowTrafficAccidents(levelNumber)) return 0;
  return clamp(0.06 + (levelNumber - 4) * 0.025, 0.06, 0.2);
}

export function computeCollisionPenalty(
  rawDamage: number,
  currentCash: number,
  isHazardBump: boolean
): { cashPenalty: number; nextCash: number } {
  const base = isHazardBump ? Math.round(rawDamage * 1.4) : Math.round(rawDamage * 3.0);
  const cashPenalty = Math.max(isHazardBump ? 10 : 25, Math.min(85, base));
  const safeCurrent = Math.max(0, Math.round(currentCash));
  const deducted = Math.min(safeCurrent, cashPenalty);
  return {
    cashPenalty: deducted > 0 ? deducted : cashPenalty,
    nextCash: Math.max(0, safeCurrent - cashPenalty),
  };
}

export function shouldTriggerPoliticalBlockade(
  remainingMeters: number,
  hasBlockade: boolean,
  alreadyTriggered: boolean
): boolean {
  return hasBlockade && !alreadyTriggered && remainingMeters <= 440 && remainingMeters >= 240;
}

export function advancePoliticalClearance(
  current: number,
  sirenOn: boolean,
  sirenLevel: number,
  dt: number
): number {
  const rate = sirenOn ? 24 + Math.max(0, sirenLevel) * 6 : 2.5;
  return clamp(current + rate * Math.max(0, dt), 0, 100);
}

export function getVehicleModeStats(mode: VehicleMode) {
  switch (mode) {
    case 'edhi_turbo':
      return {
        topSpeedMult: 1.28, // Fast & Furious style Edhi 115
        accelMult: 1.45,
        nitroMult: 1.55,
        lateralSpeedMult: 1.24,
        nitroRechargeMult: 1.5,
      };
    case 'helicopter_1122':
      return {
        topSpeedMult: 1.2,
        accelMult: 1.25,
        nitroMult: 1.25,
        lateralSpeedMult: 1.15,
        nitroRechargeMult: 1.2,
      };
    case 'drone_1122':
      return {
        topSpeedMult: 1.32,
        accelMult: 1.65,
        nitroMult: 1.35,
        lateralSpeedMult: 1.45,
        nitroRechargeMult: 1.35,
      };
    default:
      return {
        topSpeedMult: 1.0,
        accelMult: 1.0,
        nitroMult: 1.0,
        lateralSpeedMult: 1.0,
        nitroRechargeMult: 1.0,
      };
  }
}

export function isKmcConstructionZone(distanceMeters: number, kmcCoverage: number): boolean {
  if (kmcCoverage <= 0) return false;
  // Deterministic 240m road cycle: e.g. 50% coverage => 120m construction / 120m open
  const cycle = 240;
  const pos = ((distanceMeters % cycle) + cycle) % cycle;
  return pos >= 60 && pos < 60 + cycle * kmcCoverage;
}

export function getUpgradeCost(id: UpgradeId, currentLevel: number): number {
  const def = UPGRADES.find((u) => u.id === id);
  if (!def || currentLevel >= def.maxLevel) return Infinity;
  return def.baseCost + currentLevel * def.costStep;
}

export function getDerivedStats(upgrades: UpgradeLevels, mode: VehicleMode = 'ambulance_1122') {
  const m = getVehicleModeStats(mode);
  const topSpeed = (BASE_TOP_SPEED + upgrades.engine * 42) * m.topSpeedMult;
  const accel = (BASE_ACCEL + upgrades.engine * 55) * m.accelMult;
  const nitroBoostSpeed = (165 + upgrades.engine * 22) * m.nitroMult;
  const nitroRechargePerSec = (9.5 + upgrades.engine * 2.2) * m.nitroRechargeMult;

  const sirenRange = 290 + upgrades.siren * 52;
  const sirenHalfAngleRad = (24 + upgrades.siren * 4.5) * (Math.PI / 180);
  const sirenReactionFactor = Math.max(0.28, 1 - upgrades.siren * 0.15);

  const damageMitigation = Math.min(0.62, upgrades.suspension * 0.11);
  const icuDrainFactor = Math.max(0.45, 1 - upgrades.icu * 0.11);

  return {
    topSpeed,
    accel,
    nitroBoostSpeed,
    nitroRechargePerSec,
    sirenRange,
    sirenHalfAngleRad,
    sirenReactionFactor,
    damageMitigation,
    icuDrainFactor,
    lateralSpeedMult: m.lateralSpeedMult,
  };
}

export function computeVitalDrain(baseDrainPerSec: number, upgrades: UpgradeLevels, dt: number): number {
  const { icuDrainFactor } = getDerivedStats(upgrades);
  return Math.max(0, baseDrainPerSec * icuDrainFactor * dt);
}

export function computeImpactDamage(
  rawDamage: number,
  upgrades: UpgradeLevels,
  isHazardBump: boolean
): number {
  const { damageMitigation } = getDerivedStats(upgrades);
  const mult = isHazardBump ? 1 - Math.min(0.75, damageMitigation * 1.2) : 1 - damageMitigation;
  return Math.max(2, Math.round(rawDamage * mult));
}

export function isInsideSirenCone(
  playerX: number,
  playerY: number,
  targetX: number,
  targetY: number,
  range: number,
  halfAngleRad: number
): boolean {
  const dy = playerY - targetY;
  if (dy <= 10 || dy > range) return false;
  const dx = Math.abs(targetX - playerX);
  const maxDx = Math.tan(halfAngleRad) * dy + 28;
  return dx <= maxDx;
}

export function aabbOverlap(
  ax: number,
  ay: number,
  aw: number,
  ah: number,
  bx: number,
  by: number,
  bw: number,
  bh: number
): boolean {
  return Math.abs(ax - bx) * 2 < aw + bw && Math.abs(ay - by) * 2 < ah + bh;
}

export function isNearMiss(
  playerX: number,
  playerY: number,
  playerW: number,
  playerH: number,
  targetX: number,
  targetY: number,
  targetW: number,
  targetH: number,
  padding = 46
): boolean {
  if (aabbOverlap(playerX, playerY, playerW, playerH, targetX, targetY, targetW, targetH)) {
    return false;
  }
  const horizGap = Math.abs(playerX - targetX) - (playerW + targetW) / 2;
  const vertOverlap = Math.abs(playerY - targetY) < (playerH + targetH) / 2 - 4;
  return vertOverlap && horizGap >= 0 && horizGap <= padding;
}

export function computeStreakMultiplier(streak: number): number {
  if (streak >= 10) return 5;
  if (streak >= 7) return 4;
  if (streak >= 4) return 3;
  if (streak >= 2) return 2;
  return 1;
}

export function computeNearMissReward(baseBonus: number, streak: number): {
  cash: number;
  score: number;
  multiplier: number;
} {
  const multiplier = computeStreakMultiplier(streak);
  return {
    cash: Math.round(baseBonus * (1 + (multiplier - 1) * 0.25)),
    score: baseBonus * 2 * multiplier,
    multiplier,
  };
}

export function computeBpmFromVitals(vitals: number): number {
  const v = clamp(vitals, 0, 100);
  if (v <= 0) return 0;
  if (v < 30) {
    return Math.round(178 - (v / 30) * 46);
  }
  return Math.round(132 - ((v - 30) / 70) * 60);
}

export function computeSpeedKmh(speedPx: number): number {
  return Math.max(0, Math.round(speedPx * 0.235));
}

export function computeLevelReward(params: {
  levelNumber: number;
  vitals: number;
  elapsedSec: number;
  parTimeSec: number;
  nearMisses: number;
  collisions: number;
}): LevelRewardBreakdown {
  const v = clamp(params.vitals, 0, 100);
  const basePay = 110 + params.levelNumber * 35;
  const vitalsBonus = Math.round(v * 2.2);
  const timeDelta = params.parTimeSec - params.elapsedSec;
  const speedBonus = timeDelta > 0 ? Math.round(timeDelta * 4.5) : 0;
  const nearMissBonus = params.nearMisses * 15;
  const totalEarned = basePay + vitalsBonus + speedBonus + nearMissBonus;

  let rating: 'S' | 'A' | 'B' | 'C' = 'C';
  if (v >= 80 && params.collisions === 0 && timeDelta >= -2) {
    rating = 'S';
  } else if (v >= 60 && params.collisions <= 2) {
    rating = 'A';
  } else if (v >= 35) {
    rating = 'B';
  }

  return {
    basePay,
    vitalsBonus,
    speedBonus,
    nearMissBonus,
    totalEarned,
    rating,
  };
}

export function getSteeringGrip(inPuddle: boolean, inDirt = false): number {
  if (inPuddle) return 0.36;
  if (inDirt) return 0.68;
  return 1.0;
}

export function chooseYieldDirection(vehicleX: number, roadHalfWidth: number): -1 | 1 {
  void roadHalfWidth;
  if (vehicleX < -10) return -1;
  if (vehicleX > 10) return 1;
  return vehicleX <= 0 ? -1 : 1;
}

export function canAffordUpgrade(cash: number, id: UpgradeId, upgrades: UpgradeLevels): boolean {
  const cost = getUpgradeCost(id, upgrades[id]);
  return Number.isFinite(cost) && cash >= cost;
}

export function formatTimeSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r.toString().padStart(2, '0')}`;
}

export function toggleCameraView(current: CameraView): CameraView {
  return current === 'gta6' ? 'topdown' : 'gta6';
}

export interface PerspectiveParams {
  worldX: number;
  distAheadPx: number;
  camX: number;
  viewDepthPx: number;
  vanishX: number;
  horizonY: number;
  groundBottomY: number;
  roadBottomHalfW: number;
  worldRoadHalfW: number;
  k?: number;
}

export interface ProjectedPoint {
  x: number;
  y: number;
  scale: number;
  visible: boolean;
}

/**
 * Projects simulation road coordinates (worldX relative to road center,
 * distAheadPx >= 0 ahead of the player bumper) onto a 2.5D chase-cam screen.
 * Scale maps nonlinearly from 1.0 at groundBottomY down to 0.0 at horizonY.
 */
export function projectPerspectivePoint(p: PerspectiveParams): ProjectedPoint {
  const k = p.k ?? 4.6;
  const viewDepth = Math.max(1, p.viewDepthPx);
  const worldHalf = Math.max(1, p.worldRoadHalfW);

  if (p.distAheadPx < -160 || p.distAheadPx > viewDepth * 1.15) {
    return { x: p.vanishX, y: p.horizonY, scale: 0, visible: false };
  }

  const t = p.distAheadPx / viewDepth;
  const rawInv = 1 / Math.max(0.18, 1 + t * k);
  const horizonInv = 1 / (1 + k);
  const scale = Math.max(0.01, (rawInv - horizonInv) / (1 - horizonInv));
  const clampedScale = Math.min(1.55, scale);

  const y = p.horizonY + (p.groundBottomY - p.horizonY) * clampedScale;
  const relX = (p.worldX - p.camX) / worldHalf;
  const x = p.vanishX + relX * p.roadBottomHalfW * clampedScale;

  return {
    x,
    y,
    scale: clampedScale,
    visible: p.distAheadPx >= -140 && p.distAheadPx <= viewDepth,
  };
}
