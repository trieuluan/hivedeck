import { getCurrentHostId } from '@/shared/providers/HostIdProvider';

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|avif|bmp|ico|tiff?)$/i;

export function isImagePath(path: string): boolean {
  return IMAGE_EXT.test(path);
}

export function isImageRead(toolName: string, action: string, path: string) {
  return (
    action === 'file_read' && (toolName === 'view_image' || isImagePath(path))
  );
}

export function hasParentSegment(path: string): boolean {
  return path.split(/[\\/]/).some((part) => part === '..');
}

export function workspaceImageUrl(
  workspaceId: string,
  sessionId: string,
  path: string
): string {
  return `/api/workspaces/${encodeURIComponent(workspaceId)}/files?path=${encodeURIComponent(path)}&session_id=${encodeURIComponent(sessionId)}`;
}

export function workspaceFileImageUrl(
  workspaceId: string,
  path: string,
  sessionId?: string | null
): string {
  const basePath = `/api/workspaces/${encodeURIComponent(workspaceId)}/files?path=${encodeURIComponent(path)}${
    sessionId ? `&session_id=${encodeURIComponent(sessionId)}` : ''
  }`;
  const hostId = getCurrentHostId();
  if (!hostId) return basePath;
  return `/api/host/${hostId}${basePath.slice('/api'.length)}`;
}
