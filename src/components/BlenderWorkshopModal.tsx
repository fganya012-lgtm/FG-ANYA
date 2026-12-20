import React, { useRef, useState } from 'react';
import { generateBlenderPythonScript } from '../game/blenderPipeline';
import {
  BlenderModelMeta,
  CarMaterialConfig,
  FinishPresetId,
  LightingConfig,
  LightingPresetId,
} from '../game/types';
import { LIGHTING_PRESETS } from '../three/lightingRig';
import { GoogleDriveTab } from './GoogleDriveTab';

interface BlenderWorkshopModalProps {
  carMeta: BlenderModelMeta;
  trackMeta: BlenderModelMeta;
  carMaterial: CarMaterialConfig;
  lighting: LightingConfig;
  onClose: () => void;
  onUpdateCarMaterial: (next: CarMaterialConfig) => void;
  onUpdateLighting: (next: LightingConfig) => void;
  onImportCarGlb: (file: File) => Promise<void>;
  onResetCar: () => void;
  onImportTrackGlb: (file: File) => Promise<void>;
  onResetTrack: () => void;
  onExportCarGlb: () => Promise<void>;
  onExportTrackGlb: () => Promise<void>;
  onLoadCarBuffer: (buffer: ArrayBuffer, fileName: string) => Promise<void>;
  onLoadTrackBuffer: (buffer: ArrayBuffer, fileName: string) => Promise<void>;
  onGetCarGlbBuffer: () => Promise<ArrayBuffer>;
  onGetTrackGlbBuffer: () => Promise<ArrayBuffer>;
}

type WorkshopTab = 'import' | 'drive' | 'material' | 'lighting';

const PAINT_SWATCHES = [
  { name: '法拉利红', hex: '#d92b3a' },
  { name: '深海钴蓝', hex: '#2563eb' },
  { name: '赛车琥珀', hex: '#f59e0b' },
  { name: '翡翠竞速绿', hex: '#10b981' },
  { name: '冰川银白', hex: '#e2e8f0' },
  { name: '黑曜碳灰', hex: '#1e2430' },
  { name: '极光紫', hex: '#7c3aed' },
  { name: '熔岩橙', hex: '#ea580c' },
];

const FINISH_PRESETS: Array<{
  id: FinishPresetId;
  label: string;
  metalness: number;
  roughness: number;
  clearcoat: number;
}> = [
  { id: 'metallic', label: '金属车漆', metalness: 0.72, roughness: 0.24, clearcoat: 0.92 },
  { id: 'pearlescent', label: '珠光清漆', metalness: 0.45, roughness: 0.14, clearcoat: 1.0 },
  { id: 'matte', label: '哑光磨砂', metalness: 0.22, roughness: 0.74, clearcoat: 0.08 },
  { id: 'carbon', label: '竞速碳纤', metalness: 0.35, roughness: 0.38, clearcoat: 0.75 },
];

export const BlenderWorkshopModal: React.FC<BlenderWorkshopModalProps> = ({
  carMeta,
  trackMeta,
  carMaterial,
  lighting,
  onClose,
  onUpdateCarMaterial,
  onUpdateLighting,
  onImportCarGlb,
  onResetCar,
  onImportTrackGlb,
  onResetTrack,
  onExportCarGlb,
  onExportTrackGlb,
  onLoadCarBuffer,
  onLoadTrackBuffer,
  onGetCarGlbBuffer,
  onGetTrackGlbBuffer,
}) => {
  const [activeTab, setActiveTab] = useState<WorkshopTab>('import');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const carFileInputRef = useRef<HTMLInputElement | null>(null);
  const trackFileInputRef = useRef<HTMLInputElement | null>(null);

  const handleCarFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await onImportCarGlb(file);
      setStatusMsg(`已成功加载 Blender 汽车模型：${file.name}`);
    } catch (err) {
      setErrorMsg(`汽车模型解析失败，请确认导出为标准 glTF 2.0 (.glb/.gltf)：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleTrackFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await onImportTrackGlb(file);
      setStatusMsg(`已成功加载 Blender 赛道场景：${file.name}`);
    } catch (err) {
      setErrorMsg(`赛道模型解析失败，请确认导出为标准 glTF 2.0 (.glb/.gltf)：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadBlenderScript = () => {
    const script = generateBlenderPythonScript();
    const blob = new Blob([script], { type: 'text/x-python;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'apex_gt_blender_modeling.py';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setStatusMsg('已下载 Blender Python 自动化建模脚本 (.py)');
  };

  const handleExport = async (kind: 'car' | 'track') => {
    setBusy(true);
    setErrorMsg(null);
    try {
      if (kind === 'car') {
        await onExportCarGlb();
        setStatusMsg('已导出汽车模型模板 apex_car_template.glb，可直接拖入 Blender 编辑！');
      } else {
        await onExportTrackGlb();
        setStatusMsg('已导出赛道场景模板 apex_track_template.glb，可直接拖入 Blender 编辑！');
      }
    } catch (err) {
      setErrorMsg(`导出失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const handlePresetLighting = (preset: LightingPresetId) => {
    const pal = LIGHTING_PRESETS[preset];
    onUpdateLighting({
      ...lighting,
      preset,
      sunElevation: pal.defaultElevation,
      sunAzimuth: pal.defaultAzimuth,
      exposure: pal.defaultExposure,
    });
  };

  return (
    <div
      role="dialog"
      aria-label="Blender 3D 建模与材质灯光工坊"
      className="fixed left-4 top-4 bottom-4 z-30 w-[min(430px,calc(100vw-32px))] bg-[#0d121c]/95 border border-slate-200/20 shadow-[0_14px_40px_rgba(0,0,0,0.7)] flex flex-col text-slate-100 pointer-events-auto"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3.5 border-b border-slate-200/15 bg-[#111827]">
        <div>
          <h2 className="font-display font-bold text-base tracking-wide text-amber-400">
            BLENDER 3D 建模工坊
          </h2>
          <p className="text-[11px] text-slate-400">
            实时导入 .GLB 模型 · 调节 PBR 车漆材质与场景灯光
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭 Blender 工坊"
          className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 border border-slate-200/15 cursor-pointer"
        >
          完成并返回
        </button>
      </div>

      {/* 4-Tab Switcher */}
      <div role="tablist" className="grid grid-cols-4 border-b border-slate-200/15 bg-[#0b1018]">
        {[
          { id: 'import' as const, label: '本地 .GLB' },
          { id: 'drive' as const, label: '云端 Drive' },
          { id: 'material' as const, label: '材质 PBR' },
          { id: 'lighting' as const, label: '灯光渲染' },
        ].map((tab) => {
          const selected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setActiveTab(tab.id)}
              className={`py-2.5 text-xs font-bold tracking-wide transition-colors cursor-pointer border-b-2 ${
                selected
                  ? 'text-amber-400 border-amber-400 bg-[#131b29]'
                  : 'text-slate-400 border-transparent hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Scrollable Tab Content */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {statusMsg && (
          <div className="px-3 py-2 bg-emerald-950/85 border border-emerald-500/40 text-emerald-200 text-xs">
            {statusMsg}
          </div>
        )}
        {errorMsg && (
          <div className="px-3 py-2 bg-red-950/90 border border-red-500/50 text-red-200 text-xs">
            {errorMsg}
          </div>
        )}

        {/* TAB 1: Blender GLB Import / Export */}
        {activeTab === 'import' && (
          <>
            {/* Car Model Slot */}
            <section className="p-3.5 bg-[#121927] border border-slate-200/12 space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-slate-200 tracking-wide">
                  1. 3D 汽车模型 (glTF / GLB)
                </h3>
                <span className="text-[10px] font-mono-num px-1.5 py-0.5 bg-slate-800 text-amber-300">
                  {carMeta.source === 'custom' ? '自定义导入' : '内置模板'}
                </span>
              </div>

              <div className="text-[11px] font-mono-num text-slate-300 space-y-0.5">
                <div className="truncate text-slate-100">{carMeta.fileName}</div>
                <div className="text-slate-400">
                  网格 {carMeta.meshCount} · 三角面 {carMeta.triangleCount.toLocaleString()} · 识别车轮{' '}
                  {carMeta.detectedWheels}/4
                </div>
              </div>

              <input
                ref={carFileInputRef}
                type="file"
                accept=".glb,.gltf"
                onChange={handleCarFileChange}
                className="hidden"
                aria-label="选择 Blender 汽车 GLB 文件"
              />
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => carFileInputRef.current?.click()}
                  className="flex-1 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-50"
                >
                  导入 Blender 汽车 (.glb)
                </button>
                {carMeta.source === 'custom' && (
                  <button
                    type="button"
                    onClick={onResetCar}
                    className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs border border-slate-200/15 cursor-pointer"
                  >
                    恢复默认
                  </button>
                )}
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                命名提示：在 Blender 中将 4 个车轮命名为 <code className="text-amber-300">Wheel_FL/FR/RL/RR</code>、车身命名为{' '}
                <code className="text-amber-300">Body_Chassis</code>，导入后自动适配转向、滚动与车漆变色。
              </p>
            </section>

            {/* Track Scene Slot */}
            <section className="p-3.5 bg-[#121927] border border-slate-200/12 space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-slate-200 tracking-wide">
                  2. 3D 赛道场景 (glTF / GLB)
                </h3>
                <span className="text-[10px] font-mono-num px-1.5 py-0.5 bg-slate-800 text-sky-300">
                  {trackMeta.source === 'custom' ? '自定义赛道' : '内置赛道'}
                </span>
              </div>

              <div className="text-[11px] font-mono-num text-slate-300 space-y-0.5">
                <div className="truncate text-slate-100">{trackMeta.fileName}</div>
                <div className="text-slate-400">
                  网格 {trackMeta.meshCount} · 三角面 {trackMeta.triangleCount.toLocaleString()} · 检查点{' '}
                  {trackMeta.detectedCheckpoints ?? 0}
                </div>
              </div>

              <input
                ref={trackFileInputRef}
                type="file"
                accept=".glb,.gltf"
                onChange={handleTrackFileChange}
                className="hidden"
                aria-label="选择 Blender 赛道 GLB 文件"
              />
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => trackFileInputRef.current?.click()}
                  className="flex-1 py-2 bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-50"
                >
                  导入 Blender 赛道 (.glb)
                </button>
                {trackMeta.source === 'custom' && (
                  <button
                    type="button"
                    onClick={onResetTrack}
                    className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs border border-slate-200/15 cursor-pointer"
                  >
                    恢复默认
                  </button>
                )}
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                命名提示：赛道地面包含 <code className="text-sky-300">Road</code> 或{' '}
                <code className="text-sky-300">Track</code> 即可自动启用射线贴地物理与阴影接收。
              </p>
            </section>

            {/* Blender Bridge Tools: Export GLB & Download Python Script */}
            <section className="p-3.5 bg-[#121927] border border-slate-200/12 space-y-2.5">
              <h3 className="text-xs font-bold text-slate-200 tracking-wide">
                3. Blender 协作工具包
              </h3>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleExport('car')}
                  className="py-2 px-2.5 bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium border border-slate-200/15 cursor-pointer"
                >
                  导出汽车模板 .GLB
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleExport('track')}
                  className="py-2 px-2.5 bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium border border-slate-200/15 cursor-pointer"
                >
                  导出赛道模板 .GLB
                </button>
              </div>
              <button
                type="button"
                onClick={handleDownloadBlenderScript}
                className="w-full py-2 bg-[#1c2436] hover:bg-[#253149] text-amber-300 text-xs font-semibold border border-amber-400/35 cursor-pointer"
              >
                下载 Blender Python 建模脚本 (.py)
              </button>
            </section>
          </>
        )}

        {/* TAB 2: Google Drive Cloud Model Library */}
        {activeTab === 'drive' && (
          <GoogleDriveTab
            onLoadCarBuffer={onLoadCarBuffer}
            onLoadTrackBuffer={onLoadTrackBuffer}
            onGetCarGlbBuffer={onGetCarGlbBuffer}
            onGetTrackGlbBuffer={onGetTrackGlbBuffer}
          />
        )}

        {/* TAB 3: Live PBR Material Studio */}
        {activeTab === 'material' && (
          <>
            <section className="p-3.5 bg-[#121927] border border-slate-200/12 space-y-3">
              <h3 className="text-xs font-bold text-slate-200 tracking-wide">车身主漆颜色</h3>
              <div className="grid grid-cols-4 gap-2">
                {PAINT_SWATCHES.map((swatch) => {
                  const active = carMaterial.paintColor.toLowerCase() === swatch.hex.toLowerCase();
                  return (
                    <button
                      key={swatch.hex}
                      type="button"
                      onClick={() => onUpdateCarMaterial({ ...carMaterial, paintColor: swatch.hex })}
                      className={`p-1.5 border text-left transition-colors cursor-pointer ${
                        active
                          ? 'border-amber-400 bg-slate-800'
                          : 'border-slate-200/15 bg-[#0e1420] hover:border-slate-200/40'
                      }`}
                    >
                      <div
                        className="w-full h-5 mb-1 border border-white/15"
                        style={{ backgroundColor: swatch.hex }}
                      />
                      <div className="text-[10px] text-slate-200 truncate">{swatch.name}</div>
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="p-3.5 bg-[#121927] border border-slate-200/12 space-y-3">
              <h3 className="text-xs font-bold text-slate-200 tracking-wide">PBR 表面质感预设</h3>
              <div className="grid grid-cols-2 gap-2">
                {FINISH_PRESETS.map((preset) => {
                  const active = carMaterial.finish === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() =>
                        onUpdateCarMaterial({
                          ...carMaterial,
                          finish: preset.id,
                          metalness: preset.metalness,
                          roughness: preset.roughness,
                          clearcoat: preset.clearcoat,
                        })
                      }
                      className={`py-2 px-3 text-xs font-semibold border cursor-pointer ${
                        active
                          ? 'bg-amber-500 text-slate-950 border-amber-300'
                          : 'bg-[#0e1420] text-slate-200 border-slate-200/15 hover:border-slate-200/40'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              {/* Fine PBR sliders */}
              <div className="space-y-2.5 pt-2">
                <label className="block">
                  <div className="flex justify-between text-[11px] text-slate-300 mb-1">
                    <span>金属度 Metalness</span>
                    <span className="font-mono-num text-amber-300">{carMaterial.metalness.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.02"
                    value={carMaterial.metalness}
                    onChange={(e) =>
                      onUpdateCarMaterial({ ...carMaterial, metalness: parseFloat(e.target.value) })
                    }
                    className="w-full studio-slider"
                  />
                </label>

                <label className="block">
                  <div className="flex justify-between text-[11px] text-slate-300 mb-1">
                    <span>粗糙度 Roughness</span>
                    <span className="font-mono-num text-amber-300">{carMaterial.roughness.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min="0.05"
                    max="0.95"
                    step="0.02"
                    value={carMaterial.roughness}
                    onChange={(e) =>
                      onUpdateCarMaterial({ ...carMaterial, roughness: parseFloat(e.target.value) })
                    }
                    className="w-full studio-slider"
                  />
                </label>

                <label className="block">
                  <div className="flex justify-between text-[11px] text-slate-300 mb-1">
                    <span>清漆层 Clearcoat</span>
                    <span className="font-mono-num text-amber-300">{carMaterial.clearcoat.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.02"
                    value={carMaterial.clearcoat}
                    onChange={(e) =>
                      onUpdateCarMaterial({ ...carMaterial, clearcoat: parseFloat(e.target.value) })
                    }
                    className="w-full studio-slider"
                  />
                </label>

                <label className="block">
                  <div className="flex justify-between text-[11px] text-slate-300 mb-1">
                    <span>IBL 环境反射强度</span>
                    <span className="font-mono-num text-amber-300">{carMaterial.envIntensity.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min="0.2"
                    max="2.2"
                    step="0.05"
                    value={carMaterial.envIntensity}
                    onChange={(e) =>
                      onUpdateCarMaterial({
                        ...carMaterial,
                        envIntensity: parseFloat(e.target.value),
                      })
                    }
                    className="w-full studio-slider"
                  />
                </label>
              </div>
            </section>
          </>
        )}

        {/* TAB 3: Lighting & Render Inspector */}
        {activeTab === 'lighting' && (
          <>
            <section className="p-3.5 bg-[#121927] border border-slate-200/12 space-y-3">
              <h3 className="text-xs font-bold text-slate-200 tracking-wide">环境光与时段预设</h3>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: 'daylight' as const, label: '正午晴空' },
                  { id: 'sunset' as const, label: '黄金日落' },
                  { id: 'twilight' as const, label: '海岸暮色' },
                ].map((item) => {
                  const active = lighting.preset === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handlePresetLighting(item.id)}
                      className={`py-2 px-2 text-xs font-semibold border cursor-pointer ${
                        active
                          ? 'bg-amber-500 text-slate-950 border-amber-300'
                          : 'bg-[#0e1420] text-slate-200 border-slate-200/15 hover:border-slate-200/40'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>

              <div className="space-y-2.5 pt-1">
                <label className="block">
                  <div className="flex justify-between text-[11px] text-slate-300 mb-1">
                    <span>太阳高度角 (Directional Light)</span>
                    <span className="font-mono-num text-amber-300">{Math.round(lighting.sunElevation)}°</span>
                  </div>
                  <input
                    type="range"
                    min="10"
                    max="75"
                    step="1"
                    value={lighting.sunElevation}
                    onChange={(e) =>
                      onUpdateLighting({ ...lighting, sunElevation: parseFloat(e.target.value) })
                    }
                    className="w-full studio-slider"
                  />
                </label>

                <label className="block">
                  <div className="flex justify-between text-[11px] text-slate-300 mb-1">
                    <span>太阳方位角</span>
                    <span className="font-mono-num text-amber-300">{Math.round(lighting.sunAzimuth)}°</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="360"
                    step="2"
                    value={lighting.sunAzimuth}
                    onChange={(e) =>
                      onUpdateLighting({ ...lighting, sunAzimuth: parseFloat(e.target.value) })
                    }
                    className="w-full studio-slider"
                  />
                </label>

                <label className="block">
                  <div className="flex justify-between text-[11px] text-slate-300 mb-1">
                    <span>ACES 电影级曝光度</span>
                    <span className="font-mono-num text-amber-300">{lighting.exposure.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min="0.7"
                    max="1.6"
                    step="0.04"
                    value={lighting.exposure}
                    onChange={(e) =>
                      onUpdateLighting({ ...lighting, exposure: parseFloat(e.target.value) })
                    }
                    className="w-full studio-slider"
                  />
                </label>
              </div>
            </section>

            <section className="p-3.5 bg-[#121927] border border-slate-200/12 space-y-2.5">
              <h3 className="text-xs font-bold text-slate-200 tracking-wide">建模检视选项</h3>
              <label className="flex items-center justify-between text-xs text-slate-200 cursor-pointer py-1">
                <span>实时平行光柔和阴影 (PCFSoftShadow)</span>
                <input
                  type="checkbox"
                  checked={lighting.shadowsEnabled}
                  onChange={(e) =>
                    onUpdateLighting({ ...lighting, shadowsEnabled: e.target.checked })
                  }
                  className="accent-amber-500 w-4 h-4 cursor-pointer"
                />
              </label>

              <label className="flex items-center justify-between text-xs text-slate-200 cursor-pointer py-1">
                <span>网格线框拓扑检视 (Wireframe)</span>
                <input
                  type="checkbox"
                  checked={lighting.wireframe}
                  onChange={(e) => onUpdateLighting({ ...lighting, wireframe: e.target.checked })}
                  className="accent-amber-500 w-4 h-4 cursor-pointer"
                />
              </label>
            </section>
          </>
        )}
      </div>
    </div>
  );
};
