import React from 'react';
import { BlenderModelMeta } from '../game/types';

interface TitleOverlayProps {
  onStart: () => void;
  onOpenWorkshop: () => void;
  carMeta: BlenderModelMeta;
  trackMeta: BlenderModelMeta;
}

export const TitleOverlay: React.FC<TitleOverlayProps> = ({
  onStart,
  onOpenWorkshop,
  carMeta,
  trackMeta,
}) => {
  return (
    <div
      className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between p-6 sm:p-10"
      style={{
        background:
          'linear-gradient(95deg, rgba(10, 14, 22, 0.84) 0%, rgba(10, 14, 22, 0.48) 38%, rgba(10, 14, 22, 0.0) 68%)',
      }}
    >
      {/* Top-left subtle model binding readout */}
      <div className="flex items-center gap-3 text-xs tracking-wider text-slate-300/90 font-mono-num">
        <span className="px-2 py-0.5 bg-[#0f141e]/85 border border-slate-200/15 text-amber-400">
          glTF 2.0 / BLENDER
        </span>
        <span className="truncate max-w-[260px] hud-stroke">
          {carMeta.fileName} · {trackMeta.fileName}
        </span>
      </div>

      {/* Left-third hero title lockup & primary CTAs */}
      <div className="max-w-md pointer-events-auto my-auto">
        {/* Bespoke inline SVG automotive crest & title lockup */}
        <svg
          viewBox="0 0 360 112"
          className="w-full max-w-[340px] h-auto mb-5 drop-shadow-[0_6px_18px_rgba(0,0,0,0.65)]"
          role="img"
          aria-label="极速工坊 APEX GT 3D"
        >
          {/* Accent racing parallelogram crest */}
          <polygon points="4,14 22,14 14,56 0,56" fill="#f59e0b" />
          <polygon points="26,14 34,14 26,56 18,56" fill="#d92b3a" />
          {/* Checkered micro grid */}
          <rect x="44" y="14" width="6" height="6" fill="#f8fafc" />
          <rect x="50" y="20" width="6" height="6" fill="#f8fafc" />
          <rect x="56" y="14" width="6" height="6" fill="#f8fafc" />
          <text
            x="70"
            y="24"
            fill="#cbd5e1"
            fontSize="11"
            fontWeight="700"
            letterSpacing="4"
            fontFamily="Chakra Petch, sans-serif"
          >
            BLENDER 3D CIRCUIT
          </text>
          <text
            x="42"
            y="62"
            fill="#f8fafc"
            fontSize="40"
            fontWeight="900"
            letterSpacing="2"
            fontFamily="Noto Sans SC, Chakra Petch, sans-serif"
          >
            极速工坊
          </text>
          <line x1="42" y1="74" x2="310" y2="74" stroke="#f59e0b" strokeWidth="2.5" />
          <text
            x="42"
            y="98"
            fill="#f59e0b"
            fontSize="18"
            fontWeight="700"
            letterSpacing="6"
            fontFamily="Chakra Petch, sans-serif"
          >
            APEX GT · 3D STUDIO
          </text>
        </svg>

        <div className="flex flex-wrap items-center gap-3 mt-2">
          <button
            type="button"
            data-start="true"
            onClick={(e) => {
              e.currentTarget.blur();
              onStart();
            }}
            className="px-7 py-3.5 bg-amber-500 hover:bg-amber-400 active:bg-amber-600 text-slate-950 font-bold tracking-wider text-base transition-colors cursor-pointer shadow-[0_6px_22px_rgba(245,158,11,0.35)] border border-amber-300/60"
            style={{ clipPath: 'polygon(10px 0, 100% 0, calc(100% - 10px) 100%, 0 100%)' }}
          >
            开始驾驶
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenWorkshop();
            }}
            className="px-5 py-3.5 bg-[#121824]/90 hover:bg-[#1c2536] text-slate-100 font-semibold tracking-wide text-sm border border-slate-200/20 hover:border-amber-400/60 transition-colors cursor-pointer"
          >
            Blender 模型与材质工坊
          </button>
        </div>
      </div>

      {/* Single flat bottom control-hint line */}
      <div className="text-xs sm:text-sm text-slate-200/90 tracking-wide hud-stroke">
        WASD / 方向键 驾驶 · Space 手刹漂移 · Shift 氮气加速 · C 切换视角 · B Blender 工坊 · Esc 暂停
      </div>
    </div>
  );
};
