import React, { useCallback, useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  clearCachedToken,
  getAccessToken,
  googleSignIn,
  initAuth,
  logout,
} from '../services/googleAuth';
import {
  APP_FOLDER_NAME,
  DriveApiError,
  DriveFileItem,
  deleteDriveFile,
  downloadDriveFileBuffer,
  formatDriveFileSize,
  isGlbOrGltfFile,
  listDriveFiles,
  uploadGlbToDrive,
} from '../services/googleDrive';
import { GoogleSignInButton } from './GoogleSignInButton';

interface GoogleDriveTabProps {
  onLoadCarBuffer: (buffer: ArrayBuffer, fileName: string) => Promise<void>;
  onLoadTrackBuffer: (buffer: ArrayBuffer, fileName: string) => Promise<void>;
  onGetCarGlbBuffer: () => Promise<ArrayBuffer>;
  onGetTrackGlbBuffer: () => Promise<ArrayBuffer>;
}

function formatShortDate(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

export const GoogleDriveTab: React.FC<GoogleDriveTabProps> = ({
  onLoadCarBuffer,
  onLoadTrackBuffer,
  onGetCarGlbBuffer,
  onGetTrackGlbBuffer,
}) => {
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [files, setFiles] = useState<DriveFileItem[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [only3dModels, setOnly3dModels] = useState(true);
  const [searchText, setSearchText] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<DriveFileItem | null>(null);

  const localUploadRef = useRef<HTMLInputElement | null>(null);

  const handleApiError = useCallback((err: unknown, fallback: string) => {
    if (err instanceof DriveApiError && err.status === 401) {
      clearCachedToken();
      setNeedsAuth(true);
      setAuthNotice('Google Drive 登录会话已过期，请重新登录以继续访问云端文件。');
      return;
    }
    const message = err instanceof Error ? err.message : String(err);
    setErrorMsg(`${fallback}：${message}`);
  }, []);

  const refreshFiles = useCallback(
    async (opts?: { only3d?: boolean; search?: string; tokenOverride?: string }) => {
      const token = opts?.tokenOverride ?? (await getAccessToken());
      if (!token) {
        setNeedsAuth(true);
        return;
      }
      setLoadingFiles(true);
      setErrorMsg(null);
      try {
        const items = await listDriveFiles(token, {
          only3dModels: opts?.only3d ?? only3dModels,
          searchText: opts?.search ?? searchText,
        });
        setFiles(items);
      } catch (err) {
        handleApiError(err, '读取云端文件列表失败');
      } finally {
        setLoadingFiles(false);
      }
    },
    [only3dModels, searchText, handleApiError]
  );

  useEffect(() => {
    const unsubscribe = initAuth(
      (signedInUser, accessToken) => {
        setUser(signedInUser);
        setNeedsAuth(false);
        setIsCheckingAuth(false);
        refreshFiles({ tokenOverride: accessToken });
      },
      () => {
        setUser(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
        setFiles([]);
      }
    );
    return unsubscribe;
  }, [refreshFiles]);

  const handleSignIn = async () => {
    setIsLoggingIn(true);
    setAuthNotice(null);
    setErrorMsg(null);
    try {
      const { user: signedInUser, accessToken } = await googleSignIn();
      setUser(signedInUser);
      setNeedsAuth(false);
      setStatusMsg(`已连接 Google Drive：${signedInUser.email ?? signedInUser.displayName ?? ''}`);
      await refreshFiles({ tokenOverride: accessToken });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setAuthNotice(`授权未完成或弹窗被拦截，请允许弹窗后重试。（${msg}）`);
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleSignOut = async () => {
    await logout();
    setUser(null);
    setNeedsAuth(true);
    setFiles([]);
    setStatusMsg(null);
    setErrorMsg(null);
  };

  const handleUploadTemplate = async (kind: 'car' | 'track') => {
    const token = await getAccessToken();
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    setBusyAction(`upload-${kind}`);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const buffer = kind === 'car' ? await onGetCarGlbBuffer() : await onGetTrackGlbBuffer();
      const stamp = new Date().toISOString().slice(0, 10);
      const fileName =
        kind === 'car' ? `apex_car_${stamp}.glb` : `apex_track_${stamp}.glb`;
      const uploaded = await uploadGlbToDrive(token, fileName, buffer, 'model/gltf-binary');
      setStatusMsg(`已上传至「${APP_FOLDER_NAME}」：${uploaded.name}`);
      await refreshFiles({ tokenOverride: token });
    } catch (err) {
      handleApiError(err, '上传模板到 Google Drive 失败');
    } finally {
      setBusyAction(null);
    }
  };

  const handleUploadLocalFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const token = await getAccessToken();
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    setBusyAction('upload-local');
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const buffer = await file.arrayBuffer();
      const mime = file.name.toLowerCase().endsWith('.gltf')
        ? 'model/gltf+json'
        : 'model/gltf-binary';
      const uploaded = await uploadGlbToDrive(token, file.name, buffer, mime);
      setStatusMsg(`已上传本地模型至 Google Drive：${uploaded.name}`);
      await refreshFiles({ tokenOverride: token });
    } catch (err) {
      handleApiError(err, '上传本地文件到 Google Drive 失败');
    } finally {
      setBusyAction(null);
    }
  };

  const handleLoadFromDrive = async (item: DriveFileItem, kind: 'car' | 'track') => {
    const token = await getAccessToken();
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    setBusyAction(`load-${item.id}-${kind}`);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const buffer = await downloadDriveFileBuffer(token, item.id);
      if (kind === 'car') {
        await onLoadCarBuffer(buffer, item.name);
        setStatusMsg(`已从 Google Drive 加载汽车模型：${item.name}`);
      } else {
        await onLoadTrackBuffer(buffer, item.name);
        setStatusMsg(`已从 Google Drive 加载赛道场景：${item.name}`);
      }
    } catch (err) {
      handleApiError(err, '从 Google Drive 加载模型失败');
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!pendingDelete) return;
    const target = pendingDelete;
    const token = await getAccessToken();
    if (!token) {
      setPendingDelete(null);
      setNeedsAuth(true);
      return;
    }
    setBusyAction(`delete-${target.id}`);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await deleteDriveFile(token, target.id);
      setPendingDelete(null);
      setStatusMsg(`已从 Google Drive 删除文件：${target.name}`);
      await refreshFiles({ tokenOverride: token });
    } catch (err) {
      setPendingDelete(null);
      handleApiError(err, '删除 Google Drive 文件失败');
    } finally {
      setBusyAction(null);
    }
  };

  if (isCheckingAuth) {
    return (
      <div className="p-6 bg-[#121927] border border-slate-200/12 flex flex-col items-center gap-3 text-slate-300 text-xs">
        <div className="w-6 h-6 border-2 border-amber-400 border-t-transparent rounded-full animate-spin" />
        <span>正在检测 Google 账户连接状态...</span>
      </div>
    );
  }

  if (needsAuth) {
    return (
      <section className="p-5 bg-[#121927] border border-slate-200/15 space-y-4">
        <div className="space-y-1.5">
          <h3 className="text-sm font-bold text-slate-100">连接 Google Drive 云端模型库</h3>
          <p className="text-xs text-slate-300 leading-relaxed">
            登录你的 Google 账户后，可以直接浏览、搜索并从 Google Drive 一键加载 Blender 导出的{' '}
            <code className="text-amber-300">.glb / .gltf</code> 汽车与赛道模型，或将当前模板同步备份至云端{' '}
            <code className="text-sky-300">{APP_FOLDER_NAME}</code> 文件夹。
          </p>
        </div>

        <div className="p-3 bg-[#0e1420] border border-slate-200/10 text-[11px] text-slate-400 space-y-1">
          <div>· 不登录仍可正常游玩游戏及本地导入模型。</div>
          <div>· 仅在你点击操作时访问 Google Drive；删除文件前会弹窗确认。</div>
        </div>

        {authNotice && (
          <div className="px-3 py-2 bg-amber-950/80 border border-amber-500/40 text-amber-200 text-xs">
            {authNotice}
          </div>
        )}

        <div className="pt-1">
          <GoogleSignInButton
            onClick={handleSignIn}
            disabled={isLoggingIn}
            label={isLoggingIn ? '正在授权...' : 'Sign in with Google'}
          />
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-3.5 relative">
      {/* Connected Account Strip */}
      <div className="flex items-center justify-between gap-2 px-3 py-2 bg-[#121927] border border-slate-200/12 text-xs">
        <div className="min-w-0">
          <div className="text-slate-100 font-semibold truncate">
            {user?.displayName || '已连接 Google 账户'}
          </div>
          <div className="text-[11px] text-slate-400 truncate">{user?.email}</div>
        </div>
        <button
          type="button"
          onClick={handleSignOut}
          className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] border border-slate-200/15 cursor-pointer shrink-0"
        >
          退出登录
        </button>
      </div>

      {statusMsg && (
        <div className="px-3 py-2 bg-emerald-950/85 border border-emerald-500/40 text-emerald-200 text-xs">
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div className="px-3 py-2 bg-red-950/90 border border-red-500/50 text-red-200 text-xs flex items-center justify-between gap-2">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => refreshFiles()}
            className="px-2 py-0.5 bg-red-800/80 hover:bg-red-700 text-white text-[11px] shrink-0 cursor-pointer"
          >
            重试
          </button>
        </div>
      )}

      {/* Upload Actions */}
      <section className="p-3 bg-[#121927] border border-slate-200/12 space-y-2">
        <div className="text-xs font-bold text-slate-200">备份 / 上传模型至 Google Drive</div>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => handleUploadTemplate('car')}
            className="py-1.5 px-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[11px] cursor-pointer disabled:opacity-50"
          >
            {busyAction === 'upload-car' ? '上传中...' : '上传当前汽车 .GLB'}
          </button>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => handleUploadTemplate('track')}
            className="py-1.5 px-2 bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-[11px] cursor-pointer disabled:opacity-50"
          >
            {busyAction === 'upload-track' ? '上传中...' : '上传当前赛道 .GLB'}
          </button>
        </div>

        <input
          ref={localUploadRef}
          type="file"
          accept=".glb,.gltf"
          onChange={handleUploadLocalFile}
          className="hidden"
          aria-label="选择本地 Blender 模型上传到 Google Drive"
        />
        <button
          type="button"
          disabled={busyAction !== null}
          onClick={() => localUploadRef.current?.click()}
          className="w-full py-1.5 bg-[#1b2436] hover:bg-[#243047] text-slate-200 text-[11px] font-medium border border-slate-200/15 cursor-pointer disabled:opacity-50"
        >
          {busyAction === 'upload-local' ? '正在上传...' : '选择本地 .glb / .gltf 上传到 Drive'}
        </button>
      </section>

      {/* Search & Filter */}
      <section className="p-3 bg-[#121927] border border-slate-200/12 space-y-2.5">
        <div className="flex items-center gap-2">
          <input
            type="search"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                refreshFiles({ search: searchText });
              }
            }}
            placeholder="搜索 Drive 文件名..."
            aria-label="搜索 Google Drive 文件"
            className="flex-1 min-w-0 px-2.5 py-1.5 bg-[#0b1018] border border-slate-200/20 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
          />
          <button
            type="button"
            disabled={loadingFiles}
            onClick={() => refreshFiles({ search: searchText })}
            className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 border border-slate-200/15 cursor-pointer shrink-0 disabled:opacity-50"
          >
            刷新
          </button>
        </div>

        <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={only3dModels}
            onChange={(e) => {
              const checked = e.target.checked;
              setOnly3dModels(checked);
              refreshFiles({ only3d: checked });
            }}
            className="accent-amber-500 cursor-pointer"
          />
          <span>仅显示 3D 模型文件 (.glb / .gltf)</span>
        </label>

        {/* Live Drive Files List / Skeleton / Real Empty State */}
        <div className="space-y-2 max-h-[260px] overflow-y-auto pr-0.5">
          {loadingFiles ? (
            <>
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="h-14 bg-slate-800/55 border border-slate-200/10 px-3 py-2 flex flex-col justify-center gap-1.5"
                >
                  <div className="h-3 w-2/3 bg-slate-700/70" />
                  <div className="h-2.5 w-1/3 bg-slate-700/50" />
                </div>
              ))}
            </>
          ) : files.length === 0 ? (
            <div className="py-6 px-3 text-center bg-[#0c111a] border border-dashed border-slate-200/15 text-xs text-slate-400 space-y-1">
              <div>
                {only3dModels
                  ? '你的 Google Drive 中暂未找到 .glb / .gltf 模型文件。'
                  : '没有匹配的 Google Drive 文件。'}
              </div>
              <div className="text-[11px] text-slate-500">
                可点击上方按钮把当前汽车/赛道模板备份到 Drive。
              </div>
            </div>
          ) : (
            files.map((item) => {
              const loadable = isGlbOrGltfFile(item.name, item.mimeType);
              return (
                <div
                  key={item.id}
                  className="p-2.5 bg-[#0d131f] border border-slate-200/12 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-slate-100 truncate">
                        {item.name}
                      </div>
                      <div className="text-[10px] font-mono-num text-slate-400 mt-0.5">
                        {formatDriveFileSize(item.size)} · {formatShortDate(item.modifiedTime)}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      aria-label={`删除 ${item.name}`}
                      onClick={() => setPendingDelete(item)}
                      className="px-2 py-0.5 bg-red-950/70 hover:bg-red-800 text-red-200 text-[10px] border border-red-500/30 cursor-pointer shrink-0 disabled:opacity-50"
                    >
                      删除
                    </button>
                  </div>

                  {loadable && (
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => handleLoadFromDrive(item, 'car')}
                        className="py-1 bg-amber-500/90 hover:bg-amber-400 text-slate-950 font-bold text-[10px] cursor-pointer disabled:opacity-50"
                      >
                        {busyAction === `load-${item.id}-car` ? '加载中...' : '作为汽车加载'}
                      </button>
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => handleLoadFromDrive(item, 'track')}
                        className="py-1 bg-sky-500/90 hover:bg-sky-400 text-slate-950 font-bold text-[10px] cursor-pointer disabled:opacity-50"
                      >
                        {busyAction === `load-${item.id}-track` ? '加载中...' : '作为赛道加载'}
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* Mandatory Custom Destructive Confirmation Modal */}
      {pendingDelete && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="确认删除 Google Drive 文件"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 pointer-events-auto"
        >
          <div className="w-full max-w-sm bg-[#0f1623] border border-red-500/50 shadow-2xl p-5 space-y-4">
            <div className="space-y-1.5">
              <h4 className="text-sm font-bold text-red-300">确认永久删除文件？</h4>
              <p className="text-xs text-slate-200 leading-relaxed">
                即将从你的 Google Drive 中永久删除{' '}
                <strong className="text-white break-all">{pendingDelete.name}</strong>
                （{formatDriveFileSize(pendingDelete.size)}）。此操作无法撤销。
              </p>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => setPendingDelete(null)}
                className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-200/15 cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={handleConfirmDelete}
                className="px-3.5 py-2 bg-red-600 hover:bg-red-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {busyAction?.startsWith('delete-') ? '删除中...' : '确认删除'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
