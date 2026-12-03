import { createContext, useContext, type ReactNode } from 'react';

export interface DesktopShellContextValue {
  isDesktopApp: boolean;
  isMacWindowed: boolean;
  isSidebarOpen: boolean;
  sidebarShortcut: string;
  onToggleSidebar: () => void;
  ownsCenterHeader: boolean;
  centerHeader: ReactNode;
}

export const DesktopShellContext =
  createContext<DesktopShellContextValue | null>(null);

export function useDesktopShell(): DesktopShellContextValue | null {
  return useContext(DesktopShellContext);
}
