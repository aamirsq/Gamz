import { useEffect, useRef } from 'react';

interface EcgMonitorProps {
  bpm: number;
  vitals: number;
  paused: boolean;
}

export function EcgMonitor({ bpm, vitals, paused }: EcgMonitorProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef({ bpm, vitals, paused });
  stateRef.current = { bpm, vitals, paused };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = 176;
    const h = 44;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const samples = new Float32Array(w);
    let cursor = 0;
    let phase = 0;
    let last = performance.now();
    let raf = 0;

    // Classic PQRST waveform shape in [0..1] cycle
    const pqrst = (t: number): number => {
      if (t < 0.08) return Math.sin((t / 0.08) * Math.PI) * 0.16; // P wave
      if (t < 0.16) return 0;
      if (t < 0.20) return -((t - 0.16) / 0.04) * 0.22; // Q dip
      if (t < 0.24) return -0.22 + ((t - 0.20) / 0.04) * 1.15; // R spike up
      if (t < 0.29) return 0.93 - ((t - 0.24) / 0.05) * 1.28; // S drop
      if (t < 0.34) return -0.35 + ((t - 0.29) / 0.05) * 0.35; // Return baseline
      if (t < 0.50) return 0;
      if (t < 0.66) return Math.sin(((t - 0.50) / 0.16) * Math.PI) * 0.28; // T wave
      return 0;
    };

    let lastDraw = 0;
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      if (now - lastDraw < 42) return;
      const dt = Math.min(0.08, Math.max(0.001, (now - last) / 1000));
      last = now;
      lastDraw = now;

      const { bpm: curBpm, vitals: curVitals, paused: isPaused } = stateRef.current;

      if (!isPaused) {
        const steps = Math.max(1, Math.round(dt * 72));
        for (let i = 0; i < steps; i++) {
          let val = 0;
          if (curVitals > 0 && curBpm > 0) {
            phase = (phase + (curBpm / 60) * (1 / 72)) % 1;
            val = pqrst(phase);
          }
          samples[cursor] = val;
          cursor = (cursor + 1) % w;
        }
      }

      // Background grid
      ctx.fillStyle = '#081016';
      ctx.fillRect(0, 0, w, h);

      ctx.strokeStyle = 'rgba(16, 185, 129, 0.12)';
      ctx.lineWidth = 1;
      for (let gx = 0; gx < w; gx += 18) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, h);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(0, h / 2);
      ctx.lineTo(w, h / 2);
      ctx.stroke();

      const strokeCol =
        curVitals <= 0
          ? '#ef4444'
          : curVitals < 30
            ? '#f87171'
            : curVitals < 60
              ? '#fbbf24'
              : '#34d399';

      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      const midY = h * 0.56;
      const amp = h * 0.42;
      for (let x = 0; x < w; x++) {
        const idx = (cursor + x) % w;
        const y = midY - samples[idx] * amp;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      // Sweep cursor lead dot
      const headY = midY - samples[(cursor - 1 + w) % w] * amp;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(w - 2, headY, 2.2, 0, Math.PI * 2);
      ctx.fill();
    };

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="w-[176px] h-[44px] rounded border border-white/10 block"
      aria-label={`Patient ECG monitor at ${bpm} BPM`}
    />
  );
}
