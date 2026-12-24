import test from 'node:test';
import assert from 'node:assert/strict';
import { getHospitalById, getHospitalsForCity } from './config';
import {
  aabbOverlap,
  canAffordUpgrade,
  chooseYieldDirection,
  computeBpmFromVitals,
  computeImpactDamage,
  computeLevelReward,
  computeNearMissReward,
  computeStreakMultiplier,
  computeVitalDrain,
  formatTimeSec,
  getDerivedStats,
  getSteeringGrip,
  getUpgradeCost,
  isAerialMode,
  isInsideSirenCone,
  isKmcConstructionZone,
  isNearMiss,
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
