const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';
export const APP_FOLDER_NAME = 'APEX GT 3D Models';

export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  parents?: string[];
  webViewLink?: string;
}

export class DriveApiError extends Error {
  public readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'DriveApiError';
    this.status = status;
  }
}

export function isGlbOrGltfFile(name: string, mimeType = ''): boolean {
  const lower = name.toLowerCase();
  return (
    lower.endsWith('.glb') ||
    lower.endsWith('.gltf') ||
    mimeType === 'model/gltf-binary' ||
    mimeType === 'model/gltf+json'
  );
}

export function formatDriveFileSize(sizeBytes?: string | number): string {
  if (sizeBytes === undefined || sizeBytes === null || sizeBytes === '') return '—';
  const n = typeof sizeBytes === 'string' ? Number(sizeBytes) : sizeBytes;
  if (!Number.isFinite(n) || n < 0) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export function escapeDriveQueryLiteral(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

export function buildDriveSearchQuery(options: {
  only3dModels: boolean;
  searchText: string;
}): string {
  const clauses: string[] = ['trashed = false', "mimeType != 'application/vnd.google-apps.folder'"];

  if (options.only3dModels) {
    clauses.push(
      "(name contains '.glb' or name contains '.gltf' or mimeType = 'model/gltf-binary' or mimeType = 'model/gltf+json')"
    );
  }

  const trimmed = options.searchText.trim();
  if (trimmed.length > 0) {
    clauses.push(`name contains '${escapeDriveQueryLiteral(trimmed)}'`);
  }

  return clauses.join(' and ');
}

async function handleDriveResponse(res: Response): Promise<Response> {
  if (res.ok) return res;
  let msg = `Google Drive 请求失败 (HTTP ${res.status})`;
  try {
    const body = await res.json();
    if (body?.error?.message) {
      msg = body.error.message;
    }
  } catch {
    // Keep generic message
  }
  throw new DriveApiError(msg, res.status);
}

export async function listDriveFiles(
  accessToken: string,
  options: { only3dModels: boolean; searchText: string; pageSize?: number }
): Promise<DriveFileItem[]> {
  const q = buildDriveSearchQuery(options);
  const params = new URLSearchParams({
    q,
    pageSize: String(options.pageSize ?? 50),
    orderBy: 'modifiedTime desc',
    fields: 'files(id,name,mimeType,size,modifiedTime,parents,webViewLink)',
  });

  const res = await fetch(`${DRIVE_API_BASE}/files?${params.toString()}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  await handleDriveResponse(res);
  const data = (await res.json()) as { files?: DriveFileItem[] };
  return data.files ?? [];
}

export async function ensureAppFolder(accessToken: string): Promise<string> {
  const q = `name = '${escapeDriveQueryLiteral(
    APP_FOLDER_NAME
  )}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
  const params = new URLSearchParams({
    q,
    pageSize: '1',
    fields: 'files(id,name)',
  });

  const listRes = await fetch(`${DRIVE_API_BASE}/files?${params.toString()}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  await handleDriveResponse(listRes);
  const existing = (await listRes.json()) as { files?: Array<{ id: string }> };
  if (existing.files && existing.files.length > 0) {
    return existing.files[0].id;
  }

  const createRes = await fetch(`${DRIVE_API_BASE}/files`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: APP_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  await handleDriveResponse(createRes);
  const created = (await createRes.json()) as { id: string };
  return created.id;
}

export async function uploadGlbToDrive(
  accessToken: string,
  fileName: string,
  buffer: ArrayBuffer,
  mimeType = 'model/gltf-binary'
): Promise<DriveFileItem> {
  const folderId = await ensureAppFolder(accessToken);

  const metadata = {
    name: fileName,
    mimeType,
    parents: [folderId],
  };

  const form = new FormData();
  form.append(
    'metadata',
    new Blob([JSON.stringify(metadata)], { type: 'application/json' })
  );
  form.append('file', new Blob([buffer], { type: mimeType }), fileName);

  const res = await fetch(
    `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,name,mimeType,size,modifiedTime,parents,webViewLink`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
      body: form,
    }
  );
  await handleDriveResponse(res);
  return (await res.json()) as DriveFileItem;
}

export async function downloadDriveFileBuffer(
  accessToken: string,
  fileId: string
): Promise<ArrayBuffer> {
  const res = await fetch(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  await handleDriveResponse(res);
  return res.arrayBuffer();
}

export async function deleteDriveFile(
  accessToken: string,
  fileId: string
): Promise<void> {
  const res = await fetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  await handleDriveResponse(res);
}
