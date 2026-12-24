import { ArrowRight, Gauge, HeartPulse, Shield, Siren, Star } from 'lucide-react';
import { getLevelConfig, UPGRADES, VEHICLE_MODE_LABELS } from '../game/config';
import { canAffordUpgrade, formatTimeSec, getUpgradeCost } from '../game/rules';
import { HudSnapshot, UpgradeId } from '../game/types';

interface GarageModalProps {
  hud: HudSnapshot;
  onBuyUpgrade: (id: UpgradeId) => void;
  onContinue: () => void;
}

const ICONS: Record<UpgradeId, typeof Gauge> = {
  engine: Gauge,
  siren: Siren,
  suspension: Shield,
  icu: HeartPulse,
};

export function GarageModal({ hud, onBuyUpgrade, onContinue }: GarageModalProps) {
  const summary = hud.summary;
  const rewards = summary?.rewards;
  const nextCfg = getLevelConfig(hud.levelIndex + 1);

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-slate-950/78 overflow-y-auto">
      <div className="w-full max-w-2xl bg-slate-900 border border-white/15 rounded-xl p-6 md:p-8 shadow-2xl my-auto">
        <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-white/10">
          <div>
            <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-widest text-emerald-400">
              <span>Delivered · {summary?.hospital.name}</span>
              {summary && (
                <span className="inline-flex items-center gap-0.5 text-amber-300">
                  <Star className="w-3 h-3 fill-amber-300 text-amber-300" />
                  {summary.hospital.rating.toFixed(1)}
                </span>
              )}
            </div>
            <h2 className="font-display font-extrabold text-4xl text-white tracking-wide mt-1">
              Rescue Bay Upgrade Garage
            </h2>
            <p className="text-xs font-mono text-sky-300 mt-1">
              Next Dispatch: {nextCfg.label} · {VEHICLE_MODE_LABELS[nextCfg.vehicleMode]}
            </p>
          </div>

          <div className="text-right">
            <div className="font-mono text-[11px] uppercase tracking-wider text-slate-400">
              Available Funds
            </div>
            <div className="font-display font-extrabold text-4xl text-emerald-400 tabular-nums">
              ${hud.cash}
            </div>
          </div>
        </div>

        {summary && rewards && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 py-5 border-b border-white/10 font-mono">
            <div>
              <div className="text-[11px] text-slate-400">RATING</div>
              <div className="font-display font-extrabold text-3xl text-amber-400">
                {rewards.rating}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">VITALS BONUS</div>
              <div className="text-lg font-bold text-white tabular-nums">
                +${rewards.vitalsBonus} ({summary.vitals}%)
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">
                SPEED ({formatTimeSec(summary.elapsedSec)})
              </div>
              <div className="text-lg font-bold text-white tabular-nums">
                +${rewards.speedBonus}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">
                NEAR MISS ({summary.nearMisses})
              </div>
              <div className="text-lg font-bold text-white tabular-nums">
                +${rewards.nearMissBonus}
              </div>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 py-6">
          {UPGRADES.map((up) => {
            const Icon = ICONS[up.id];
            const lvl = hud.upgrades[up.id];
            const isMax = lvl >= up.maxLevel;
            const cost = getUpgradeCost(up.id, lvl);
            const affordable = canAffordUpgrade(hud.cash, up.id, hud.upgrades);

            return (
              <div
                key={up.id}
                className="bg-slate-950/70 border border-white/10 rounded-lg p-4 flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-white font-semibold">
                      <Icon className="w-4 h-4 text-emerald-400 shrink-0" />
                      <span>{up.name}</span>
                    </div>
                    <span className="font-mono text-xs text-slate-400 tabular-nums">
                      Lv.{lvl}/{up.maxLevel}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 mt-1.5">{up.effect}</p>
                  <div className="flex items-center gap-1.5 mt-3">
                    {Array.from({ length: up.maxLevel }).map((_, i) => (
                      <div
                        key={i}
                        className={`h-1.5 flex-1 rounded-full ${
                          i < lvl ? 'bg-emerald-400' : 'bg-slate-800'
                        }`}
                      />
                    ))}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={!affordable || isMax}
                  onClick={() => onBuyUpgrade(up.id)}
                  className={`w-full py-2 px-3 rounded-md font-mono text-xs font-bold transition-colors whitespace-nowrap ${
                    isMax
                      ? 'bg-slate-800 text-slate-400 cursor-default'
                      : affordable
                        ? 'bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer'
                        : 'bg-slate-800/80 text-slate-500 cursor-not-allowed'
                  }`}
                >
                  {isMax ? 'MAXED OUT' : `Upgrade · $${cost}`}
                </button>
              </div>
            );
          })}
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            data-start="true"
            onClick={onContinue}
            className="inline-flex items-center gap-2.5 px-7 py-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-display font-bold text-2xl tracking-wider uppercase transition-colors cursor-pointer"
          >
            Next: {VEHICLE_MODE_LABELS[nextCfg.vehicleMode]}
            <ArrowRight className="w-5 h-5" />
          </button>
        </div>
      </div>
    </div>
  );
}
