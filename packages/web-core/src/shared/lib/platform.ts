import {
  getDesktopBridge,
  getModifierKey,
  isDesktopMac,
  isDesktopRuntime,
  isMac,
  type DesktopBridge,
} from '@vibe/ui/lib/platform';

export {
  getDesktopBridge,
  getModifierKey,
  isDesktopMac,
  isMac,
  type DesktopBridge,
};

export function isDesktopApp(): boolean {
  return isDesktopRuntime();
}
