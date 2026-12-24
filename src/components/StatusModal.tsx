import { Play, RotateCcw, Star, Trophy } from 'lucide-react';
import { formatTimeSec } from '../game/rules';
import { HudSnapshot } from '../game/types';

interface StatusModalProps {
  hud: HudSnapshot;
  onResume: () => void;
  onRestart: () => void;
  onNextLevel: () => void;
  onTitle: () => void;
}

export function StatusModal({
  hud,
  onResume,
  onRestart,
  onNextLevel,
  onTitle,
}: StatusModalProps) {
  const summary = hud.summary;

  if (hud.phase === 'paused') {
    return (
      <div className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-slate-950/72">
        <div className="w-full max-w-sm bg-slate-900 border border-white/15 rounded-xl p-7 text-center shadow-2xl">
          <div className="font-mono text-xs uppercase tracking-widest text-slate-400">
            {hud.cityName} · {hud.vehicleLabel}
          </div>
          <h2 className="font-display font-extrabold text-4xl text-white mt-1 mb-6">
            Dispatch Paused
          </h2>
          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              onClick={onResume}
              className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-display font-bold text-xl uppercase tracking-wider cursor-pointer"
            >
              <Play className="w-5 h-5 fill-current" />
              Resume
            </button>
            <button
              type="button"
              onClick={onRestart}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 font-semibold text-sm cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              Restart Level
            </button>
            <button
              type="button"
              onClick={onTitle}
              className="w-full py-2.5 rounded-lg border border-white/10 hover:bg-slate-800/70 text-slate-300 text-sm cursor-pointer"
            >
              Return to Title
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (hud.phase === 'victory') {
    return (
      <div className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-slate-950/78">
        <div className="w-full max-w-md bg-slate-900 border border-emerald-500/40 rounded-xl p-7 text-center shadow-2xl">
          <div className="w-12 h-12 mx-auto mb-3 rounded-full bg-emerald-500/20 flex items-center justify-center text-emerald-400">
            <Trophy className="w-6 h-6" />
          </div>
          <div className="font-mono text-xs uppercase tracking-widest text-emerald-400">
            All Cities Rescued
          </div>
          <h2 className="font-display font-extrabold text-4xl text-white mt-1 mb-2">
            Campaign Complete
          </h2>
          {summary && (
            <div className="inline-flex items-center gap-1.5 text-xs font-mono text-slate-300 mb-4">
              <span>{summary.hospital.name}</span>
              <span className="inline-flex items-center gap-0.5 text-amber-300 font-bold">
                <Star className="w-3 h-3 fill-amber-300 text-amber-300" />
                {summary.hospital.rating.toFixed(1)}
              </span>
            </div>
          )}

          {summary && (
            <div className="grid grid-cols-3 gap-3 py-4 mb-6 border-y border-white/10 font-mono">
              <div>
                <div className="text-[11px] text-slate-400">SCORE</div>
                <div className="text-xl font-bold text-white tabular-nums">
                  {summary.score.toLocaleString()}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">BEST</div>
                <div className="text-xl font-bold text-emerald-400 tabular-nums">
                  {summary.bestScore.toLocaleString()}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">TIME</div>
                <div className="text-xl font-bold text-white tabular-nums">
                  {formatTimeSec(summary.elapsedSec)}
                </div>
              </div>
            </div>
          )}

          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              data-start="true"
              onClick={onNextLevel}
              className="w-full py-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-display font-bold text-xl uppercase tracking-wider cursor-pointer"
            >
              Endless Edhi 115 Storm
            </button>
            <button
              type="button"
              onClick={onTitle}
              className="w-full py-2.5 rounded-lg border border-white/10 hover:bg-slate-800/70 text-slate-300 text-sm cursor-pointer"
            >
              Return to Title
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-slate-950/82">
      <div className="w-full max-w-md bg-slate-900 border border-red-500/40 rounded-xl p-7 text-center shadow-2xl">
        <div className="font-mono text-xs uppercase tracking-widest text-red-400">
          Vitals Lost · {hud.cityName}
        </div>
        <h2 className="font-display font-extrabold text-4xl text-white mt-1 mb-5">
          Rescue Failed
        </h2>

        {summary && (
          <div className="grid grid-cols-3 gap-3 py-4 mb-6 border-y border-white/10 font-mono">
            <div>
              <div className="text-[11px] text-slate-400">REACHED</div>
              <div className="text-xl font-bold text-white tabular-nums">
                {summary.distanceMeters}/{summary.targetDistanceMeters}m
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">SCORE</div>
              <div className="text-xl font-bold text-white tabular-nums">
                {summary.score.toLocaleString()}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">BEST</div>
              <div className="text-xl font-bold text-emerald-400 tabular-nums">
                {summary.bestScore.toLocaleString()}
              </div>
            </div>
          </div>
        )}

        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            data-start="true"
            onClick={onRestart}
            className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-lg bg-red-600 hover:bg-red-500 text-white font-display font-bold text-xl uppercase tracking-wider cursor-pointer"
          >
            <RotateCcw className="w-5 h-5" />
            Try Again
          </button>
          <button
            type="button"
            onClick={onTitle}
            className="w-full py-2.5 rounded-lg border border-white/10 hover:bg-slate-800/70 text-slate-300 text-sm cursor-pointer"
          >
            Return to Title
          </button>
        </div>
      </div>
    </div>
  );
}
