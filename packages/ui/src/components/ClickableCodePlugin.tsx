import { useEffect } from 'react';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';

interface ClickableCodePluginProps {
  /** Function to find a matching diff path (supports partial/right-hand match) */
  findMatchingDiffPath: (text: string) => string | null;
  /** Callback when a clickable code element is clicked (receives the full path) */
  onCodeClick: (fullPath: string) => void;
}

/**
 * Plugin that makes inline code elements clickable when their content
 * matches a real workspace file or diff path.
 *
 * Only active in read-only mode. Adds hover styling and click handlers
 * to matching code elements and cleanly removes stale listeners when the
 * matcher or workspace index updates.
 */
export function ClickableCodePlugin({
  findMatchingDiffPath,
  onCodeClick,
}: ClickableCodePluginProps) {
  const [editor] = useLexicalComposerContext();

  useEffect(() => {
    const root = editor.getRootElement();
    if (!root) return;

    const processed = new WeakSet<Element>();
    const attachedListeners = new Map<Element, EventListener>();

    const processCodeElement = (element: Element) => {
      if (element.closest('pre')) return;
      if (processed.has(element)) return;

      const text = element.textContent?.trim() ?? '';
      const matchedPath = findMatchingDiffPath(text);
      if (!matchedPath) return;

      processed.add(element);

      const htmlEl = element as HTMLElement;
      htmlEl.style.cursor = 'pointer';
      element.classList.add('clickable-code', 'hover:underline');

      const handleClick: EventListener = (e: Event) => {
        e.preventDefault();
        e.stopPropagation();
        onCodeClick(matchedPath);
      };

      element.addEventListener('click', handleClick);
      attachedListeners.set(element, handleClick);
      htmlEl.dataset.clickableCode = 'true';
    };

    const processAllCodeElements = () => {
      const codeElements = root.querySelectorAll(
        'code, .font-mono.bg-muted, [class*="text-code"]'
      );
      codeElements.forEach(processCodeElement);
    };

    processAllCodeElements();

    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
          if (node instanceof Element) {
            if (
              node.matches('code, .font-mono.bg-muted, [class*="text-code"]')
            ) {
              processCodeElement(node);
            }
            const childCodeElements = node.querySelectorAll(
              'code, .font-mono.bg-muted, [class*="text-code"]'
            );
            childCodeElements.forEach(processCodeElement);
          }
        }
      }
    });

    observer.observe(root, {
      childList: true,
      subtree: true,
    });

    return () => {
      observer.disconnect();
      for (const [el, listener] of attachedListeners.entries()) {
        el.removeEventListener('click', listener);
        (el as HTMLElement).style.cursor = '';
        el.classList.remove('clickable-code', 'hover:underline');
        delete (el as HTMLElement).dataset.clickableCode;
      }
      attachedListeners.clear();
    };
  }, [editor, findMatchingDiffPath, onCodeClick]);

  return null;
}
