/**
 * @vitest-environment jsdom
 */
import { createElement, type ReactNode } from 'react';
import { cleanup, render } from '@testing-library/react';
import { LexicalComposer } from '@lexical/react/LexicalComposer';
import { PlainTextPlugin } from '@lexical/react/LexicalPlainTextPlugin';
import { ContentEditable } from '@lexical/react/LexicalContentEditable';
import { LexicalErrorBoundary } from '@lexical/react/LexicalErrorBoundary';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ClickableCodePlugin } from './ClickableCodePlugin';

afterEach(cleanup);

function Wrapper({
  findMatchingDiffPath,
  onCodeClick,
  children,
}: {
  findMatchingDiffPath: (text: string) => string | null;
  onCodeClick: (fullPath: string) => void;
  children?: ReactNode;
}) {
  return (
    <LexicalComposer
      initialConfig={{
        namespace: 'clickable-code-test',
        editable: false,
        onError: (err) => {
          throw err;
        },
      }}
    >
      <PlainTextPlugin
        contentEditable={<ContentEditable />}
        placeholder={null}
        ErrorBoundary={LexicalErrorBoundary}
      />
      <ClickableCodePlugin
        findMatchingDiffPath={findMatchingDiffPath}
        onCodeClick={onCodeClick}
      />
      {children}
    </LexicalComposer>
  );
}

describe('ClickableCodePlugin', () => {
  it('cleans up click listeners and hover classes when the matcher updates', () => {
    const onFirstClick = vi.fn();
    const onSecondClick = vi.fn();

    const { container, rerender } = render(
      createElement(Wrapper, {
        findMatchingDiffPath: (t: string) =>
          t === 'PreviewBrowser.tsx' ? 'packages/ui/PreviewBrowser.tsx' : null,
        onCodeClick: onFirstClick,
      })
    );

    const root = container.querySelector('[contenteditable="false"]')!;
    const codeEl = document.createElement('code');
    codeEl.textContent = 'PreviewBrowser.tsx';
    root.appendChild(codeEl);

    // Wait for MutationObserver microtask / re-render with updated matcher:
    return Promise.resolve().then(() => {
      expect(codeEl.dataset.clickableCode).toBe('true');
      expect(codeEl.classList.contains('hover:underline')).toBe(true);

      codeEl.click();
      expect(onFirstClick).toHaveBeenCalledTimes(1);

      // Update matcher so PreviewBrowser.tsx is no longer matched:
      rerender(
        createElement(Wrapper, {
          findMatchingDiffPath: () => null,
          onCodeClick: onSecondClick,
        })
      );

      expect(codeEl.dataset.clickableCode).toBeUndefined();
      expect(codeEl.classList.contains('clickable-code')).toBe(false);
      expect(codeEl.classList.contains('hover:underline')).toBe(false);
      expect(codeEl.style.cursor).toBe('');

      codeEl.click();
      expect(onFirstClick).toHaveBeenCalledTimes(1);
      expect(onSecondClick).not.toHaveBeenCalled();
    });
  });
});
