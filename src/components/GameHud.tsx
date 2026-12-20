import React, { useEffect, useRef } from 'react';
import { MinimapPoint } from '../game/trackMath';
import { ControlInput, HudSnapshot } from '../game/types';

interface GameHudProps {
  hud: HudSnapshot;
  minimapPoints: MinimapPoint[];
  muted: boolean;
  onOpenWorkshop: () => void;
  onCycleCamera: () => void;
  onToggleMute: () => void;
  onRestart: () => void;
  onPause: () => void;
  onTouchControl: (partial: Partial<ControlInput>) => void;
}

export function formatRaceTime(ms: number): string {
  const safe = Math.max(0, Math.floor(ms));
  const mins = Math.floor(safe / 60000);
  const secs = Math.floor((safe % 60000) / 1000);
  const tenths = Math.floor((safe % 1000) / 100);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

export const GameHud: React.FC<GameHudProps> = ({
  hud,
  minimapPoints,
  muted,
  onOpenWorkshop,
  onCycleCamera,
  onToggleMute,
  onRestart,
  onPause,
  onTouchControl,
}) => {
  // Trailing ghost bar ref for smooth nitro drain visualization
  const ghostNitroRef = useRef<number>(hud.nitro);
  useEffect(() => {
    if (hud.nitro > ghostNitroRef.current) {
      ghostNitroRef.current = hud.nitro;
    } else {
      ghostNitroRef.current = ghostNitroRef.current + (hud.nitro - ghostNitroRef.current) * 0.25;
    }
  }, [hud.nitro]);

  const polylineStr = minimapPoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const rpmSegments = 14;
  const filledSegments = Math.round(hud.rpmRatio * rpmSegments);

  return (
    <div className="fixed inset-0 z-10 pointer-events-none select-none flex flex-col justify-between p-4 sm:p-5">
      {/* Top Row: Left Telemetry Cluster & Right Utility + Track Minimap */}
      <div className="flex items-start justify-between gap-4">
        {/* Top-Left: Position, Lap, Timer, Drift Score */}
        <div
          className="bg-[#0d121c]/88 border border-slate-200/15 px-4 py-2.5 shadow-[0_6px_18px_rgba(0,0,0,0.45)]"
          style={{ borderLeft: '3px solid #f59e0b' }}
        >
          <div className="flex items-baseline gap-4">
            <div>
              <div className="text-[10px] uppercase tracking-widest text-slate-400">名次 POS</div>
              <div className="font-mono-num text-2xl sm:text-3xl font-bold text-amber-400 leading-none">
                {hud.position}
                <span className="text-sm text-slate-400 font-normal">/{hud.totalRacers}</span>
              </div>
            </div>

            <div className="h-8 w-px bg-slate-200/15" />

            <div>
              <div className="text-[10px] uppercase tracking-widest text-slate-400">圈数 LAP</div>
              <div className="font-mono-num text-2xl sm:text-3xl font-bold text-slate-100 leading-none">
                {hud.lap}
                <span className="text-sm text-slate-400 font-normal">/{hud.totalLaps}</span>
              </div>
            </div>

            <div className="h-8 w-px bg-slate-200/15 hidden sm:block" />

            <div className="hidden sm:block">
              <div className="text-[10px] uppercase tracking-widest text-slate-400">计时 TIME</div>
              <div className="font-mono-num text-xl font-bold text-slate-100 leading-none">
                {formatRaceTime(hud.raceTimeMs)}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-4 mt-2 pt-1.5 border-t border-slate-200/10 text-[11px] font-mono-num text-slate-300">
            <span>
              漂移分 <strong className="text-amber-300">{hud.totalDriftScore}</strong>
            </span>
            {hud.bestLapMs !== null && (
              <span>
                最快圈 <strong className="text-sky-300">{formatRaceTime(hud.bestLapMs)}</strong>
              </span>
            )}
          </div>
        </div>

        {/* Top-Right: Square SVG Utility Controls + Real Spline Track Minimap */}
        <div className="flex flex-col items-end gap-2.5">
          <div className="flex items-center gap-1.5 pointer-events-auto">
            <button
              type="button"
              tabIndex={-1}
              aria-label="打开 Blender 模型与材质工坊"
              title="Blender 工坊 [B]"
              onClick={(e) => {
                e.currentTarget.blur();
                onOpenWorkshop();
              }}
              className="h-9 px-2.5 bg-[#0d121c]/90 hover:bg-amber-500 hover:text-slate-950 text-amber-400 border border-amber-400/40 flex items-center gap-1.5 text-xs font-bold tracking-wide transition-colors cursor-pointer"
            >
              <svg viewBox="0 0 24 24" className="w-4 h-4 fill-none stroke-current" strokeWidth="2">
                <path d="M12 3L4 7.5v9L12 21l8-4.5v-9L12 3z" />
                <path d="M12 12l8-4.5M12 12v9M12 12L4 7.5" />
              </svg>
              <span className="hidden sm:inline">Blender 工坊</span>
            </button>

            <button
              type="button"
              tabIndex={-1}
              aria-label="切换视角"
              title="切换视角 [C]"
              onClick={(e) => {
                e.currentTarget.blur();
                onCycleCamera();
              }}
              className="w-9 h-9 bg-[#0d121c]/90 hover:bg-slate-800 text-slate-200 border border-slate-200/20 flex items-center justify-center transition-colors cursor-pointer"
            >
              <svg viewBox="0 0 24 24" className="w-4 h-4 fill-none stroke-current" strokeWidth="2">
                <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                <circle cx="12" cy="13" r="4" />
              </svg>
            </button>

            <button
              type="button"
              tabIndex={-1}
              aria-label={muted ? '取消静音' : '静音'}
              title="静音 [M]"
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleMute();
              }}
              className="w-9 h-9 bg-[#0d121c]/90 hover:bg-slate-800 text-slate-200 border border-slate-200/20 flex items-center justify-center transition-colors cursor-pointer"
            >
              {muted ? (
                <svg viewBox="0 0 24 24" className="w-4 h-4 fill-none stroke-current" strokeWidth="2">
                  <path d="M11 5L6 9H2v6h4l5 4V5z" />
                  <line x1="23" y1="9" x2="17" y2="15" />
                  <line x1="17" y1="9" x2="23" y2="15" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" className="w-4 h-4 fill-none stroke-current" strokeWidth="2">
                  <path d="M11 5L6 9H2v6h4l5 4V5z" />
                  <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                  <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
                </svg>
              )}
            </button>

            <button
              type="button"
              tabIndex={-1}
              aria-label="重新开始"
              title="重开 [R]"
              onClick={(e) => {
                e.currentTarget.blur();
                onRestart();
              }}
              className="w-9 h-9 bg-[#0d121c]/90 hover:bg-slate-800 text-slate-200 border border-slate-200/20 flex items-center justify-center transition-colors cursor-pointer"
            >
              <svg viewBox="0 0 24 24" className="w-4 h-4 fill-none stroke-current" strokeWidth="2">
                <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                <path d="M3 3v5h5" />
              </svg>
            </button>

            <button
              type="button"
              tabIndex={-1}
              aria-label="暂停游戏"
              title="暂停 [Esc / P]"
              onClick={(e) => {
                e.currentTarget.blur();
                onPause();
              }}
              className="w-9 h-9 bg-[#0d121c]/90 hover:bg-slate-800 text-slate-200 border border-slate-200/20 flex items-center justify-center transition-colors cursor-pointer"
            >
              <svg viewBox="0 0 24 24" className="w-4 h-4 fill-current">
                <rect x="6" y="5" width="4" height="14" />
                <rect x="14" y="5" width="4" height="14" />
              </svg>
            </button>
          </div>

          {/* Compact Real Spline Track Minimap */}
          <div className="hidden sm:block w-[112px] h-[112px] bg-[#0d121c]/82 border border-slate-200/15 p-1.5">
            <svg viewBox="0 0 100 100" className="w-full h-full" aria-label="赛道小地图">
              <polygon
                points={polylineStr}
                fill="none"
                stroke="rgba(148,163,184,0.35)"
                strokeWidth="5.5"
                strokeLinejoin="round"
              />
              <polygon
                points={polylineStr}
                fill="none"
                stroke="#cbd5e1"
                strokeWidth="2.2"
                strokeLinejoin="round"
              />
              {hud.minimapRivals.map((r) => (
                <circle
                  key={r.id}
                  cx={r.x}
                  cy={r.y}
                  r="3.2"
                  fill={r.color}
                  stroke="#0f172a"
                  strokeWidth="1"
                />
              ))}
              <circle
                cx={hud.minimapPlayer.x}
                cy={hud.minimapPlayer.y}
                r="4.5"
                fill="#f59e0b"
                stroke="#ffffff"
                strokeWidth="1.5"
              />
            </svg>
          </div>
        </div>
      </div>

      {/* Transient Center-Top Event / Wrong-Way Callout (never obstructs central driving sightline) */}
      <div className="fixed top-28 sm:top-20 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1.5 pointer-events-none">
        {hud.wrongWay && (
          <div className="px-4 py-1 bg-red-600/95 text-white font-bold text-sm tracking-widest border border-red-300">
            逆行警告 · WRONG WAY
          </div>
        )}
        {hud.bannerText && (
          <div className="px-4 py-1 bg-[#0d121c]/90 text-amber-400 font-bold text-sm tracking-wider border border-amber-400/50 whitespace-nowrap">
            {hud.bannerText}
          </div>
        )}
        {hud.driftCombo > 0 && (
          <div className="px-3.5 py-0.5 bg-[#0d121c]/88 border border-amber-400/60 text-amber-300 font-mono-num text-base font-bold">
            漂移连击 +{hud.driftCombo}
          </div>
        )}
      </div>

      {/* Bottom Row: Mobile Touch Controls (sm:hidden) + Automotive Speedometer/Nitro Cluster */}
      <div className="flex items-end justify-between gap-2">
        {/* Mobile Touch Steering */}
        <div className="flex sm:hidden items-center gap-2 pointer-events-auto">
          <button
            type="button"
            aria-label="向左转"
            onPointerDown={() => onTouchControl({ steer: 1 })}
            onPointerUp={() => onTouchControl({ steer: 0 })}
            onPointerLeave={() => onTouchControl({ steer: 0 })}
            className="w-13 h-13 bg-[#0d121c]/88 border border-slate-200/25 text-slate-100 font-bold text-lg active:bg-amber-500 active:text-slate-950"
          >
            ◀
          </button>
          <button
            type="button"
            aria-label="向右转"
            onPointerDown={() => onTouchControl({ steer: -1 })}
            onPointerUp={() => onTouchControl({ steer: 0 })}
            onPointerLeave={() => onTouchControl({ steer: 0 })}
            className="w-13 h-13 bg-[#0d121c]/88 border border-slate-200/25 text-slate-100 font-bold text-lg active:bg-amber-500 active:text-slate-950"
          >
            ▶
          </button>
        </div>

        <div className="hidden sm:block" />

        {/* Bottom-Right: Automotive Digital Speedometer, Gear, RPM & Nitro Cluster */}
        <div className="flex flex-col-reverse sm:flex-row items-end gap-2">
          {/* Mobile Pedals */}
          <div className="flex sm:hidden items-center gap-2 pointer-events-auto">
            <button
              type="button"
              aria-label="刹车漂移"
              onPointerDown={() => onTouchControl({ handbrake: true })}
              onPointerUp={() => onTouchControl({ handbrake: false })}
              onPointerLeave={() => onTouchControl({ handbrake: false })}
              className="h-13 px-3.5 bg-[#0d121c]/88 border border-red-400/40 text-red-300 font-bold text-xs active:bg-red-500 active:text-white"
            >
              漂移
            </button>
            <button
              type="button"
              aria-label="油门加速"
              onPointerDown={() => onTouchControl({ throttle: 1 })}
              onPointerUp={() => onTouchControl({ throttle: 0 })}
              onPointerLeave={() => onTouchControl({ throttle: 0 })}
              className="h-13 px-4 bg-amber-500/90 border border-amber-300 text-slate-950 font-bold text-sm active:bg-amber-400"
            >
              油门
            </button>
          </div>

          <div
            className="bg-[#0d121c]/88 border border-slate-200/15 px-3 sm:px-4 py-2.5 sm:py-3 min-w-[164px] sm:min-w-[204px] shadow-[0_6px_18px_rgba(0,0,0,0.5)]"
            style={{ borderRight: '3px solid #f59e0b' }}
          >
            {/* Segmented RPM Tachometer Strip */}
            <div className="flex items-center gap-1 mb-2" aria-hidden="true">
              {Array.from({ length: rpmSegments }).map((_, idx) => {
                const active = idx < filledSegments;
                const bg = !active
                  ? 'bg-slate-700/60'
                  : idx >= 11
                    ? 'bg-red-500'
                    : idx >= 8
                      ? 'bg-amber-400'
                      : 'bg-sky-400';
                return <div key={idx} className={`h-2 flex-1 ${bg}`} />;
              })}
            </div>

            <div className="flex items-baseline justify-between gap-3">
              <div className="flex items-baseline gap-1.5">
                <span
                  data-testid="hud-speed"
                  className="font-mono-num text-4xl font-bold text-slate-50 leading-none"
                >
                  {hud.speedKmh}
                </span>
                <span className="text-[11px] font-semibold tracking-wider text-slate-400">
                  KM/H
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <span className="text-[10px] uppercase tracking-wider text-slate-400">档位</span>
                <span className="w-7 h-7 bg-amber-500 text-slate-950 font-mono-num font-bold text-base flex items-center justify-center">
                  {hud.gear === 0 ? 'R' : hud.gear}
                </span>
              </div>
            </div>

            {/* Nitro Boost Bar with Trailing Drain Ghost */}
            <div className="mt-2.5">
              <div className="flex items-center justify-between text-[10px] tracking-wider uppercase text-slate-400 mb-1">
                <span>氮气 NITRO [SHIFT]</span>
                <span className="font-mono-num text-sky-300">{hud.nitro}%</span>
              </div>
              <div className="relative h-2 bg-slate-800 overflow-hidden">
                <div
                  className="absolute inset-y-0 left-0 bg-amber-300/45 transition-all duration-300"
                  style={{ width: `${Math.max(hud.nitro, Math.round(ghostNitroRef.current))}%` }}
                />
                <div
                  className={`absolute inset-y-0 left-0 ${
                    hud.isBoosting ? 'bg-cyan-300' : 'bg-sky-500'
                  }`}
                  style={{ width: `${hud.nitro}%` }}
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
