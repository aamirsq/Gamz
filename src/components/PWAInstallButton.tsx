import { Capacitor } from '@capacitor/core';
import { Download, Smartphone } from 'lucide-react';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { usePWAInstall } from '../hooks/usePWAInstall';

const APK_URL = 'https://github.com/aamirsq/Gamz/releases/latest/download/rescue-1122.apk';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled || Capacitor.isNativePlatform()) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900/90 hover:bg-slate-800 border border-emerald-400/50 text-emerald-300 text-xs font-mono font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
      >
        <Download className="w-3.5 h-3.5" />
        Install Android App
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuide(true)}
        className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-slate-900/85 hover:bg-slate-800 border border-white/20 text-slate-200 text-xs font-mono transition-colors cursor-pointer whitespace-nowrap shrink-0"
      >
        <Smartphone className="w-3.5 h-3.5 text-emerald-400" />
        Get on Android
      </button>

      {/* Rendered on <body> so the title menu cannot cover it and block its buttons. */}
      {showGuide && createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 pointer-events-auto">
          <div className="w-full max-w-sm bg-slate-900 border border-white/15 rounded-xl p-6 shadow-2xl text-left">
            <h3 className="font-display font-bold text-2xl text-white">
              {isIOS ? 'Install on iPhone / iPad' : 'Install on Android Phone'}
            </h3>
            <p className="text-sm text-slate-300 leading-relaxed mt-3">
              {isIOS ? (
                <>
                  1. Open this game in <strong>Safari</strong>.<br />
                  2. Tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>.<br />
                  3. Play fullscreen offline anytime.
                </>
              ) : (
                <>
                  1. Open this game in <strong>Chrome on Android</strong>.<br />
                  2. Tap the <strong>⋮ menu</strong> → <strong>Install app</strong> / <strong>Add to Home screen</strong>.<br />
                  3. Launches fullscreen like a native Android app with touch controls and offline support.
                </>
              )}
            </p>
            {!isIOS && (
              <a
                href={APK_URL}
                className="mt-5 w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-lg border border-emerald-400/50 text-emerald-300 font-semibold text-sm"
              >
                <Download className="w-4 h-4" />
                Or download the APK
              </a>
            )}
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 w-full py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-sm cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
