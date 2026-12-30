import { App as NativeApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { GarageModal } from './components/GarageModal';
import { HudOverlay } from './components/HudOverlay';
import { OfflineIndicator } from './components/OfflineIndicator';
import { StatusModal } from './components/StatusModal';
import { TitleScreen } from './components/TitleScreen';
import { getHospitalById } from './game/config';
import { RescueGameEngine } from './game/engine';
import { CityId, HudSnapshot, UpgradeId } from './game/types';

const INITIAL_HUD: HudSnapshot = {
  phase: 'title',
  levelIndex: 0,
  levelNumber: 1,
  cityId: 'islamabad',
  cityName: 'Islamabad',
  roadName: 'Jinnah Avenue',
  vehicleMode: 'ambulance_1122',
  vehicleLabel: 'Rescue 1122 Van',
  hospital: getHospitalById('isb_pims', 'islamabad'),
  speedKmh: 0,
  distanceMeters: 0,
  targetDistanceMeters: 1500,
  vitals: 100,
  vitalsTrail: 100,
  bpm: 72,
  sirenOn: true,
  nitro: 100,
  nitroActive: false,
  driftActive: false,
  inKmcZone: false,
  cash: 0,
  score: 0,
  bestScore: 0,
  streak: 0,
  multiplier: 1,
  nearMisses: 0,
  collisions: 0,
  elapsedSec: 0,
  puddleSlip: false,
  dirtBump: false,
  criticalAlert: false,
  politicalBlockadeActive: false,
  politicalClearProgress: 0,
  quaidParkVisible: false,
  cameraView: 'gta6',
  muted: false,
  upgrades: { engine: 0, siren: 0, suspension: 0, icu: 0 },
  highestLevel: 1,
  summary: null,
};

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<RescueGameEngine | null>(null);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const engine = new RescueGameEngine(canvas, (snapshot) => {
      setHud(snapshot);
    });
    engineRef.current = engine;

    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      const lvlParam = Number(params.get('level') ?? '0');
      const idx = Number.isFinite(lvlParam) && lvlParam >= 0 ? lvlParam : 0;
      engine.startNewCampaign(idx, false);
    }

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Android back button: pause while driving, step back to the title, then leave the app.
  const phaseRef = useRef(hud.phase);
  phaseRef.current = hud.phase;
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const listener = NativeApp.addListener('backButton', () => {
      if (phaseRef.current === 'playing') engineRef.current?.togglePause();
      else if (phaseRef.current === 'title') void NativeApp.minimizeApp();
      else engineRef.current?.goToTitle();
    });
    return () => {
      void listener.then((l) => l.remove());
    };
  }, []);

  const handleStart = useCallback((levelIndex: number, hospitalId?: string) => {
    engineRef.current?.startNewCampaign(levelIndex, true, hospitalId);
  }, []);

  const handlePreviewCity = useCallback((cityId: CityId) => {
    engineRef.current?.previewCityOnTitle(cityId);
  }, []);

  const handleSelectHospital = useCallback((cityId: CityId, hospitalId: string) => {
    engineRef.current?.selectHospitalForCity(cityId, hospitalId);
  }, []);

  const handleBuyUpgrade = useCallback((id: UpgradeId) => {
    engineRef.current?.buyUpgrade(id);
  }, []);

  const handleTouchInput = useCallback(
    (partial: {
      left?: boolean;
      right?: boolean;
      up?: boolean;
      down?: boolean;
      nitro?: boolean;
    }) => {
      engineRef.current?.setTouchInput(partial);
    },
    []
  );

  return (
    <main className="relative w-full h-full overflow-hidden bg-slate-950">
      <canvas
        ref={canvasRef}
        data-testid="game-canvas"
        className="block w-full h-full touch-none"
        aria-label="Rescue 1122 Rush Hour game canvas"
      />

      {hud.phase === 'title' && (
        <TitleScreen
          bestScore={hud.bestScore}
          selectedCity={hud.cityId}
          selectedHospital={hud.hospital}
          cameraView={hud.cameraView}
          onSetCameraView={(view) => engineRef.current?.setCameraView(view)}
          onPreviewCity={handlePreviewCity}
          onSelectHospital={handleSelectHospital}
          onStart={handleStart}
        />
      )}

      {(hud.phase === 'playing' || hud.phase === 'paused') && (
        <HudOverlay
          hud={hud}
          onTogglePause={() => engineRef.current?.togglePause()}
          onRestart={() => engineRef.current?.restartLevel()}
          onToggleMute={() => engineRef.current?.toggleMute()}
          onToggleCameraView={() => engineRef.current?.toggleCameraView()}
          onToggleSiren={() => engineRef.current?.toggleSiren()}
          onTouchInput={handleTouchInput}
        />
      )}

      {hud.phase === 'garage' && (
        <GarageModal
          hud={hud}
          onBuyUpgrade={handleBuyUpgrade}
          onContinue={() => engineRef.current?.startNextLevel()}
        />
      )}

      {(hud.phase === 'paused' ||
        hud.phase === 'victory' ||
        hud.phase === 'gameover') && (
        <StatusModal
          hud={hud}
          onResume={() => engineRef.current?.togglePause()}
          onRestart={() => engineRef.current?.restartLevel()}
          onNextLevel={() => engineRef.current?.startNextLevel()}
          onTitle={() => engineRef.current?.goToTitle()}
        />
      )}

      <OfflineIndicator />
    </main>
  );
}
