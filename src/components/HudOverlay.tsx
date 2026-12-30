import {
  Construction,
  MoveHorizontal,
  Pause,
  RotateCcw,
  ShieldAlert,
  Siren,
  Star,
  Video,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { HudSnapshot } from '../game/types';
import { EcgMonitor } from './EcgMonitor';

interface HudOverlayProps {
  hud: HudSnapshot;
  onTogglePause: () => void;
  onRestart: () => void;
  onToggleMute: () => void;
  onToggleCameraView: () => void;
  onToggleSiren: () => void;
  onTouchInput: (partial: {
    left?: boolean;
    right?: boolean;
    up?: boolean;
    down?: boolean;
    nitro?: boolean;
  }) => void;
}

export function HudOverlay({
  hud,
  onTogglePause,
  onRestart,
  onToggleMute,
  onToggleCameraView,
  onToggleSiren,
  onTouchInput,
}: HudOverlayProps) {
  const [isTouchDevice, setIsTouchDevice] = useState(false);

  useEffect(() => {
    const checkTouch = () => {
      const coarse =
        typeof window !== 'undefined' &&
        (window.matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0);
      setIsTouchDevice(coarse);
    };
    checkTouch();
  }, []);

  const progressPct = Math.min(
    100,
    Math.max(0, (hud.distanceMeters / Math.max(1, hud.targetDistanceMeters)) * 100)
  );
  const remainingM = Math.max(0, hud.targetDistanceMeters - hud.distanceMeters);

  const vitalsLabel =
    hud.vitals < 30 ? 'CRITICAL' : hud.vitals < 60 ? 'UNSTABLE' : 'STABLE';
  const vitalsColor =
    hud.vitals < 30
      ? 'bg-red-500'
      : hud.vitals < 60
        ? 'bg-amber-400'
        : 'bg-emerald-500';
  const vitalsTextColor =
    hud.vitals < 30
      ? 'text-red-400'
      : hud.vitals < 60
        ? 'text-amber-300'
        : 'text-emerald-400';

  const isAerial =
    hud.vehicleMode === 'helicopter_1122' || hud.vehicleMode === 'drone_1122';

  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-2.5 sm:p-4">
      {/* Top Perimeter Row */}
      <div className="flex items-start justify-between gap-2">
        {/* Top-Left: Hospital, Google Maps rating, Distance & ECG */}
        <div className="hud-panel rounded-lg p-2.5 md:p-3 flex flex-col gap-1.5 min-w-[196px] md:min-w-[264px]">
          <div className="flex items-baseline justify-between gap-2">
            <div className="min-w-0">
              <div className="font-display font-extrabold text-base md:text-xl leading-none tracking-wide text-white truncate">
                {hud.hospital.shortName}
              </div>
              <div className="flex items-center gap-1.5 font-mono text-[10px] md:text-[11px] text-slate-300 mt-0.5">
                <span className="inline-flex items-center gap-0.5 text-amber-300 font-bold">
                  <Star className="w-3 h-3 fill-amber-300 text-amber-300" />
                  {hud.hospital.rating.toFixed(1)}
                </span>
                <span>·</span>
                <span className="truncate">{hud.vehicleLabel}</span>
              </div>
            </div>
            <div className="font-mono text-xs text-emerald-300 font-bold tabular-nums shrink-0">
              {remainingM}m
            </div>
          </div>

          {/* Hospital distance progress bar */}
          <div className="w-full h-2 bg-slate-800 rounded-full overflow-hidden">
            <div
              className="h-full w-full bg-emerald-400 origin-left"
              style={{ transform: `scaleX(${progressPct / 100})` }}
            />
          </div>

          {/* Patient Vitals */}
          <div className="pt-1 border-t border-white/10">
            <div className="flex items-baseline justify-between text-[10px] md:text-[11px] font-mono mb-1">
              <span className={vitalsTextColor}>VITALS · {vitalsLabel}</span>
              <span className="font-bold text-white tabular-nums">
                {hud.vitals}% · {hud.bpm} BPM
              </span>
            </div>
            <div className="relative w-full h-2 bg-slate-800 rounded-full overflow-hidden">
              <div
                className="absolute inset-0 bg-red-300/70 origin-left"
                style={{ transform: `scaleX(${Math.min(1, Math.max(0, hud.vitalsTrail / 100))})` }}
              />
              <div
                className={`absolute inset-0 ${vitalsColor} origin-left`}
                style={{ transform: `scaleX(${Math.min(1, Math.max(0, hud.vitals / 100))})` }}
              />
            </div>
            <div className="hidden sm:block mt-2">
              <EcgMonitor
                bpm={hud.bpm}
                vitals={hud.vitals}
                paused={hud.phase !== 'playing'}
              />
            </div>
          </div>
        </div>

        {/* Top-Right: Utility Buttons + Funds */}
        <div className="flex flex-col items-end gap-1.5">
          <div className="flex items-center gap-1.5 pointer-events-auto">
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleCameraView();
              }}
              aria-label={`Switch camera view (current: ${hud.cameraView === 'gta6' ? 'GTA 6' : 'Top-Down'})`}
              className={`h-9 px-2.5 hud-panel rounded-md flex items-center gap-1.5 text-[11px] font-mono font-bold cursor-pointer whitespace-nowrap transition-colors ${
                hud.cameraView === 'gta6'
                  ? 'border border-pink-400/70 text-pink-200 hover:text-white'
                  : 'text-slate-200 hover:text-white'
              }`}
            >
              <Video className="w-3.5 h-3.5 shrink-0" />
              <span>{hud.cameraView === 'gta6' ? 'GTA 6' : 'TOP'}</span>
            </button>
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleMute();
              }}
              aria-label={hud.muted ? 'Unmute audio' : 'Mute audio'}
              className="w-9 h-9 hud-panel rounded-md flex items-center justify-center text-slate-200 hover:text-white cursor-pointer"
            >
              {hud.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onRestart();
              }}
              aria-label="Restart level"
              className="w-9 h-9 hud-panel rounded-md flex items-center justify-center text-slate-200 hover:text-white cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onTogglePause();
              }}
              aria-label="Pause game"
              className="w-9 h-9 hud-panel rounded-md flex items-center justify-center text-slate-200 hover:text-white cursor-pointer"
            >
              <Pause className="w-4 h-4" />
            </button>
          </div>

          <div className="hud-panel rounded-lg px-3 py-1.5 text-right font-mono">
            <div className="text-[10px] text-slate-400 tracking-wider">FUNDS</div>
            <div className="font-display font-extrabold text-xl md:text-2xl leading-none text-emerald-400 tabular-nums">
              ${hud.cash}
            </div>
            <div className="text-[10px] md:text-[11px] text-slate-300 tabular-nums mt-0.5">
              {hud.score.toLocaleString()}
              {hud.multiplier > 1 && (
                <span className="ml-1 text-amber-300 font-bold">x{hud.multiplier}</span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Live Contextual Warnings (Political Convoy Blockade / KMC / Drift / Wet) */}
      <div className="flex flex-col items-center gap-1.5 pointer-events-none">
        {hud.politicalBlockadeActive && (
          <div className="hud-panel border border-red-400/70 rounded-lg px-4 py-2 text-center shadow-lg max-w-xs sm:max-w-sm w-full">
            <div className="inline-flex items-center gap-1.5 text-red-300 font-display font-extrabold text-base md:text-lg tracking-wider uppercase">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              Road Closed · Political Convoy
            </div>
            <div className="text-[11px] font-mono text-amber-200 mt-0.5">
              {hud.sirenOn ? 'Siren clearing shoulder lane...' : 'TURN SIREN ON to part crowd!'}
            </div>
            <div className="w-full h-2 bg-slate-800 rounded-full overflow-hidden mt-1.5">
              <div
                className="h-full w-full bg-emerald-400 origin-left"
                style={{
                  transform: `scaleX(${Math.min(1, Math.max(0, hud.politicalClearProgress / 100))})`,
                }}
              />
            </div>
          </div>
        )}
        {hud.inKmcZone && !hud.politicalBlockadeActive && (
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-amber-600/90 text-white font-display font-bold text-sm md:text-base tracking-wider uppercase shadow">
            <Construction className="w-4 h-4" />
            KMC Construction Zone · Road Dug Ahead
          </div>
        )}
        {hud.driftActive && (
          <div className="font-display font-extrabold text-xl tracking-wider text-cyan-300 hud-text-shadow">
            EDHI TURBO DRIFT +NITRO
          </div>
        )}
        {hud.puddleSlip && (
          <div className="font-display font-bold text-lg tracking-wider text-sky-300 hud-text-shadow">
            WET TRACTION
          </div>
        )}
      </div>

      {/* Bottom Perimeter Row: Direct touch-screen drag steering (no arrow buttons on touch) + Siren/Nitro + Speedometer */}
      <div className="flex items-end justify-between gap-2 pb-1">
        <div className="flex items-center gap-2 pointer-events-auto">
          {isTouchDevice && (
            <div className="inline-flex items-center gap-1.5 px-2.5 py-2 hud-panel rounded-lg text-[11px] font-mono text-slate-200 pointer-events-none">
              <MoveHorizontal className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>Drag screen</span>
            </div>
          )}

          {!isAerial && (
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleSiren();
              }}
              aria-label={hud.sirenOn ? 'Turn siren off' : 'Turn siren on'}
              className={`px-3 py-2.5 md:px-3.5 rounded-lg border font-mono text-[11px] md:text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                hud.sirenOn
                  ? 'bg-red-600/90 border-red-300/60 text-white'
                  : 'bg-slate-900/85 border-white/15 text-slate-300 hover:text-white'
              }`}
            >
              <Siren className="w-4 h-4" />
              <span className="hidden sm:inline">SIREN {hud.sirenOn ? 'ON' : 'OFF'} [Space]</span>
              <span className="sm:hidden">{hud.sirenOn ? 'ON' : 'OFF'}</span>
            </button>
          )}
        </div>

        <div className="flex items-end gap-2">
          <button
            type="button"
            aria-label="Hold for Nitro boost"
            onPointerDown={() => onTouchInput({ nitro: true })}
            onPointerUp={() => onTouchInput({ nitro: false })}
            onPointerLeave={() => onTouchInput({ nitro: false })}
            onPointerCancel={() => onTouchInput({ nitro: false })}
            className={`md:hidden pointer-events-auto w-14 h-14 rounded-xl border flex items-center justify-center ${
              hud.nitroActive
                ? 'bg-cyan-500 border-cyan-200 text-slate-950'
                : 'hud-panel text-sky-300'
            }`}
          >
            <Zap className="w-6 h-6" />
          </button>

          <div className="hud-panel rounded-lg px-3 py-2 text-right min-w-[106px] md:min-w-[130px]">
            <div className="flex items-baseline justify-end gap-1">
              <span
                className="font-display font-extrabold text-3xl md:text-4xl leading-none text-white tabular-nums hud-stroke-num"
                data-testid="hud-speed"
              >
                {hud.speedKmh}
              </span>
              <span className="font-mono text-[10px] md:text-[11px] text-slate-400">KM/H</span>
            </div>
            <div className="mt-1 flex items-center justify-between gap-2 text-[10px] font-mono text-sky-300">
              <span>{hud.vehicleMode === 'edhi_turbo' ? 'TURBO' : 'NITRO'}</span>
              <span className="tabular-nums">{hud.nitro}%</span>
            </div>
            <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden mt-0.5">
              <div
                className={`h-full w-full origin-left ${
                  hud.nitroActive ? 'bg-cyan-300' : 'bg-sky-400'
                }`}
                style={{ transform: `scaleX(${Math.min(1, Math.max(0, hud.nitro / 100))})` }}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
