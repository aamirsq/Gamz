import { Building2, Play, Star, Video } from 'lucide-react';
import { useState } from 'react';
import { getHospitalsForCity, LEVELS } from '../game/config';
import { CameraView, CityId, HospitalInfo } from '../game/types';
import { PWAInstallButton } from './PWAInstallButton';

interface TitleScreenProps {
  bestScore: number;
  selectedCity: CityId;
  selectedHospital: HospitalInfo;
  cameraView: CameraView;
  onSetCameraView: (view: CameraView) => void;
  onPreviewCity: (cityId: CityId) => void;
  onSelectHospital: (cityId: CityId, hospitalId: string) => void;
  onStart: (levelIndex: number, hospitalId?: string) => void;
}

const CITY_TABS: Array<{ id: CityId; label: string; sub: string; defaultLevelIdx: number }> = [
  { id: 'islamabad', label: 'Islamabad', sub: 'Van · Chopper · Drone', defaultLevelIdx: 0 },
  { id: 'lahore', label: 'Lahore', sub: '4 Levels · 1122 Clean', defaultLevelIdx: 3 },
  { id: 'karachi', label: 'Karachi', sub: 'KMC · Drone · Edhi 115', defaultLevelIdx: 7 },
];

export function TitleScreen({
  bestScore,
  selectedCity,
  selectedHospital,
  cameraView,
  onSetCameraView,
  onPreviewCity,
  onSelectHospital,
  onStart,
}: TitleScreenProps) {
  const [showHospitals, setShowHospitals] = useState(false);

  const cityLevels = LEVELS.filter((l) => l.cityId === selectedCity);
  const [chosenLevelIdx, setChosenLevelIdx] = useState<number>(0);

  // Sync active level choice when city tab changes
  const activeLevel =
    cityLevels.find((l) => l.index === chosenLevelIdx) ?? cityLevels[0];

  const hospitals = getHospitalsForCity(selectedCity);

  const handleCityClick = (cid: CityId, defaultIdx: number) => {
    onPreviewCity(cid);
    setChosenLevelIdx(defaultIdx);
  };

  return (
    <div className="fixed inset-0 z-20 flex flex-col justify-between safe-pad [--pad:1.25rem] md:[--pad:2.5rem] pointer-events-none overflow-y-auto">
      <div
        aria-hidden="true"
        className="fixed inset-0 pointer-events-none"
        style={{
          background:
            'linear-gradient(100deg, rgba(7, 11, 18, 0.92) 0%, rgba(7, 11, 18, 0.72) 48%, rgba(7, 11, 18, 0.16) 80%, rgba(7, 11, 18, 0.28) 100%)',
        }}
      />

      {/* Top row: Android PWA Install + Best Score */}
      <div className="relative z-10 flex items-center justify-between gap-3 pointer-events-auto">
        <PWAInstallButton />
        {bestScore > 0 && (
          <div className="text-right font-mono text-xs text-slate-300 tracking-wide hud-text-shadow">
            BEST <span className="text-white font-bold tabular-nums">{bestScore.toLocaleString()}</span>
          </div>
        )}
      </div>

      {/* Left-anchored title lockup + city/vehicle/hospital controls */}
      <div className="relative z-10 max-w-[460px] my-auto py-4 pointer-events-auto">
        <div className="mb-4">
          <svg
            viewBox="0 0 420 116"
            className="w-full max-w-[360px] h-auto"
            role="img"
            aria-label="Rescue 1122: Rush Hour"
          >
            <g transform="translate(0, 10)">
              <rect x="0" y="0" width="84" height="84" rx="14" fill="#059669" />
              <rect x="5" y="5" width="74" height="74" rx="10" fill="none" stroke="#f8fafc" strokeWidth="2.5" opacity="0.9" />
              <rect x="26" y="34" width="32" height="16" rx="2" fill="#f8fafc" />
              <rect x="34" y="26" width="16" height="32" rx="2" fill="#f8fafc" />
              <rect x="38" y="28" width="8" height="28" rx="1" fill="#dc2626" />
              <rect x="28" y="38" width="28" height="8" rx="1" fill="#dc2626" />
            </g>
            <text
              x="104"
              y="56"
              fill="#f8fafc"
              fontFamily="Barlow Condensed, sans-serif"
              fontWeight="800"
              fontSize="54"
              letterSpacing="1.5"
            >
              RESCUE 1122
            </text>
            <rect x="104" y="66" width="248" height="4" rx="2" fill="#dc2626" />
            <text
              x="104"
              y="98"
              fill="#34d399"
              fontFamily="Barlow Condensed, sans-serif"
              fontWeight="700"
              fontSize="30"
              letterSpacing="4.5"
            >
              RUSH HOUR
            </text>
          </svg>
        </div>

        {/* City Tabs */}
        <div className="grid grid-cols-3 gap-2 mb-3">
          {CITY_TABS.map((tab) => {
            const active = selectedCity === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleCityClick(tab.id, tab.defaultLevelIdx)}
                className={`px-2.5 py-2 rounded-md border text-left transition-colors cursor-pointer ${
                  active
                    ? 'bg-emerald-600/30 border-emerald-400 text-white'
                    : 'bg-slate-900/85 hover:bg-slate-800 border-white/15 text-slate-300'
                }`}
              >
                <div className="text-sm font-semibold leading-tight">{tab.label}</div>
                <div className="text-[10px] font-mono text-slate-300/85 truncate">{tab.sub}</div>
              </button>
            );
          })}
        </div>

        {/* Vehicle Mode Selector for Selected City */}
        <div className="flex flex-wrap gap-1.5 mb-3">
          {cityLevels.map((lvl) => {
            const active = activeLevel.index === lvl.index;
            const baseLabel =
              lvl.vehicleMode === 'ambulance_1122'
                ? '1122 Van'
                : lvl.vehicleMode === 'helicopter_1122'
                  ? '1122 Chopper'
                  : lvl.vehicleMode === 'drone_1122'
                    ? '1122 Drone'
                    : 'Edhi 115 Turbo';
            const shortLabel = lvl.hasPoliticalBlockade ? `${baseLabel} · Rally` : baseLabel;
            return (
              <button
                key={lvl.index}
                type="button"
                onClick={() => setChosenLevelIdx(lvl.index)}
                className={`px-3 py-1.5 rounded border text-xs font-mono transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-white text-slate-950 border-white font-bold'
                    : 'bg-slate-950/75 border-white/15 text-slate-300 hover:text-white'
                }`}
              >
                Lv.{lvl.number} · {shortLabel}
              </button>
            );
          })}
        </div>

        {/* Active Hospital + Google Maps Rating Selector */}
        <button
          type="button"
          onClick={() => setShowHospitals(true)}
          className="w-full mb-5 px-3.5 py-2.5 rounded-lg bg-slate-900/88 hover:bg-slate-800 border border-white/15 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Building2 className="w-4 h-4 text-sky-400 shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-mono text-slate-400 leading-none mb-0.5">
                Destination Hospital ({selectedHospital.tier})
              </div>
              <div className="text-sm font-semibold text-white truncate">
                {selectedHospital.name}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1 font-mono text-xs font-bold text-amber-300 shrink-0">
            <Star className="w-3.5 h-3.5 fill-amber-300 text-amber-300" />
            <span>{selectedHospital.rating.toFixed(1)}</span>
          </div>
        </button>

        {/* Primary Play CTA + Camera View Selector */}
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            data-start="true"
            onClick={() => onStart(activeLevel.index, selectedHospital.id)}
            className="inline-flex items-center gap-3 px-8 py-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 active:scale-[0.98] text-white font-display font-bold text-2xl tracking-wider uppercase transition-all shadow-lg shadow-emerald-950/60 cursor-pointer"
          >
            <Play className="w-6 h-6 fill-current" />
            Start Dispatch
          </button>

          <div className="inline-flex rounded-lg border border-white/15 bg-slate-950/80 p-1">
            <button
              type="button"
              onClick={() => onSetCameraView('gta6')}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-xs font-mono font-bold transition-colors cursor-pointer whitespace-nowrap ${
                cameraView === 'gta6'
                  ? 'bg-pink-600 text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Video className="w-3.5 h-3.5" />
              GTA 6
            </button>
            <button
              type="button"
              onClick={() => onSetCameraView('topdown')}
              className={`px-3 py-2 rounded-md text-xs font-mono font-bold transition-colors cursor-pointer whitespace-nowrap ${
                cameraView === 'topdown'
                  ? 'bg-white text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Top-Down
            </button>
          </div>
        </div>
      </div>

      <div className="relative z-10 font-mono text-[11px] sm:text-xs text-slate-300 tracking-wide hud-text-shadow">
        Drag Screen (Touch) / WASD / Arrows · Space Siren · Shift Nitro · V View · P Pause
      </div>

      {/* Hospital Directory Modal with Google Maps Ratings */}
      {showHospitals && (
        <div className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-slate-950/82 pointer-events-auto">
          <div className="w-full max-w-lg bg-slate-900 border border-white/15 rounded-xl p-5 md:p-6 shadow-2xl max-h-[85vh] flex flex-col">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-white/10">
              <div>
                <h2 className="font-display font-extrabold text-3xl text-white">
                  {CITY_TABS.find((t) => t.id === selectedCity)?.label} Hospitals
                </h2>
                <p className="text-xs font-mono text-slate-400">
                  Major & minor facilities · Google Maps typical ratings
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowHospitals(false)}
                className="px-3 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-xs text-white cursor-pointer"
              >
                Close
              </button>
            </div>

            <div className="overflow-y-auto py-3 space-y-2">
              {hospitals.map((h) => {
                const isSelected = h.id === selectedHospital.id;
                return (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => {
                      onSelectHospital(selectedCity, h.id);
                      setShowHospitals(false);
                    }}
                    className={`w-full text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-emerald-600/20 border-emerald-400'
                        : 'bg-slate-950/60 hover:bg-slate-800/80 border-white/10'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-sm text-white">{h.name}</div>
                        <div className="text-[11px] font-mono text-slate-400">
                          {h.tier} · {h.area}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 font-mono text-xs font-bold text-amber-300 shrink-0">
                        <Star className="w-3.5 h-3.5 fill-amber-300 text-amber-300" />
                        <span>{h.rating.toFixed(1)}</span>
                      </div>
                    </div>
                    <div className="text-xs text-slate-300 mt-1">{h.specialty}</div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
