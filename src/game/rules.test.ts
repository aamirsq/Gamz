import test from 'node:test';
import assert from 'node:assert/strict';
import { getHospitalById, getHospitalsForCity, LEVELS, VEHICLE_SPECS } from './config';
import {
  aabbOverlap,
  advancePoliticalClearance,
  canAffordUpgrade,
  chooseYieldDirection,
  computeBpmFromVitals,
  computeCollisionPenalty,
  computeImpactDamage,
  computeLevelReward,
  computeNearMissReward,
  computeStreakMultiplier,
  computeVitalDrain,
  formatTimeSec,
  getDerivedStats,
  getRickshawBehaviorMultiplier,
  getSteeringGrip,
  getTrafficAccidentRate,
  getUpgradeCost,
  isAerialMode,
  isInsideSirenCone,
  isKmcConstructionZone,
  isNearMiss,
  projectPerspectivePoint,
  shouldAllowFancyBus,
  shouldAllowTrafficAccidents,
  shouldShowOrangeTrain,
  shouldShowQuaidPark,
  shouldTriggerPoliticalBlockade,
  toggleCameraView,
} from './rules';
import { UpgradeLevels } from './types';

const baseUpgrades: UpgradeLevels = { engine: 0, siren: 0, suspension: 0, icu: 0 };
const maxedUpgrades: UpgradeLevels = { engine: 5, siren: 5, suspension: 5, icu: 5 };

test('upgrade costs scale linearly and become Infinity at max level', () => {
  assert.equal(getUpgradeCost('engine', 0), 140);
  assert.equal(getUpgradeCost('engine', 2), 360);
  assert.equal(getUpgradeCost('engine', 5), Infinity);
  assert.equal(canAffordUpgrade(140, 'engine', baseUpgrades), true);
  assert.equal(canAffordUpgrade(139, 'engine', baseUpgrades), false);
  assert.equal(canAffordUpgrade(9999, 'engine', maxedUpgrades), false);
});

test('vehicle modes differentiate Edhi Turbo, Helicopter, and Drone cleanly', () => {
  assert.equal(isAerialMode('ambulance_1122'), false);
  assert.equal(isAerialMode('edhi_turbo'), false);
  assert.equal(isAerialMode('helicopter_1122'), true);
  assert.equal(isAerialMode('drone_1122'), true);

  const van = getDerivedStats(baseUpgrades, 'ambulance_1122');
  const edhi = getDerivedStats(baseUpgrades, 'edhi_turbo');
  const drone = getDerivedStats(baseUpgrades, 'drone_1122');
  assert.ok(edhi.topSpeed > van.topSpeed * 1.2);
  assert.ok(edhi.nitroBoostSpeed > van.nitroBoostSpeed * 1.4);
  assert.ok(drone.lateralSpeedMult > van.lateralSpeedMult);
});

test('Karachi KMC construction zones cover 50% of distance', () => {
  assert.equal(isKmcConstructionZone(100, 0), false);
  let activeSamples = 0;
  const total = 240;
  for (let d = 0; d < total; d++) {
    if (isKmcConstructionZone(d, 0.5)) activeSamples++;
  }
  assert.equal(activeSamples, 120);
});

test('hospital directory includes major and minor hospitals with ratings per city', () => {
  assert.ok(getHospitalsForCity('islamabad').length >= 5);
  assert.ok(getHospitalsForCity('lahore').length >= 5);
  assert.ok(getHospitalsForCity('karachi').length >= 6);
  const skmch = getHospitalById('lhr_skmch', 'lahore');
  assert.ok(skmch.rating >= 4.5);
  const patel = getHospitalById('khi_patel', 'karachi');
  assert.equal(patel.tier, 'Minor Trust');
});

test('derived stats improve strictly with upgrades', () => {
  const base = getDerivedStats(baseUpgrades);
  const max = getDerivedStats(maxedUpgrades);
  assert.ok(max.topSpeed > base.topSpeed);
  assert.ok(max.sirenRange > base.sirenRange);
  assert.ok(max.sirenHalfAngleRad > base.sirenHalfAngleRad);
  assert.ok(max.sirenReactionFactor < base.sirenReactionFactor);
  assert.ok(max.damageMitigation > base.damageMitigation);
  assert.ok(max.icuDrainFactor < base.icuDrainFactor);
});

test('ICU upgrade slows passive vital drain and suspension mitigates impacts', () => {
  const baseDrain = computeVitalDrain(2.0, baseUpgrades, 1);
  const icuDrain = computeVitalDrain(2.0, { ...baseUpgrades, icu: 4 }, 1);
  assert.ok(icuDrain < baseDrain);

  const rawBump = computeImpactDamage(14, baseUpgrades, true);
  const suspendedBump = computeImpactDamage(14, { ...baseUpgrades, suspension: 5 }, true);
  assert.ok(suspendedBump < rawBump);
  assert.ok(suspendedBump >= 2);
});

test('siren cone detects vehicles ahead inside arc and ignores rear vehicles', () => {
  assert.equal(isInsideSirenCone(0, 600, 0, 420, 300, 0.45), true);
  assert.equal(isInsideSirenCone(0, 600, 0, 200, 300, 0.45), false);
  assert.equal(isInsideSirenCone(0, 600, 0, 700, 300, 0.45), false);
  assert.equal(isInsideSirenCone(0, 600, 220, 500, 300, 0.45), false);
});

test('collision AABB and near-miss detection behave consistently', () => {
  assert.equal(aabbOverlap(0, 500, 42, 82, 20, 500, 40, 76), true);
  assert.equal(aabbOverlap(0, 500, 42, 82, 60, 500, 40, 76), false);
  assert.equal(isNearMiss(0, 500, 42, 82, 60, 500, 40, 76, 46), true);
  assert.equal(isNearMiss(0, 500, 42, 82, 20, 500, 40, 76, 46), false);
  assert.equal(isNearMiss(0, 500, 42, 82, 160, 500, 40, 76, 46), false);
});

test('streak multiplier, ECG BPM, rewards, traction, and yield behave properly', () => {
  assert.equal(computeStreakMultiplier(0), 1);
  assert.equal(computeStreakMultiplier(3), 2);
  assert.equal(computeStreakMultiplier(12), 5);
  assert.ok(computeNearMissReward(50, 10).cash > computeNearMissReward(50, 1).cash);
  assert.equal(computeBpmFromVitals(0), 0);
  assert.equal(computeBpmFromVitals(100), 72);
  assert.ok(computeBpmFromVitals(15) >= 145);

  const sRun = computeLevelReward({
    levelNumber: 1,
    vitals: 90,
    elapsedSec: 40,
    parTimeSec: 46,
    nearMisses: 6,
    collisions: 0,
  });
  assert.equal(sRun.rating, 'S');
  assert.ok(getSteeringGrip(true, false) < getSteeringGrip(false, true));
  assert.ok(getSteeringGrip(false, true) < getSteeringGrip(false, false));
  assert.equal(chooseYieldDirection(-50, 200), -1);
  assert.equal(formatTimeSec(75), '1:15');
});

test('Sughra Shafi Medical Complex is included in Lahore with Google rating 3.8', () => {
  const lahore = getHospitalsForCity('lahore');
  assert.ok(lahore.length >= 6);
  const sughra = getHospitalById('lhr_sughra', 'lahore');
  assert.equal(sughra.name, 'Sughra Shafi Medical Complex');
  assert.equal(sughra.rating, 3.8);
});

test('10-level campaign includes Karachi drone view and hard political blockades', () => {
  assert.equal(LEVELS.length, 10);
  const khiDrone = LEVELS.find((l) => l.cityId === 'karachi' && l.vehicleMode === 'drone_1122');
  assert.ok(khiDrone);
  const blockadeLevels = LEVELS.filter((l) => l.hasPoliticalBlockade);
  assert.ok(blockadeLevels.length >= 3);
});

test('Quaid Park landmark shows strictly in Karachi drone mode', () => {
  assert.equal(shouldShowQuaidPark('karachi', 'drone_1122'), true);
  assert.equal(shouldShowQuaidPark('karachi', 'ambulance_1122'), false);
  assert.equal(shouldShowQuaidPark('karachi', 'edhi_turbo'), false);
  assert.equal(shouldShowQuaidPark('karachi', 'helicopter_1122'), false);
  assert.equal(shouldShowQuaidPark('islamabad', 'drone_1122'), false);
  assert.equal(shouldShowQuaidPark('lahore', 'drone_1122'), false);
});

test('political blockade triggers near hospital and siren clears it faster', () => {
  assert.equal(shouldTriggerPoliticalBlockade(500, true, false), false);
  assert.equal(shouldTriggerPoliticalBlockade(360, true, false), true);
  assert.equal(shouldTriggerPoliticalBlockade(360, true, true), false);
  assert.equal(shouldTriggerPoliticalBlockade(360, false, false), false);
  assert.equal(shouldTriggerPoliticalBlockade(180, true, false), false);

  const offProgress = advancePoliticalClearance(0, false, 0, 1);
  const onProgress = advancePoliticalClearance(0, true, 0, 1);
  const upgradedProgress = advancePoliticalClearance(0, true, 3, 1);
  assert.ok(onProgress > offProgress * 5);
  assert.ok(upgradedProgress > onProgress);
  assert.equal(advancePoliticalClearance(95, true, 5, 2), 100);
});

test('Orange Line train shows strictly in Lahore and fancy buses strictly in Karachi', () => {
  assert.equal(shouldShowOrangeTrain('lahore'), true);
  assert.equal(shouldShowOrangeTrain('islamabad'), false);
  assert.equal(shouldShowOrangeTrain('karachi'), false);

  assert.equal(shouldAllowFancyBus('karachi'), true);
  assert.equal(shouldAllowFancyBus('lahore'), false);
  assert.equal(shouldAllowFancyBus('islamabad'), false);

  assert.ok(VEHICLE_SPECS.taxi);
  assert.ok(VEHICLE_SPECS.uber);
  assert.equal(VEHICLE_SPECS.taxi.kind, 'taxi');
  assert.equal(VEHICLE_SPECS.uber.kind, 'uber');
});

test('collisions deduct earnings cleanly without dropping cash below zero', () => {
  const major = computeCollisionPenalty(18, 200, false);
  assert.ok(major.cashPenalty >= 25);
  assert.equal(major.nextCash, 200 - major.cashPenalty);

  const minor = computeCollisionPenalty(11, 200, true);
  assert.ok(minor.cashPenalty >= 10 && minor.cashPenalty < major.cashPenalty);
  assert.equal(minor.nextCash, 200 - minor.cashPenalty);

  const broke = computeCollisionPenalty(22, 15, false);
  assert.equal(broke.nextCash, 0);
});

test('Lahore rickshaws behave 50% better than Karachi rickshaws', () => {
  const lhr = getRickshawBehaviorMultiplier('lahore');
  const khi = getRickshawBehaviorMultiplier('karachi');
  assert.equal(lhr.reactionDelayMult, khi.reactionDelayMult * 0.5);
  assert.equal(lhr.stubbornnessMult, khi.stubbornnessMult * 0.5);
  assert.equal(lhr.pullSpeedMult, khi.pullSpeedMult * 1.5);
  assert.equal(lhr.cutIntervalMult, khi.cutIntervalMult * 1.5);
  assert.equal(lhr.weaveAmpMult, khi.weaveAmpMult * 0.5);
});

test('traffic accidents only trigger in later levels and scale upward', () => {
  assert.equal(shouldAllowTrafficAccidents(1), false);
  assert.equal(shouldAllowTrafficAccidents(3), false);
  assert.equal(shouldAllowTrafficAccidents(4), true);
  assert.equal(shouldAllowTrafficAccidents(10), true);
  assert.equal(getTrafficAccidentRate(2), 0);
  assert.ok(getTrafficAccidentRate(10) > getTrafficAccidentRate(4));
});

test('toggleCameraView alternates cleanly between gta6 and topdown', () => {
  assert.equal(toggleCameraView('gta6'), 'topdown');
  assert.equal(toggleCameraView('topdown'), 'gta6');
});

test('projectPerspectivePoint maps bumper to bottom, shrinks toward horizon, and clips behind/far', () => {
  const base = {
    camX: 0,
    viewDepthPx: 820,
    vanishX: 640,
    horizonY: 240,
    groundBottomY: 700,
    roadBottomHalfW: 360,
    worldRoadHalfW: 180,
  };

  const near = projectPerspectivePoint({ ...base, worldX: 90, distAheadPx: 0 });
  const mid = projectPerspectivePoint({ ...base, worldX: 90, distAheadPx: 260 });
  const far = projectPerspectivePoint({ ...base, worldX: 90, distAheadPx: 820 });
  const behind = projectPerspectivePoint({ ...base, worldX: 0, distAheadPx: -240 });
  const beyond = projectPerspectivePoint({ ...base, worldX: 0, distAheadPx: 1100 });

  assert.equal(near.visible, true);
  assert.ok(Math.abs(near.scale - 1) < 0.001);
  assert.ok(Math.abs(near.y - 700) < 0.5);
  assert.ok(Math.abs(near.x - (640 + 180)) < 0.5);

  assert.equal(mid.visible, true);
  assert.ok(mid.scale < near.scale && mid.scale > far.scale);
  assert.ok(mid.y < near.y && mid.y > far.y);

  assert.equal(far.visible, true);
  assert.ok(far.scale < 0.05);
  assert.ok(Math.abs(far.y - 240) < 10);

  assert.equal(behind.visible, false);
  assert.equal(beyond.visible, false);
});
