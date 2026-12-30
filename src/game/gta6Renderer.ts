import { PIXELS_PER_METER } from './config';
import {
  clamp,
  isAerialMode,
  projectPerspectivePoint,
  shouldShowOrangeTrain,
  shouldShowQuaidPark,
} from './rules';
import {
  CityConfig,
  GamePhase,
  HospitalInfo,
  PlayerState,
  RoadHazard,
  TrafficVehicle,
  VehicleMode,
} from './types';

export interface Gta6RainDrop {
  x: number;
  y: number;
  speed: number;
  length: number;
}

export interface Gta6Popup {
  active: boolean;
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

export interface Gta6RenderState {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  phase: GamePhase;
  city: CityConfig;
  vehicleMode: VehicleMode;
  hospital: HospitalInfo;
  player: PlayerState;
  vehicles: TrafficVehicle[];
  hazards: RoadHazard[];
  scrollY: number;
  animTime: number;
  trauma: number;
  distancePx: number;
  targetDistanceMeters: number;
  worldRoadHalfW: number;
  worldRoadW: number;
  lanes: number;
  inKmcZone: boolean;
  politicalActive: boolean;
  politicalClearedExitTimer: number;
  politicalClearProgress: number;
  politicalBarricadeY: number;
  rain: Gta6RainDrop[];
  popups: Gta6Popup[];
}

interface Gta6Camera {
  horizonY: number;
  groundBottomY: number;
  vanishX: number;
  roadBottomHalfW: number;
  worldRoadHalfW: number;
  camX: number;
  viewDepthPx: number;
}

export function getGta6RoadBottomHalfW(width: number, worldRoadW: number): number {
  return Math.min(width * 0.48, Math.max(200, worldRoadW * 1.18));
}

function makeCamera(s: Gta6RenderState): Gta6Camera {
  const aerial = isAerialMode(s.vehicleMode);
  const horizonY = Math.round(s.height * (aerial ? 0.27 : 0.34));
  const titleShift = s.phase === 'title' && s.width >= 1024 ? Math.round(s.width * 0.64) : s.width / 2;
  const vanishX = titleShift - s.player.x * 0.14;
  return {
    horizonY,
    groundBottomY: s.height,
    vanishX,
    roadBottomHalfW: getGta6RoadBottomHalfW(s.width, s.worldRoadW),
    worldRoadHalfW: s.worldRoadHalfW,
    camX: s.player.x * 0.44,
    viewDepthPx: aerial ? 1020 : 840,
  };
}

function proj(cam: Gta6Camera, worldX: number, distAheadPx: number) {
  return projectPerspectivePoint({
    worldX,
    distAheadPx,
    camX: cam.camX,
    viewDepthPx: cam.viewDepthPx,
    vanishX: cam.vanishX,
    horizonY: cam.horizonY,
    groundBottomY: cam.groundBottomY,
    roadBottomHalfW: cam.roadBottomHalfW,
    worldRoadHalfW: cam.worldRoadHalfW,
  });
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  if (radius <= 0) {
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.closePath();
    return;
  }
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

export function renderGta6Scene(s: Gta6RenderState): void {
  const { ctx, width: w, height: h, city, animTime, player } = s;
  const aerial = isAerialMode(s.vehicleMode);
  const cam = makeCamera(s);

  ctx.save();

  // Screen shake + subtle GTA 6 chase-cam lateral banking roll
  const shakeX = s.trauma > 0.01 ? (Math.random() - 0.5) * s.trauma * s.trauma * 24 : 0;
  const shakeY = s.trauma > 0.01 ? (Math.random() - 0.5) * s.trauma * s.trauma * 24 : 0;
  const roll = s.phase === 'playing' ? clamp(-player.vx / 2600, -0.042, 0.042) : 0;
  ctx.translate(w / 2 + shakeX, h / 2 + shakeY);
  if (Math.abs(roll) > 0.0005) ctx.rotate(roll);
  ctx.translate(-w / 2, -h / 2);

  // Overdraw safety padding so camera roll never exposes canvas edges
  const pad = 48;

  // 1. Sky, Sun, Clouds & City Skyline Silhouette
  drawSkyAndHorizon(ctx, w, h, pad, cam, city, animTime);

  // 2. Karachi Drone-Only Landmark: Mazar-e-Quaid / Quaid Park silhouette on right horizon
  if (shouldShowQuaidPark(city.id, s.vehicleMode)) {
    drawQuaidParkHorizon(ctx, cam, animTime);
  }

  // 3. Ground Plane & Perspective Highway
  drawGroundAndRoad(ctx, w, h, pad, cam, s);

  // 4. Scrolling 3D-feel Buildings, Trees & Streetlamps along shoulders
  drawRoadsideScenery(ctx, cam, s);

  // 5. Lahore-Only Elevated Orange Line Metro Viaduct & Passing Train
  if (shouldShowOrangeTrain(city.id)) {
    drawOrangeLineViaduct(ctx, cam, s);
  }

  // 6. Active Siren Ground Light Wash ahead of player bumper
  if (!aerial && player.sirenOn && s.phase === 'playing') {
    drawSirenLightWash(ctx, cam, s);
  }

  // 7. Off-Highway Hospital Exit Sign & Left-Side Civic Complex ([H] Hospital + Police + Fire)
  const remainingPx = s.targetDistanceMeters * PIXELS_PER_METER - s.distancePx;
  const remainingMeters = remainingPx / PIXELS_PER_METER;
  const exitSignPx = remainingPx - 140 * PIXELS_PER_METER;
  if (s.phase !== 'title' && remainingPx > -100 && remainingPx < cam.viewDepthPx) {
    drawHospitalComplexPerspective(ctx, cam, s, remainingPx, remainingMeters);
  }
  if (s.phase !== 'title' && exitSignPx > -40 && exitSignPx < cam.viewDepthPx) {
    drawExitGantryPerspective(ctx, cam, s, exitSignPx);
  }

  // 8. Depth-sorted Ground Hazards, Traffic Vehicles & Political Blockade (far -> near)
  type DrawItem = { dist: number; draw: () => void };
  const items: DrawItem[] = [];

  for (const hz of s.hazards) {
    if (hz.kind === 'aerial_crane') continue;
    const dist = player.y - hz.y;
    if (dist < -120 || dist > cam.viewDepthPx) continue;
    items.push({
      dist,
      draw: () => drawHazardPerspective(ctx, cam, hz, dist, animTime, city.id),
    });
  }

  if (s.politicalActive || s.politicalClearedExitTimer > 0) {
    const bDist = player.y - s.politicalBarricadeY;
    if (bDist > -60 && bDist < cam.viewDepthPx) {
      items.push({
        dist: bDist,
        draw: () => drawPoliticalBlockadePerspective(ctx, cam, s, bDist),
      });
    }
  }

  for (const v of s.vehicles) {
    const dist = player.y - v.y;
    if (dist < -90 || dist > cam.viewDepthPx) continue;
    items.push({
      dist,
      draw: () => drawTrafficPerspective(ctx, cam, v, dist, animTime, city.id, aerial),
    });
  }

  items.sort((a, b) => b.dist - a.dist);
  for (const item of items) item.draw();

  // 9. High-altitude aerial cranes (when flying Helicopter / Drone)
  if (aerial) {
    for (const hz of s.hazards) {
      if (hz.kind !== 'aerial_crane') continue;
      const dist = player.y - hz.y;
      if (dist < -40 || dist > cam.viewDepthPx) continue;
      drawAerialCranePerspective(ctx, cam, hz, dist, animTime);
    }
  }

  // 10. Fast & Furious / Nitro Speed Lines
  if (
    s.phase === 'playing' &&
    (player.nitroActive || (s.vehicleMode === 'edhi_turbo' && player.speed > 560))
  ) {
    drawSpeedLines(ctx, w, h, cam.horizonY, animTime, s.vehicleMode === 'edhi_turbo');
  }

  // 11. Rear-3/4 Chase-Cam Player Vehicle
  drawPlayerChaseVehicle(ctx, cam, s);

  // 12. Karachi Monsoon Rain / Lahore Smog Haze / Subtle Dusk Tint
  drawGta6Atmosphere(ctx, w, h, pad, cam, s);

  ctx.restore();

  // 13. Crisp Screen-Space Floating Popups (anchored near player center in GTA 6 view)
  if (s.popups.some((p) => p.active)) {
    ctx.save();
    ctx.font = '800 21px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    const anchorX = w / 2 + clamp(player.x / Math.max(1, s.worldRoadHalfW), -1, 1) * cam.roadBottomHalfW * 0.42;
    const anchorY = h * 0.52;
    for (const f of s.popups) {
      if (!f.active) continue;
      const t = f.life / f.maxLife;
      ctx.globalAlpha = Math.max(0, 1 - t);
      const px = anchorX + (f.x - w / 2) * 0.16;
      const py = anchorY - t * 66;
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(0,0,0,0.88)';
      ctx.strokeText(f.text, px, py);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, px, py);
    }
    ctx.restore();
  }

  // 14. Critical Vitals Red Vignette
  if (s.phase === 'playing' && player.vitals < 30) {
    const pulse = 0.14 + Math.abs(Math.sin(animTime * 6)) * 0.22;
    const vg = ctx.createRadialGradient(
      w / 2,
      h / 2,
      Math.min(w, h) * 0.25,
      w / 2,
      h / 2,
      Math.max(w, h) * 0.72
    );
    vg.addColorStop(0, 'rgba(220, 38, 38, 0)');
    vg.addColorStop(1, `rgba(220, 38, 38, ${pulse.toFixed(3)})`);
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, w, h);
  }
}

function drawSkyAndHorizon(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  pad: number,
  cam: Gta6Camera,
  city: CityConfig,
  animTime: number
): void {
  const skyGrad = ctx.createLinearGradient(0, -pad, 0, cam.horizonY + 8);
  let sunColor = '#fde68a';
  let sunGlow = 'rgba(251, 146, 60, 0.45)';
  let ridgeBack = '#1e293b';
  let ridgeFront = '#0f172a';
  let neonTint = '#34d399';

  if (city.id === 'karachi') {
    // Iconic GTA 6 Vice City / Leonida neon-dusk twilight
    skyGrad.addColorStop(0, '#0f1035');
    skyGrad.addColorStop(0.36, '#4c1d95');
    skyGrad.addColorStop(0.7, '#db2777');
    skyGrad.addColorStop(0.9, '#fb7185');
    skyGrad.addColorStop(1, '#fdba74');
    sunColor = '#fef08a';
    sunGlow = 'rgba(244, 114, 182, 0.55)';
    ridgeBack = '#2e1065';
    ridgeFront = '#1e1b4b';
    neonTint = '#22d3ee';
  } else if (city.id === 'lahore') {
    // Warm golden-magenta sunset with subtle urban glow
    skyGrad.addColorStop(0, '#1e1b4b');
    skyGrad.addColorStop(0.42, '#7c2d12');
    skyGrad.addColorStop(0.75, '#ea580c');
    skyGrad.addColorStop(1, '#fcd34d');
    sunColor = '#fef3c7';
    sunGlow = 'rgba(251, 146, 60, 0.5)';
    ridgeBack = '#431407';
    ridgeFront = '#27121b';
    neonTint = '#fb923c';
  } else {
    // Islamabad golden-hour turquoise-to-amber sky + Margalla Hills
    skyGrad.addColorStop(0, '#0c4a6e');
    skyGrad.addColorStop(0.42, '#0284c7');
    skyGrad.addColorStop(0.78, '#f59e0b');
    skyGrad.addColorStop(1, '#fde68a');
    sunColor = '#fffbeb';
    sunGlow = 'rgba(251, 191, 36, 0.42)';
    ridgeBack = '#1e3a5f';
    ridgeFront = '#064e3b';
    neonTint = '#34d399';
  }

  ctx.fillStyle = skyGrad;
  ctx.fillRect(-pad, -pad, w + pad * 2, cam.horizonY + pad + 16);

  // Subtle Vice City sunset bands across sun disc
  const sunX = clamp(cam.vanishX + (city.id === 'islamabad' ? -w * 0.14 : w * 0.08), 80, w - 80);
  const sunY = cam.horizonY - Math.min(72, h * 0.08);
  const sunR = Math.min(76, Math.max(42, h * 0.085));

  const glow = ctx.createRadialGradient(sunX, sunY, sunR * 0.2, sunX, sunY, sunR * 2.7);
  glow.addColorStop(0, sunGlow);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(sunX, sunY, sunR * 2.7, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2);
  ctx.clip();
  const discGrad = ctx.createLinearGradient(0, sunY - sunR, 0, sunY + sunR);
  discGrad.addColorStop(0, sunColor);
  discGrad.addColorStop(1, city.id === 'karachi' ? '#f43f5e' : '#f97316');
  ctx.fillStyle = discGrad;
  ctx.fillRect(sunX - sunR, sunY - sunR, sunR * 2, sunR * 2);
  // Stylized retro sunset horizontal slice lines near bottom of sun
  ctx.fillStyle = city.id === 'karachi' ? 'rgba(219, 39, 119, 0.55)' : 'rgba(234, 88, 12, 0.28)';
  for (let i = 0; i < 4; i++) {
    const sy = sunY + sunR * (0.28 + i * 0.17);
    ctx.fillRect(sunX - sunR, sy, sunR * 2, 2.5 + i * 1.1);
  }
  ctx.restore();

  // Drifting stylized dusk clouds
  ctx.fillStyle =
    city.id === 'karachi'
      ? 'rgba(251, 113, 133, 0.18)'
      : 'rgba(255, 251, 235, 0.2)';
  for (let i = 0; i < 5; i++) {
    const cx = (((i * 290 + animTime * (6 + i * 1.5)) % (w + 340)) - 170);
    const cy = 28 + (i % 3) * (cam.horizonY * 0.22);
    roundRect(ctx, cx, cy, 140 + (i % 2) * 56, 14, 7);
    ctx.fill();
  }

  // Far mountain ridge (Margalla Hills for Islamabad, distant urban mist ridge for LHR/KHI)
  ctx.fillStyle = ridgeBack;
  ctx.beginPath();
  ctx.moveTo(-pad, cam.horizonY + 2);
  const steps = 16;
  for (let i = 0; i <= steps; i++) {
    const x = -pad + ((w + pad * 2) * i) / steps;
    const peak =
      city.id === 'islamabad'
        ? Math.sin(i * 0.85) * 44 + Math.cos(i * 1.9) * 24 + 54
        : Math.sin(i * 1.1) * 14 + 22;
    ctx.lineTo(x, cam.horizonY - Math.max(8, peak));
  }
  ctx.lineTo(w + pad, cam.horizonY + 2);
  ctx.closePath();
  ctx.fill();

  // Distant city skyline silhouettes + twinkling window lights
  ctx.fillStyle = ridgeFront;
  const bCount = Math.max(22, Math.floor(w / 52));
  const bwBase = (w + pad * 2) / bCount;
  for (let i = 0; i < bCount; i++) {
    const seed = (i * 73 + (city.id === 'karachi' ? 19 : city.id === 'lahore' ? 41 : 7)) % 100;
    const bh = 16 + (seed / 100) * (city.id === 'islamabad' ? 52 : city.id === 'karachi' ? 76 : 62);
    const bx = -pad + i * bwBase;
    const bw = bwBase * 0.86;
    ctx.fillRect(bx, cam.horizonY - bh, bw, bh + 4);

    // Subtle skyline rooftop beacon / lit windows
    if (seed % 3 === 0) {
      ctx.fillStyle = seed % 2 === 0 ? neonTint : '#fde68a';
      ctx.fillRect(bx + 4, cam.horizonY - bh + 5, Math.max(3, bw - 10), 2);
      ctx.fillStyle = ridgeFront;
    }
  }

  // Islamabad subtle Faisal Mosque silhouette hint near center-left horizon
  if (city.id === 'islamabad') {
    const mx = Math.round(w * 0.24);
    ctx.fillStyle = '#f8fafc';
    ctx.globalAlpha = 0.72;
    ctx.beginPath();
    ctx.moveTo(mx - 26, cam.horizonY);
    ctx.lineTo(mx, cam.horizonY - 34);
    ctx.lineTo(mx + 26, cam.horizonY);
    ctx.closePath();
    ctx.fill();
    // Minarets
    ctx.fillRect(mx - 31, cam.horizonY - 46, 3, 46);
    ctx.fillRect(mx + 28, cam.horizonY - 46, 3, 46);
    ctx.globalAlpha = 1;
  }
}

function drawQuaidParkHorizon(
  ctx: CanvasRenderingContext2D,
  cam: Gta6Camera,
  animTime: number
): void {
  const lx = cam.vanishX + cam.roadBottomHalfW * 0.56;
  const ly = cam.horizonY;
  ctx.save();
  // Soft emerald garden plinth
  ctx.fillStyle = '#065f46';
  ctx.beginPath();
  ctx.ellipse(lx, ly + 4, 88, 14, 0, Math.PI, Math.PI * 2);
  ctx.fill();
  // White marble terraced podium
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(lx - 48, ly - 10, 96, 12);
  // Iconic square mausoleum body
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(lx - 30, ly - 44, 60, 35);
  // Recessed dark arch
  ctx.fillStyle = '#1e293b';
  roundRect(ctx, lx - 10, ly - 32, 20, 23, 8);
  ctx.fill();
  // White marble dome + golden finial
  ctx.fillStyle = '#f1f5f9';
  ctx.beginPath();
  ctx.arc(lx, ly - 44, 22, Math.PI, 0);
  ctx.fill();
  ctx.fillStyle = '#fbbf24';
  ctx.fillRect(lx - 1.5, ly - 76, 3, 12);
  // Soft spotlight sweep
  ctx.globalAlpha = 0.2 + Math.sin(animTime * 1.4) * 0.08;
  ctx.fillStyle = '#fef08a';
  ctx.beginPath();
  ctx.moveTo(lx - 42, ly);
  ctx.lineTo(lx - 6, ly - 78);
  ctx.lineTo(lx + 12, ly - 78);
  ctx.lineTo(lx + 42, ly);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.font = '700 10px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#a7f3d0';
  ctx.fillText('QUAID PARK', lx, ly - 80);
  ctx.restore();
}

function drawGroundAndRoad(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  pad: number,
  cam: Gta6Camera,
  s: Gta6RenderState
): void {
  const { city, scrollY } = s;
  const pal = city.palette;

  // Ground shoulder fill outside highway
  const groundGrad = ctx.createLinearGradient(0, cam.horizonY, 0, h + pad);
  if (city.id === 'karachi') {
    groundGrad.addColorStop(0, '#312e81');
    groundGrad.addColorStop(0.28, '#44403c');
    groundGrad.addColorStop(1, '#292524');
  } else if (city.id === 'lahore') {
    groundGrad.addColorStop(0, '#1e3a2f');
    groundGrad.addColorStop(0.35, '#14532d');
    groundGrad.addColorStop(1, '#052e16');
  } else {
    groundGrad.addColorStop(0, '#0f5132');
    groundGrad.addColorStop(0.4, '#15803d');
    groundGrad.addColorStop(1, '#14532d');
  }
  ctx.fillStyle = groundGrad;
  ctx.fillRect(-pad, cam.horizonY, w + pad * 2, h - cam.horizonY + pad);

  // Subtle horizontal perspective depth bands (instant OutRun / GTA 6 sense of speed!)
  const bandStep = 64;
  const offset = scrollY % (bandStep * 2);
  for (let d = cam.viewDepthPx; d >= -40; d -= bandStep) {
    const dFar = d + offset;
    const dNear = dFar - bandStep * 0.5;
    if (dNear > cam.viewDepthPx || dFar < -40) continue;

    const pFarL = proj(cam, -s.worldRoadHalfW, dFar);
    const pFarR = proj(cam, s.worldRoadHalfW, dFar);
    const pNearL = proj(cam, -s.worldRoadHalfW, Math.max(-40, dNear));
    const pNearR = proj(cam, s.worldRoadHalfW, Math.max(-40, dNear));

    // Shoulder subtle alternation
    const idx = Math.floor((scrollY + dFar) / bandStep);
    const isAlt = (idx & 1) === 0;
    if (isAlt) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.035)';
      ctx.fillRect(-pad, pFarL.y, w + pad * 2, Math.max(1, pNearL.y - pFarL.y));
    }

    // Highway asphalt trapezoid band
    const asphaltColor = s.inKmcZone
      ? isAlt
        ? '#574c3f'
        : '#4b4136'
      : isAlt
        ? pal.asphalt
        : pal.asphaltAlt;
    ctx.fillStyle = asphaltColor;
    ctx.beginPath();
    ctx.moveTo(pFarL.x, pFarL.y);
    ctx.lineTo(pFarR.x, pFarR.y);
    ctx.lineTo(pNearR.x, pNearR.y + 1);
    ctx.lineTo(pNearL.x, pNearL.y + 1);
    ctx.closePath();
    ctx.fill();

    // Painted curb strips on both edges
    const curbColor = isAlt ? pal.curbA : pal.curbB;
    const cFarW = Math.max(2, 12 * pFarL.scale);
    const cNearW = Math.max(2, 12 * pNearL.scale);
    ctx.fillStyle = curbColor;
    ctx.beginPath();
    ctx.moveTo(pFarL.x - cFarW, pFarL.y);
    ctx.lineTo(pFarL.x, pFarL.y);
    ctx.lineTo(pNearL.x, pNearL.y + 1);
    ctx.lineTo(pNearL.x - cNearW, pNearL.y + 1);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(pFarR.x, pFarR.y);
    ctx.lineTo(pFarR.x + cFarW, pFarR.y);
    ctx.lineTo(pNearR.x + cNearW, pNearR.y + 1);
    ctx.lineTo(pNearR.x, pNearR.y + 1);
    ctx.closePath();
    ctx.fill();
  }

  // Wet neon horizon reflection sheen across Karachi highway
  if (city.id === 'karachi') {
    const pTopL = proj(cam, -s.worldRoadHalfW, cam.viewDepthPx);
    const pTopR = proj(cam, s.worldRoadHalfW, cam.viewDepthPx);
    const pBotL = proj(cam, -s.worldRoadHalfW, 0);
    const pBotR = proj(cam, s.worldRoadHalfW, 0);
    const sheen = ctx.createLinearGradient(0, cam.horizonY, 0, h);
    sheen.addColorStop(0, 'rgba(244, 114, 182, 0.28)');
    sheen.addColorStop(0.4, 'rgba(56, 189, 248, 0.12)');
    sheen.addColorStop(1, 'rgba(15, 23, 42, 0)');
    ctx.fillStyle = sheen;
    ctx.beginPath();
    ctx.moveTo(pTopL.x, pTopL.y);
    ctx.lineTo(pTopR.x, pTopR.y);
    ctx.lineTo(pBotR.x, pBotR.y);
    ctx.lineTo(pBotL.x, pBotL.y);
    ctx.closePath();
    ctx.fill();
  }

  // Crisp continuous shoulder edge lines
  ctx.strokeStyle = city.id === 'karachi' ? 'rgba(254, 240, 138, 0.7)' : 'rgba(248, 250, 252, 0.78)';
  ctx.lineWidth = 2.5;
  for (const edge of [-1, 1]) {
    const pTop = proj(cam, edge * s.worldRoadHalfW * 0.965, cam.viewDepthPx);
    const pBot = proj(cam, edge * s.worldRoadHalfW * 0.965, -20);
    ctx.beginPath();
    ctx.moveTo(pTop.x, pTop.y);
    ctx.lineTo(pBot.x, pBot.y);
    ctx.stroke();
  }

  // Foreshortened dashed lane dividers
  const dashCycle = 92;
  const dashOffset = scrollY % dashCycle;
  ctx.fillStyle = pal.laneMark;
  for (let lane = 1; lane < s.lanes; lane++) {
    const wx = -s.worldRoadHalfW + (s.worldRoadW * lane) / s.lanes;
    for (let d = cam.viewDepthPx; d >= -20; d -= dashCycle) {
      const dFar = d + dashOffset;
      const dNear = dFar - 42;
      if (dNear > cam.viewDepthPx || dFar < -20) continue;
      const pFar = proj(cam, wx, dFar);
      const pNear = proj(cam, wx, Math.max(-20, dNear));
      const wFar = Math.max(1, 3.2 * pFar.scale);
      const wNear = Math.max(1.5, 4.6 * pNear.scale);
      ctx.beginPath();
      ctx.moveTo(pFar.x - wFar / 2, pFar.y);
      ctx.lineTo(pFar.x + wFar / 2, pFar.y);
      ctx.lineTo(pNear.x + wNear / 2, pNear.y);
      ctx.lineTo(pNear.x - wNear / 2, pNear.y);
      ctx.closePath();
      ctx.fill();
    }
  }
}

function drawRoadsideScenery(
  ctx: CanvasRenderingContext2D,
  cam: Gta6Camera,
  s: Gta6RenderState
): void {
  const { city, scrollY } = s;
  const spacing = 140;
  const baseIdx = Math.floor(scrollY / spacing);
  const offset = scrollY % spacing;

  for (let slot = 6; slot >= 0; slot--) {
    const dist = slot * spacing - offset + 45;
    if (dist < 10 || dist > cam.viewDepthPx) continue;
    const worldIdx = baseIdx + slot;

    for (const side of [-1, 1] as const) {
      const seed = Math.abs((worldIdx * 131 + side * 37) % 100);
      const pRoad = proj(cam, side * s.worldRoadHalfW, dist);
      if (!pRoad.visible) continue;
      const sc = pRoad.scale;

      // Streetlamp near curb
      const pLamp = proj(cam, side * (s.worldRoadHalfW + 18), dist);
      const lampH = 98 * sc;
      ctx.strokeStyle = city.id === 'karachi' ? '#52525b' : '#cbd5e1';
      ctx.lineWidth = Math.max(1, 3.5 * sc);
      ctx.beginPath();
      ctx.moveTo(pLamp.x, pLamp.y);
      ctx.lineTo(pLamp.x, pLamp.y - lampH);
      ctx.lineTo(pLamp.x - side * 18 * sc, pLamp.y - lampH + 4 * sc);
      ctx.stroke();

      // Lamp bulb glow
      const glowX = pLamp.x - side * 18 * sc;
      const glowY = pLamp.y - lampH + 5 * sc;
      ctx.fillStyle = city.id === 'karachi' ? '#fb7185' : '#fef08a';
      ctx.beginPath();
      ctx.arc(glowX, glowY, Math.max(1.5, 5.2 * sc), 0, Math.PI * 2);
      ctx.fill();

      // Buildings (skip right side in Lahore where Orange Line viaduct runs tightly)
      const skipRightForTrain = city.id === 'lahore' && side === 1;
      if (!skipRightForTrain && seed > 24) {
        const bw = (95 + (seed % 50)) * sc;
        const bh = (115 + (seed % 95)) * sc;
        const bx = pRoad.x + side * (58 * sc + (side === 1 ? 0 : bw));

        if (city.id === 'karachi') {
          // Aged weathered concrete + colorful neon street sign
          ctx.fillStyle = seed % 2 === 0 ? '#57534e' : '#44403c';
          ctx.fillRect(bx, pRoad.y - bh, bw, bh);
          ctx.fillStyle = '#292524';
          ctx.fillRect(bx + (side === 1 ? 0 : bw * 0.78), pRoad.y - bh, bw * 0.22, bh);
          // Warm/neon faded signboard strip
          ctx.fillStyle = seed % 3 === 0 ? '#f43f5e' : '#22d3ee';
          ctx.fillRect(bx + bw * 0.1, pRoad.y - bh * 0.34, bw * 0.76, Math.max(2, 7 * sc));
          // Sparse warm windows
          ctx.fillStyle = 'rgba(253, 224, 71, 0.45)';
          const cols = 3;
          const rows = 3;
          for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
              if ((seed + r * 3 + c) % 2 === 0) continue;
              ctx.fillRect(
                bx + bw * (0.14 + c * 0.25),
                pRoad.y - bh * (0.84 - r * 0.2),
                bw * 0.14,
                bh * 0.1
              );
            }
          }
        } else {
          // Islamabad / Lahore clean futuristic glass mid-rise
          ctx.fillStyle = seed % 2 === 0 ? '#e2e8f0' : '#f1f5f9';
          ctx.fillRect(bx, pRoad.y - bh, bw, bh);
          // Side shaded facade
          ctx.fillStyle = '#94a3b8';
          ctx.fillRect(bx + (side === 1 ? 0 : bw * 0.8), pRoad.y - bh, bw * 0.2, bh);
          // Sleek cyan/emerald solar glass band
          ctx.fillStyle = city.id === 'islamabad' ? '#0284c7' : '#0d9488';
          for (let r = 0; r < 4; r++) {
            ctx.fillRect(
              bx + bw * 0.08,
              pRoad.y - bh * (0.88 - r * 0.19),
              bw * 0.84,
              Math.max(1.5, bh * 0.11)
            );
          }
        }
      }

      // Trees / Palm silhouettes close to road edge
      const pTree = proj(cam, side * (s.worldRoadHalfW + 38), dist + 28);
      if (pTree.visible) {
        const tsc = pTree.scale;
        if (city.hasPalms) {
          // Leaning Vice City / Karachi palm tree
          ctx.strokeStyle = '#3b2f2f';
          ctx.lineWidth = Math.max(1.5, 5.5 * tsc);
          ctx.beginPath();
          ctx.moveTo(pTree.x, pTree.y);
          const topX = pTree.x + side * 14 * tsc;
          const topY = pTree.y - 84 * tsc;
          ctx.quadraticCurveTo(pTree.x + side * 16 * tsc, pTree.y - 42 * tsc, topX, topY);
          ctx.stroke();

          ctx.strokeStyle = '#065f46';
          ctx.lineWidth = Math.max(1.2, 3.2 * tsc);
          for (let f = 0; f < 5; f++) {
            const ang = -Math.PI + (f / 4) * Math.PI + (f % 2 === 0 ? -0.15 : 0.15);
            ctx.beginPath();
            ctx.moveTo(topX, topY);
            ctx.quadraticCurveTo(
              topX + Math.cos(ang) * 20 * tsc,
              topY + Math.sin(ang) * 14 * tsc,
              topX + Math.cos(ang) * 34 * tsc,
              topY + Math.sin(ang) * 10 * tsc + 14 * tsc
            );
            ctx.stroke();
          }
        } else {
          // Lush sculpted Islamabad/Lahore tree
          ctx.fillStyle = '#451a03';
          ctx.fillRect(pTree.x - 3 * tsc, pTree.y - 26 * tsc, 6 * tsc, 26 * tsc);
          ctx.fillStyle = seed % 2 === 0 ? city.palette.foliageA : city.palette.foliageB;
          ctx.beginPath();
          ctx.arc(pTree.x, pTree.y - 44 * tsc, 26 * tsc, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }
}

function drawOrangeLineViaduct(
  ctx: CanvasRenderingContext2D,
  cam: Gta6Camera,
  s: Gta6RenderState
): void {
  const vx = s.worldRoadHalfW + 84;
  const pFar = proj(cam, vx, cam.viewDepthPx);
  const pNear = proj(cam, vx, 0);
  const deckYFar = pFar.y - 52 * pFar.scale;
  const deckYNear = pNear.y - 52 * pNear.scale;

  // Support pillars
  const pillarSpace = 150;
  const off = s.scrollY % pillarSpace;
  ctx.fillStyle = '#cbd5e1';
  for (let d = cam.viewDepthPx; d >= 20; d -= pillarSpace) {
    const pd = d - off;
    if (pd < 15 || pd > cam.viewDepthPx) continue;
    const p = proj(cam, vx, pd);
    const pw = Math.max(2, 16 * p.scale);
    ctx.fillRect(p.x - pw / 2, p.y - 52 * p.scale, pw, 52 * p.scale);
  }

  // Elevated concrete deck beam
  ctx.fillStyle = '#94a3b8';
  ctx.beginPath();
  ctx.moveTo(pFar.x - 18 * pFar.scale, deckYFar);
  ctx.lineTo(pFar.x + 28 * pFar.scale, deckYFar);
  ctx.lineTo(pNear.x + 28 * pNear.scale, deckYNear + 10 * pNear.scale);
  ctx.lineTo(pNear.x - 18 * pNear.scale, deckYNear + 10 * pNear.scale);
  ctx.closePath();
  ctx.fill();

  // Animated bright Orange Line Metro Train gliding along the viaduct
  const cycle = 1100;
  const headDist = ((s.animTime * 210) % cycle) - 180;
  const carCount = 4;
  for (let i = carCount - 1; i >= 0; i--) {
    const cd = headDist + i * 74;
    if (cd < 20 || cd > cam.viewDepthPx) continue;
    const pt = proj(cam, vx + 4, cd);
    const cw = 36 * pt.scale;
    const ch = 26 * pt.scale;
    const ty = pt.y - 52 * pt.scale - ch;
    ctx.fillStyle = '#ea580c';
    roundRect(ctx, pt.x - cw / 2, ty, cw, ch, 4 * pt.scale);
    ctx.fill();
    // White stripe & dark tinted passenger windows
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(pt.x - cw / 2, ty + ch * 0.62, cw, Math.max(1, 3.5 * pt.scale));
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(pt.x - cw * 0.42, ty + ch * 0.18, cw * 0.84, ch * 0.36);
    // Warm interior cabin glow
    ctx.fillStyle = 'rgba(254, 240, 138, 0.5)';
    ctx.fillRect(pt.x - cw * 0.35, ty + ch * 0.24, cw * 0.7, ch * 0.22);
  }
}

function drawSirenLightWash(
  ctx: CanvasRenderingContext2D,
  cam: Gta6Camera,
  s: Gta6RenderState
): void {
  const redPhase = Math.sin(s.animTime * 15) > 0;
  const pBase = proj(cam, s.player.x, 45);
  const pFar = proj(cam, s.player.x, 340);
  const wNear = 96 * pBase.scale;
  const wFar = 180 * pFar.scale;
  ctx.save();
  ctx.globalAlpha = 0.22;
  ctx.fillStyle = redPhase ? '#ef4444' : '#3b82f6';
  ctx.beginPath();
  ctx.moveTo(pBase.x - wNear, pBase.y);
  ctx.lineTo(pFar.x - wFar, pFar.y);
  ctx.lineTo(pFar.x + wFar, pFar.y);
  ctx.lineTo(pBase.x + wNear, pBase.y);
  ctx.closePath();
  ctx.fill();
  // Pulsing soundwave arc ahead on the road
  const waveT = (s.animTime * 2.4) % 1;
  const pWave = proj(cam, s.player.x, 60 + waveT * 260);
  ctx.strokeStyle = redPhase ? 'rgba(248, 113, 113, 0.5)' : 'rgba(56, 189, 248, 0.55)';
  ctx.lineWidth = Math.max(1.5, 4 * pWave.scale);
  ctx.beginPath();
  ctx.ellipse(pWave.x, pWave.y, 135 * pWave.scale, 14 * pWave.scale, 0, Math.PI, 0);
  ctx.stroke();
  ctx.restore();
}

function drawExitGantryPerspective(
  ctx: CanvasRenderingContext2D,
  cam: Gta6Camera,
  s: Gta6RenderState,
  distAhead: number
): void {
  const pLeft = proj(cam, -s.worldRoadHalfW - 42, distAhead);
  const pRight = proj(cam, -s.worldRoadHalfW * 0.22, distAhead);
  const sc = pLeft.scale;
  const postH = 128 * sc;

  ctx.save();
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = Math.max(2, 6 * sc);
  ctx.beginPath();
  ctx.moveTo(pLeft.x, pLeft.y);
  ctx.lineTo(pLeft.x, pLeft.y - postH);
  ctx.stroke();

  const sw = Math.max(60, Math.abs(pRight.x - pLeft.x) + 60 * sc);
  const sh = Math.max(18, 38 * sc);
  const sx = pLeft.x - 10 * sc;
  const sy = pLeft.y - postH - sh * 0.2;
  ctx.fillStyle = '#065f46';
  roundRect(ctx, sx, sy, sw, sh, 4 * sc);
  ctx.fill();
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = Math.max(1, 2 * sc);
  ctx.stroke();

  if (sc > 0.26) {
    ctx.fillStyle = '#f8fafc';
    ctx.font = `800 ${Math.round(clamp(16 * sc, 9, 18))}px "Barlow Condensed", sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(`← EXIT · ${s.hospital.shortName} [H]`, sx + sw / 2, sy + sh * 0.66);
  }
  ctx.restore();
}

function drawHospitalComplexPerspective(
  ctx: CanvasRenderingContext2D,
  cam: Gta6Camera,
  s: Gta6RenderState,
  distAhead: number,
  remainingMeters: number
): void {
  const pBay = proj(cam, -s.worldRoadHalfW, distAhead);
  const sc = pBay.scale;
  const pBayNear = proj(cam, -s.worldRoadHalfW, Math.max(0, distAhead - 140));
  const bayOffNear = 135 * pBayNear.scale;
  const bayOffFar = 135 * sc;

  // Emerald hospital emergency slip-bay off the left edge
  ctx.fillStyle = '#059669';
  ctx.beginPath();
  ctx.moveTo(pBay.x - bayOffFar, pBay.y);
  ctx.lineTo(pBay.x, pBay.y);
  ctx.lineTo(pBayNear.x, pBayNear.y);
  ctx.lineTo(pBayNear.x - bayOffNear, pBayNear.y);
  ctx.closePath();
  ctx.fill();

  // Main Hospital building with bold rooftop [H]
  const hw = 148 * sc;
  const hh = 112 * sc;
  const hx = pBay.x - bayOffFar - hw * 0.72;
  const hy = pBay.y - hh;
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(hx, hy, hw, hh);
  ctx.fillStyle = '#0284c7';
  ctx.fillRect(hx + hw * 0.06, hy + hh * 0.4, hw * 0.88, hh * 0.16);
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(hx + hw * 0.44, hy + hh * 0.12, hw * 0.12, hh * 0.24);
  ctx.fillRect(hx + hw * 0.36, hy + hh * 0.19, hw * 0.28, hh * 0.09);

  // Rooftop [H] helipad emblem
  ctx.fillStyle = '#0f172a';
  roundRect(ctx, hx + hw * 0.28, hy - 22 * sc, hw * 0.44, 22 * sc, 4 * sc);
  ctx.fill();
  if (sc > 0.22) {
    ctx.fillStyle = '#facc15';
    ctx.font = `900 ${Math.round(clamp(16 * sc, 9, 18))}px "Barlow Condensed", sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('H', hx + hw * 0.5, hy - 5 * sc);
  }

  // Adjacent Police Station & Fire Station
  const pw = 66 * sc;
  const ph = 64 * sc;
  ctx.fillStyle = '#1e3a8a';
  ctx.fillRect(hx - pw - 8 * sc, pBay.y - ph, pw, ph);
  ctx.fillStyle = '#991b1b';
  ctx.fillRect(hx - pw * 2 - 14 * sc, pBay.y - ph * 0.94, pw, ph * 0.94);

  // Animated waving medical guide on slip bay edge
  if (remainingMeters < 180 && sc > 0.2) {
    const mx = pBay.x - 16 * sc;
    const my = pBay.y;
    const wave = Math.sin(s.animTime * 11) * 10 * sc;
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(mx - 5 * sc, my - 26 * sc, 10 * sc, 18 * sc);
    ctx.fillStyle = '#fde68a';
    ctx.beginPath();
    ctx.arc(mx, my - 32 * sc, 5 * sc, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = Math.max(1.5, 3 * sc);
    ctx.beginPath();
    ctx.moveTo(mx + 4 * sc, my - 22 * sc);
    ctx.lineTo(mx + 14 * sc, my - 30 * sc + wave);
    ctx.stroke();
  }
}

function drawPoliticalBlockadePerspective(
  ctx: CanvasRenderingContext2D,
  cam: Gta6Camera,
  s: Gta6RenderState,
  distAhead: number
): void {
  const pL = proj(cam, -s.worldRoadHalfW * 1.04, distAhead);
  const pR = proj(cam, s.worldRoadHalfW * 1.04, distAhead);
  const sc = pL.scale;
  const partGap = (s.politicalClearProgress / 100) * (pR.x - pL.x) * 0.36;

  // Overhead banner stretching across all lanes
  const bh = Math.max(14, 34 * sc);
  const by = pL.y - 82 * sc;
  ctx.fillStyle = '#b91c1c';
  ctx.fillRect(pL.x, by, pR.x - pL.x, bh);
  ctx.fillStyle = '#047857';
  ctx.fillRect(pL.x, by + bh * 0.72, pR.x - pL.x, bh * 0.28);
  if (sc > 0.24) {
    ctx.fillStyle = '#ffffff';
    ctx.font = `900 ${Math.round(clamp(20 * sc, 10, 22))}px "Barlow Condensed", sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('ROAD CLOSED · POLITICAL CONVOY', (pL.x + pR.x) / 2, by + bh * 0.56);
  }

  // Crowd silhouettes & parked white convoy SUVs parting toward shoulders
  const crowdCount = 12;
  for (let i = 0; i < crowdCount; i++) {
    const t = i / (crowdCount - 1);
    let cx = pL.x + (pR.x - pL.x) * t;
    const mid = (pL.x + pR.x) / 2;
    if (cx < mid) cx -= partGap;
    else cx += partGap;
    const bob = Math.sin(s.animTime * 9 + i) * 3 * sc;
    ctx.fillStyle = i % 2 === 0 ? '#1e293b' : '#dc2626';
    ctx.fillRect(cx - 5 * sc, pL.y - 24 * sc + bob, 10 * sc, 24 * sc);
    ctx.fillStyle = '#fde68a';
    ctx.beginPath();
    ctx.arc(cx, pL.y - 28 * sc + bob, 4 * sc, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawHazardPerspective(
  ctx: CanvasRenderingContext2D,
  cam: Gta6Camera,
  hz: RoadHazard,
  distAhead: number,
  animTime: number,
  cityId: string
): void {
  const pt = proj(cam, hz.x, distAhead);
  if (!pt.visible) return;
  const sc = pt.scale;
  const w = Math.max(8, hz.width * sc * 1.45);
  const h = Math.max(4, hz.height * sc * 0.52);

  if (hz.kind === 'pothole') {
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.ellipse(pt.x, pt.y, w * 0.5, h * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = Math.max(1, 2 * sc);
    ctx.stroke();
  } else if (hz.kind === 'puddle') {
    ctx.fillStyle =
      cityId === 'karachi' ? 'rgba(244, 114, 182, 0.42)' : 'rgba(56, 189, 248, 0.42)';
    ctx.beginPath();
    ctx.ellipse(pt.x, pt.y, w * 0.65, h * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (hz.kind === 'kmc_dirt') {
    ctx.fillStyle = 'rgba(180, 120, 62, 0.62)';
    ctx.beginPath();
    ctx.ellipse(pt.x, pt.y, w * 0.72, h * 0.52, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (hz.kind === 'kmc_dig') {
    ctx.fillStyle = '#292524';
    roundRect(ctx, pt.x - w / 2, pt.y - h * 0.4, w, h * 0.85, 4 * sc);
    ctx.fill();
    // Striped barrier behind pit
    const bh = Math.max(8, 22 * sc);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(pt.x - w * 0.52, pt.y - bh, w * 1.04, bh * 0.42);
    ctx.fillStyle = '#111827';
    for (let k = -2; k <= 2; k++) {
      ctx.fillRect(pt.x + k * w * 0.18, pt.y - bh, w * 0.08, bh * 0.42);
    }
    // Orange safety cones
    ctx.fillStyle = '#f97316';
    for (const edge of [-0.45, 0.45]) {
      const cx = pt.x + edge * w;
      ctx.beginPath();
      ctx.moveTo(cx - 5 * sc, pt.y + 4 * sc);
      ctx.lineTo(cx, pt.y - 16 * sc);
      ctx.lineTo(cx + 5 * sc, pt.y + 4 * sc);
      ctx.closePath();
      ctx.fill();
    }
  } else if (hz.kind === 'roadblock') {
    const bh = Math.max(10, 34 * sc);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(pt.x - w / 2, pt.y - bh, w, bh * 0.42);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(pt.x - w / 2, pt.y - bh * 0.58, w, bh * 0.2);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(pt.x - w * 0.42, pt.y - bh * 0.38, w * 0.1, bh * 0.38);
    ctx.fillRect(pt.x + w * 0.32, pt.y - bh * 0.38, w * 0.1, bh * 0.38);
  } else if (hz.kind === 'traffic_wreck') {
    // Smashed colliding vehicles + blinking amber hazard lights + rising smoke
    const carW = Math.max(16, 48 * sc);
    const carH = Math.max(10, 32 * sc);
    ctx.save();
    ctx.translate(pt.x, pt.y);
    // Smoke puff
    const puffY = -carH - ((animTime * 28) % 24) * sc;
    ctx.fillStyle = 'rgba(100, 116, 139, 0.55)';
    ctx.beginPath();
    ctx.arc(Math.sin(animTime * 4) * 6 * sc, puffY, Math.max(4, 14 * sc), 0, Math.PI * 2);
    ctx.fill();
    // Wrecked car A
    ctx.rotate(-0.18);
    ctx.fillStyle = '#991b1b';
    roundRect(ctx, -carW * 0.85, -carH, carW * 0.9, carH * 0.85, 5 * sc);
    ctx.fill();
    ctx.rotate(0.36);
    ctx.fillStyle = '#334155';
    roundRect(ctx, -carW * 0.1, -carH * 0.9, carW * 0.85, carH * 0.8, 5 * sc);
    ctx.fill();
    // Blinking hazard flashers
    if (Math.sin(animTime * 10) > 0) {
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.arc(-carW * 0.55, -carH * 0.35, Math.max(2, 5 * sc), 0, Math.PI * 2);
      ctx.arc(carW * 0.52, -carH * 0.35, Math.max(2, 5 * sc), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

function drawAerialCranePerspective(
  ctx: CanvasRenderingContext2D,
  cam: Gta6Camera,
  hz: RoadHazard,
  distAhead: number,
  animTime: number
): void {
  const pt = proj(cam, hz.x, distAhead);
  if (!pt.visible) return;
  const sc = pt.scale;
  const beamY = pt.y - 115 * sc;
  const bw = hz.width * sc * 1.4;
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(pt.x - bw / 2, beamY, bw, Math.max(4, 14 * sc));
  ctx.fillStyle = Math.sin(animTime * 9) > 0 ? '#ef4444' : '#7f1d1d';
  ctx.beginPath();
  ctx.arc(pt.x - bw / 2, beamY, Math.max(2.5, 7 * sc), 0, Math.PI * 2);
  ctx.arc(pt.x + bw / 2, beamY, Math.max(2.5, 7 * sc), 0, Math.PI * 2);
  ctx.fill();
}

function drawTrafficPerspective(
  ctx: CanvasRenderingContext2D,
  cam: Gta6Camera,
  v: TrafficVehicle,
  distAhead: number,
  animTime: number,
  cityId: string,
  aerial: boolean
): void {
  const pt = proj(cam, v.x, distAhead);
  if (!pt.visible) return;
  const sc = pt.scale * 1.28;

  ctx.save();
  ctx.translate(pt.x, pt.y);
  if (aerial) ctx.globalAlpha = 0.72;

  // Soft contact ground shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
  ctx.beginPath();
  ctx.ellipse(0, 2 * sc, v.width * 0.62 * sc, Math.max(2, 7 * sc), 0, 0, Math.PI * 2);
  ctx.fill();

  const bw = Math.max(8, v.width * sc);

  if (v.kind === 'motorcycle') {
    const bh = 42 * sc;
    ctx.fillStyle = '#111827';
    ctx.fillRect(-3.5 * sc, -16 * sc, 7 * sc, 16 * sc);
    // Rider jacket & helmet
    ctx.fillStyle = v.color;
    roundRect(ctx, -9 * sc, -bh * 0.74, 18 * sc, bh * 0.42, 5 * sc);
    ctx.fill();
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.arc(0, -bh * 0.84, 7.5 * sc, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.arc(0, -14 * sc, Math.max(1.5, 3 * sc), 0, Math.PI * 2);
    ctx.fill();
  } else if (v.kind === 'bus') {
    // Karachi-only fancy truck-art bus (rear-3/4 view with crown, fairy lights & luggage rack)
    const bh = 98 * sc;
    const hw = bw * 1.26;
    ctx.fillStyle = cityId === 'karachi' ? v.color : '#1d4ed8';
    roundRect(ctx, -hw / 2, -bh, hw, bh, 8 * sc);
    ctx.fill();
    // Ornate arched crown
    ctx.fillStyle = '#facc15';
    roundRect(ctx, -hw * 0.46, -bh - 12 * sc, hw * 0.92, 14 * sc, 6 * sc);
    ctx.fill();
    // Decorative truck-art bands
    ctx.fillStyle = '#ec4899';
    ctx.fillRect(-hw * 0.48, -bh * 0.72, hw * 0.96, bh * 0.14);
    ctx.fillStyle = '#22d3ee';
    ctx.fillRect(-hw * 0.48, -bh * 0.42, hw * 0.96, bh * 0.12);
    // Rear window
    ctx.fillStyle = '#0f172a';
    roundRect(ctx, -hw * 0.4, -bh * 0.92, hw * 0.8, bh * 0.2, 4 * sc);
    ctx.fill();
    // Blinking fairy-light garland
    if (sc > 0.28) {
      for (let i = -3; i <= 3; i++) {
        const lit = (Math.floor(animTime * 6) + i + 10) % 2 === 0;
        ctx.fillStyle = lit ? '#fde047' : '#f472b6';
        ctx.beginPath();
        ctx.arc(i * (hw * 0.13), -bh - 4 * sc, Math.max(1.2, 2.5 * sc), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // Dual glowing brake/taillights
    ctx.fillStyle = v.braking ? '#ff2a2a' : '#dc2626';
    ctx.fillRect(-hw * 0.44, -bh * 0.22, hw * 0.18, bh * 0.08);
    ctx.fillRect(hw * 0.26, -bh * 0.22, hw * 0.18, bh * 0.08);
  } else if (v.kind === 'rickshaw' || v.kind === 'qingqi') {
    const isQ = v.kind === 'qingqi';
    const bh = (isQ ? 58 : 54) * sc;
    const hw = bw * (isQ ? 1.18 : 1.0);
    // Tires
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-hw * 0.46, -12 * sc, hw * 0.18, 12 * sc);
    ctx.fillRect(hw * 0.28, -12 * sc, hw * 0.18, 12 * sc);
    // Lower chassis
    ctx.fillStyle = isQ ? '#0284c7' : '#16a34a';
    roundRect(ctx, -hw / 2, -bh * 0.52, hw, bh * 0.42, 4 * sc);
    ctx.fill();
    // Iconic canvas dome hood
    ctx.fillStyle = isQ ? '#0f172a' : '#facc15';
    roundRect(ctx, -hw * 0.48, -bh, hw * 0.96, bh * 0.54, 10 * sc);
    ctx.fill();
    // Small rear window slit
    ctx.fillStyle = '#1e293b';
    roundRect(ctx, -hw * 0.24, -bh * 0.84, hw * 0.48, bh * 0.2, 3 * sc);
    ctx.fill();
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(-hw * 0.42, -bh * 0.34, hw * 0.16, bh * 0.1);
    ctx.fillRect(hw * 0.26, -bh * 0.34, hw * 0.16, bh * 0.1);
  } else {
    // Sculpted rear-3/4 Sedan / Taxi / Uber / VIP Escort SUV
    const isSuv = v.kind === 'vip_escort';
    const bh = (isSuv ? 58 : 42) * sc;
    const hw = bw * (isSuv ? 1.16 : 1.06);

    // Wheels
    ctx.fillStyle = '#09090b';
    ctx.fillRect(-hw * 0.47, -11 * sc, hw * 0.18, 11 * sc);
    ctx.fillRect(hw * 0.29, -11 * sc, hw * 0.18, 11 * sc);

    // Body lower shell
    ctx.fillStyle =
      v.hitFlash > 0.2 ? '#fca5a5' : v.kind === 'taxi' ? '#facc15' : v.kind === 'uber' ? '#1e293b' : v.color;
    roundRect(ctx, -hw / 2, -bh * 0.62, hw, bh * 0.52, 5 * sc);
    ctx.fill();

    // Greenhouse cabin taper
    ctx.fillStyle = v.kind === 'taxi' ? '#f59e0b' : v.color;
    roundRect(ctx, -hw * 0.4, -bh, hw * 0.8, bh * 0.45, 7 * sc);
    ctx.fill();

    // Tinted rear windshield
    ctx.fillStyle = '#0f172a';
    roundRect(ctx, -hw * 0.32, -bh * 0.92, hw * 0.64, bh * 0.28, 3 * sc);
    ctx.fill();

    // Taxi checker stripe + roof lamp OR Uber cyan rear badge
    if (v.kind === 'taxi') {
      ctx.fillStyle = '#111827';
      ctx.fillRect(-hw * 0.48, -bh * 0.48, hw * 0.96, Math.max(1.5, 4 * sc));
      ctx.fillStyle = '#fef08a';
      roundRect(ctx, -hw * 0.18, -bh - 7 * sc, hw * 0.36, 7 * sc, 2 * sc);
      ctx.fill();
    } else if (v.kind === 'uber') {
      ctx.fillStyle = '#22d3ee';
      ctx.beginPath();
      ctx.arc(0, -bh * 0.38, Math.max(1.5, 3.8 * sc), 0, Math.PI * 2);
      ctx.fill();
    } else if (isSuv) {
      // Flashing red/blue escort roof beacons
      const flash = Math.sin(animTime * 16 + v.id) > 0;
      ctx.fillStyle = flash ? '#ef4444' : '#3b82f6';
      ctx.fillRect(-hw * 0.34, -bh - 5 * sc, hw * 0.3, Math.max(2, 5 * sc));
      ctx.fillStyle = flash ? '#3b82f6' : '#ef4444';
      ctx.fillRect(hw * 0.04, -bh - 5 * sc, hw * 0.3, Math.max(2, 5 * sc));
    }

    // Glowing red taillights / brake bar
    ctx.fillStyle = v.braking ? '#ff1f1f' : '#dc2626';
    ctx.fillRect(-hw * 0.44, -bh * 0.44, hw * 0.22, Math.max(2, bh * 0.11));
    ctx.fillRect(hw * 0.22, -bh * 0.44, hw * 0.22, Math.max(2, bh * 0.11));
    // License plate
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(-hw * 0.12, -bh * 0.3, hw * 0.24, Math.max(1.5, bh * 0.1));
  }

  ctx.restore();
}

function drawSpeedLines(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  horizonY: number,
  animTime: number,
  isEdhi: boolean
): void {
  ctx.save();
  ctx.strokeStyle = isEdhi ? 'rgba(56, 189, 248, 0.4)' : 'rgba(248, 250, 252, 0.24)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  for (let i = 0; i < 14; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const t = ((animTime * 4.5 + i * 0.23) % 1);
    const sx = w / 2 + side * (w * 0.16 + t * w * 0.36);
    const sy = horizonY + 12 + t * (h - horizonY);
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + side * 46, sy + 28);
  }
  ctx.stroke();
  ctx.restore();
}

function drawPlayerChaseVehicle(
  ctx: CanvasRenderingContext2D,
  cam: Gta6Camera,
  s: Gta6RenderState
): void {
  const { player, vehicleMode, animTime } = s;
  const aerial = isAerialMode(vehicleMode);
  const pGround = proj(cam, player.x, 42);
  const px = pGround.x;
  const baseY = aerial ? s.height * 0.72 : Math.min(s.height - 26, pGround.y + 8);
  const sc = clamp(s.width < 560 ? 0.86 : 1.08, 0.8, 1.16);
  const tilt = clamp(player.vx / 1100, -0.18, 0.18);

  if (aerial) {
    // Dramatic shadow cast far below on the highway
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.beginPath();
    ctx.ellipse(pGround.x, pGround.y + 6, 46 * sc, 10 * sc, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.save();
  ctx.translate(px, baseY);
  ctx.rotate(tilt);
  ctx.scale(sc, sc);

  if (vehicleMode === 'helicopter_1122') {
    // Rear-3/4 Rescue 1122 Helicopter
    ctx.fillStyle = '#059669';
    ctx.fillRect(-3, -64, 6, 40); // tail boom
    ctx.fillStyle = '#f8fafc';
    roundRect(ctx, -34, -46, 68, 42, 16);
    ctx.fill();
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(-10, -32, 20, 6);
    ctx.fillRect(-3, -39, 6, 20);
    // Spinning rotor blur disc
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.75)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.ellipse(0, -68, 78, 10, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (vehicleMode === 'drone_1122') {
    // Futuristic Rescue 1122 Quad-Drone (great view of Mazar-e-Quaid!)
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(-48, -32);
    ctx.lineTo(48, -32);
    ctx.stroke();
    for (const rx of [-50, -24, 24, 50]) {
      ctx.fillStyle = 'rgba(34, 211, 238, 0.4)';
      ctx.beginPath();
      ctx.ellipse(rx, -36, 16, 4, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#f8fafc';
    roundRect(ctx, -26, -42, 52, 34, 10);
    ctx.fill();
    ctx.strokeStyle = '#059669';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(-8, -28, 16, 5);
    ctx.fillRect(-2.5, -33.5, 5, 16);
    ctx.restore();
    return;
  }

  const isEdhi = vehicleMode === 'edhi_turbo';

  // Ground contact shadow & Edhi neon cyan underglow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.56)';
  ctx.beginPath();
  ctx.ellipse(0, 6, 56, 12, 0, 0, Math.PI * 2);
  ctx.fill();

  if (isEdhi) {
    ctx.fillStyle = player.nitroActive ? 'rgba(34, 211, 238, 0.72)' : 'rgba(56, 189, 248, 0.44)';
    ctx.beginPath();
    ctx.ellipse(0, 4, 62, 13, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Wide rear tires
  ctx.fillStyle = '#09090b';
  roundRect(ctx, -49, -20, 16, 24, 4);
  ctx.fill();
  roundRect(ctx, 33, -20, 16, 24, 4);
  ctx.fill();

  // Main rear sculpted ambulance body
  const bodyW = isEdhi ? 94 : 88;
  const bodyH = isEdhi ? 62 : 76;
  ctx.fillStyle = player.hitFlash > 0.2 ? '#fca5a5' : '#f8fafc';
  roundRect(ctx, -bodyW / 2, -bodyH, bodyW, bodyH - 4, isEdhi ? 12 : 9);
  ctx.fill();

  // Center rear door seam
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(0, -bodyH * 0.85);
  ctx.lineTo(0, -8);
  ctx.stroke();

  // Signature Rescue 1122 Green / Edhi 115 Navy stripe
  ctx.fillStyle = isEdhi ? '#1e3a8a' : '#059669';
  ctx.fillRect(-bodyW / 2 + 2, -bodyH * 0.45, bodyW - 4, isEdhi ? 14 : 16);

  // Rear tinted twin doors windows
  ctx.fillStyle = '#0f172a';
  roundRect(ctx, -bodyW * 0.4, -bodyH * 0.86, bodyW * 0.34, bodyH * 0.26, 4);
  ctx.fill();
  roundRect(ctx, bodyW * 0.06, -bodyH * 0.86, bodyW * 0.34, bodyH * 0.26, 4);
  ctx.fill();

  // Visible damage scuffs / spiderweb rear glass crack
  if (player.chassisDamage > 0.2) {
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.8)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-bodyW * 0.28, -bodyH * 0.78);
    ctx.lineTo(-bodyW * 0.16, -bodyH * 0.66);
    ctx.moveTo(-bodyW * 0.22, -bodyH * 0.82);
    ctx.lineTo(-bodyW * 0.2, -bodyH * 0.62);
    ctx.stroke();
  }
  if (player.chassisDamage > 0.45) {
    const puffY = -bodyH - 12 - ((animTime * 42) % 26);
    ctx.fillStyle = 'rgba(148, 163, 184, 0.46)';
    ctx.beginPath();
    ctx.arc(Math.sin(animTime * 5) * 6, puffY, 10, 0, Math.PI * 2);
    ctx.fill();
  }

  // Bold Medical Cross / EDHI 115 emblem
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(-10, -bodyH * 0.39, 20, 5);
  ctx.fillRect(-2.5, -bodyH * 0.45, 5, 17);

  // Fast & Furious GT Rear Wing Spoiler (Edhi 115 Turbo)
  if (isEdhi) {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-bodyW * 0.42, -bodyH - 10, 6, 12);
    ctx.fillRect(bodyW * 0.36, -bodyH - 10, 6, 12);
    roundRect(ctx, -bodyW * 0.54, -bodyH - 16, bodyW * 1.08, 7, 3);
    ctx.fill();
  }

  // Twin rear taillights
  ctx.fillStyle = '#ef4444';
  roundRect(ctx, -bodyW / 2 + 5, -24, 18, 9, 2);
  ctx.fill();
  roundRect(ctx, bodyW / 2 - 23, -24, 18, 9, 2);
  ctx.fill();

  // Rear license plate
  ctx.fillStyle = '#fef08a';
  ctx.fillRect(-14, -21, 28, 10);
  ctx.fillStyle = '#0f172a';
  ctx.font = '800 8px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText(isEdhi ? 'EDHI' : '1122', 0, -13);

  // Flashing Red / Blue Roof Emergency Lightbar
  const redOn = player.sirenOn && Math.sin(animTime * 16) > 0;
  const blueOn = player.sirenOn && !redOn;
  ctx.fillStyle = redOn ? '#ff2a2a' : '#7f1d1d';
  roundRect(ctx, -30, -bodyH - 6, 26, 8, 3);
  ctx.fill();
  ctx.fillStyle = blueOn ? '#38bdf8' : '#1e3a8a';
  roundRect(ctx, 4, -bodyH - 6, 26, 8, 3);
  ctx.fill();

  if (player.sirenOn) {
    ctx.fillStyle = redOn ? 'rgba(239, 68, 68, 0.36)' : 'rgba(56, 189, 248, 0.36)';
    ctx.beginPath();
    ctx.arc(redOn ? -17 : 17, -bodyH - 2, 24, 0, Math.PI * 2);
    ctx.fill();
  }

  // Nitro Exhaust Flames
  if (player.nitroActive || (isEdhi && player.speed > 560)) {
    const flicker = 16 + Math.random() * 14;
    for (const ex of [-22, 22]) {
      ctx.fillStyle = isEdhi ? '#38bdf8' : '#fb923c';
      ctx.beginPath();
      ctx.moveTo(ex - 6, -4);
      ctx.lineTo(ex, flicker);
      ctx.lineTo(ex + 6, -4);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#e0f2fe';
      ctx.beginPath();
      ctx.moveTo(ex - 3, -4);
      ctx.lineTo(ex, flicker * 0.56);
      ctx.lineTo(ex + 3, -4);
      ctx.closePath();
      ctx.fill();
    }
  }

  ctx.restore();
}

function drawGta6Atmosphere(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  pad: number,
  cam: Gta6Camera,
  s: Gta6RenderState
): void {
  const { city, rain } = s;
  if (city.hasSmog) {
    const smogGrad = ctx.createLinearGradient(0, cam.horizonY - 36, 0, cam.horizonY + 90);
    smogGrad.addColorStop(0, 'rgba(251, 191, 36, 0)');
    smogGrad.addColorStop(0.5, 'rgba(217, 119, 6, 0.22)');
    smogGrad.addColorStop(1, 'rgba(217, 119, 6, 0)');
    ctx.fillStyle = smogGrad;
    ctx.fillRect(-pad, cam.horizonY - 36, w + pad * 2, 126);
  }
  if (city.hasRain) {
    ctx.strokeStyle = 'rgba(224, 242, 254, 0.42)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (const r of rain) {
      ctx.moveTo(r.x, r.y);
      ctx.lineTo(r.x - r.length * 0.22, r.y + r.length * 1.15);
    }
    ctx.stroke();
  }
  // Subtle warm vignette around lower edges for cinematic GTA 6 finish
  const v = ctx.createLinearGradient(0, 0, 0, h);
  v.addColorStop(0, 'rgba(15, 23, 42, 0.14)');
  v.addColorStop(0.5, 'rgba(0,0,0,0)');
  v.addColorStop(1, 'rgba(15, 23, 42, 0.26)');
  ctx.fillStyle = v;
  ctx.fillRect(-pad, -pad, w + pad * 2, h + pad * 2);
}
