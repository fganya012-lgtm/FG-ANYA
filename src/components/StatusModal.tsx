import React from 'react';
import { GamePhase, HudSnapshot, RaceResultSnapshot } from '../game/types';
import { formatRaceTime } from './GameHud';

interface StatusModalProps {
  phase: GamePhase;
  hud: HudSnapshot;
  result: RaceResultSnapshot | null;
  onResume: () => void;
  onRestart: () => void;
  onOpenWorkshop: () => void;
  onReturnTitle: () => void;
}

export const StatusModal: React.FC<StatusModalProps> = ({
  phase,
  hud,
  result,
  onResume,
  onRestart,
  onOpenWorkshop,
  onReturnTitle,
}) => {
  if (phase !== 'paused' && phase !== 'gameover') return null;

  const isVictory = phase === 'gameover';

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-[#070b12]/72 pointer-events-auto">
      <div
        role="dialog"
        aria-label={isVictory ? '比赛完成结算' : '游戏已暂停'}
        className="w-full max-w-md bg-[#0e1420] border border-slate-200/20 shadow-[0_18px_48px_rgba(0,0,0,0.75)] overflow-hidden"
      >
        {/* Top accent bar */}
        <div className="h-1.5 bg-amber-500" />

        <div className="p-6">
          <div className="text-xs font-mono-num tracking-widest uppercase text-amber-400 mb-1">
            {isVictory ? 'CHECKERED FLAG · 冲线结算' : 'RACE PAUSED · 暂停'}
          </div>
          <h2 className="font-display text-2xl font-bold text-slate-50 mb-5">
            {isVictory
              ? result?.position === 1
                ? '冠军完赛！极速制霸'
                : `完赛名次 第 ${result?.position ?? hud.position} 名`
              : '比赛暂停中'}
          </h2>

          {/* 3 Tabular-Nums Stat Tiles */}
          <div className="grid grid-cols-3 gap-2.5 mb-6">
            <div className="bg-[#141c2c] border border-slate-200/12 p-3">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">总用时</div>
              <div className="font-mono-num text-base font-bold text-slate-100 mt-1">
                {formatRaceTime(result?.totalTimeMs ?? hud.raceTimeMs)}
              </div>
            </div>

            <div className="bg-[#141c2c] border border-slate-200/12 p-3">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">最快单圈</div>
              <div className="font-mono-num text-base font-bold text-sky-300 mt-1">
                {result?.bestLapMs ?? hud.bestLapMs
                  ? formatRaceTime((result?.bestLapMs ?? hud.bestLapMs)!)
                  : '--:--.-'}
              </div>
            </div>

            <div className="bg-[#141c2c] border border-slate-200/12 p-3">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">漂移总分</div>
              <div className="font-mono-num text-base font-bold text-amber-300 mt-1">
                {result?.driftScore ?? hud.totalDriftScore}
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-2.5">
            {!isVictory ? (
              <button
                type="button"
                onClick={onResume}
                className="w-full py-3 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm tracking-wider cursor-pointer"
              >
                继续驾驶
              </button>
            ) : (
              <button
                type="button"
                data-start="true"
                onClick={onRestart}
                className="w-full py-3 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm tracking-wider cursor-pointer"
              >
                再来一局
              </button>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={onOpenWorkshop}
                className="py-2.5 bg-[#172133] hover:bg-[#1f2d45] text-amber-300 text-xs font-semibold border border-amber-400/30 cursor-pointer"
              >
                Blender 工坊
              </button>
              <button
                type="button"
                onClick={isVictory ? onReturnTitle : onRestart}
                className="py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-200/15 cursor-pointer"
              >
                {isVictory ? '返回主界面' : '重新开始'}
              </button>
            </div>

            {!isVictory && (
              <button
                type="button"
                onClick={onReturnTitle}
                className="w-full py-2 text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                返回标题画面
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
