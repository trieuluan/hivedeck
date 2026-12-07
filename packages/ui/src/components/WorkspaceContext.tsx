import { createContext, useContext } from 'react';

export const WorkspaceContext = createContext<string | undefined>(undefined);
export const SessionContext = createContext<string | undefined>(undefined);

export function useWorkspaceId() {
  return useContext(WorkspaceContext);
}

export function useSessionId() {
  return useContext(SessionContext);
}

// Local attachment metadata for rendering uploaded attachments before they're saved
export type LocalAttachmentMetadata = {
  path: string; // ".vibe-attachments/uuid.png"
  proxy_url: string; // "/api/attachments/{id}/file"
  file_name: string;
  size_bytes: number;
  format: string;
  mime_type: string;
};

export const LocalAttachmentsContext = createContext<LocalAttachmentMetadata[]>(
  []
);

export function useLocalAttachments() {
  return useContext(LocalAttachmentsContext);
}

export interface AttachmentOpenPayload {
  url: string;
  label: string;
  src: string;
  format?: string | null;
  sizeBytes?: bigint | null;
}

export const AttachmentOpenContext = createContext<
  ((payload: AttachmentOpenPayload) => void) | undefined
>(undefined);

export function useAttachmentOpenHandler() {
  return useContext(AttachmentOpenContext);
}

export interface MentionFileOpenPayload {
  path: string;
  lineStart?: number;
  lineEnd?: number;
}

export const MentionFileOpenContext = createContext<
  ((payload: MentionFileOpenPayload) => void) | undefined
>(undefined);

export function useMentionFileOpenHandler() {
  return useContext(MentionFileOpenContext);
}

export interface MentionCatalogPluginItem {
  name: string;
  display_name?: string | null;
  description?: string | null;
  skills_count?: number;
  mcp_count?: number;
  forCrewOnly?: boolean;
  isOnDemand?: boolean;
}

export interface MentionCatalogSkillItem {
  name: string;
  plugin_name?: string;
  description?: string | null;
  forCrewOnly?: boolean;
  isOnDemand?: boolean;
}

export interface MentionCatalogTagItem {
  tag_name: string;
  content: string;
}

export interface MentionCatalogMemoryItem {
  slug: string;
  category: string;
  content: string;
  scope?: string;
  isOnDemand?: boolean;
}

export interface MentionCatalogData {
  editorRole?: 'captain' | 'crew';
  plugins?: MentionCatalogPluginItem[];
  skills?: MentionCatalogSkillItem[];
  tags?: MentionCatalogTagItem[];
  memories?: MentionCatalogMemoryItem[];
}

export const MentionCatalogContext = createContext<MentionCatalogData>({});

export function useMentionCatalog() {
  return useContext(MentionCatalogContext);
}
