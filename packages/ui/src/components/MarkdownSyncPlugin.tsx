import { useEffect, useLayoutEffect, useRef } from "react";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import {
  $convertToMarkdownString,
  $convertFromMarkdownString,
  type Transformer,
} from "@lexical/markdown";
import { $getRoot, type EditorState } from "lexical";

type MarkdownSyncPluginProps = {
  value: string;
  initialValue?: string;
  onChange?: (markdown: string) => void;
  onEditorStateChange?: (state: EditorState) => void;
  editable: boolean;
  transformers: Transformer[];
};

/**
 * Handles bidirectional markdown synchronization between Lexical editor and external state.
 *
 * Uses an internal ref to prevent infinite update loops during bidirectional sync.
 */
export function MarkdownSyncPlugin({
  value,
  initialValue,
  onChange,
  onEditorStateChange,
  editable,
  transformers,
}: MarkdownSyncPluginProps) {
  const [editor] = useLexicalComposerContext();
  const lastSerializedRef = useRef<string | undefined>(initialValue);
  const prevTransformersRef = useRef(transformers);
  const isSyncingFromValueRef = useRef(false);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onEditorStateChangeRef = useRef(onEditorStateChange);
  onEditorStateChangeRef.current = onEditorStateChange;

  // Detect transformer changes and force re-parse
  if (transformers !== prevTransformersRef.current) {
    prevTransformersRef.current = transformers;
    lastSerializedRef.current = undefined;
  }

  // Handle editable state
  useEffect(() => {
    editor.setEditable(editable);
  }, [editor, editable]);

  // Handle controlled value changes (external → editor) before first paint
  // so virtualized rows measure their populated height on Commit 1.
  useLayoutEffect(() => {
    if (value === lastSerializedRef.current) return;

    isSyncingFromValueRef.current = true;
    lastSerializedRef.current = value;
    try {
      editor.update(
        () => {
          if (value.trim() === "") {
            $getRoot().clear();
          } else {
            $convertFromMarkdownString(value, transformers);
          }

          // Only position cursor at end if editor already has focus (user is actively editing)
          // This prevents unwanted focus when value changes externally (e.g., panel opening)
          const rootElement = editor.getRootElement();
          if (rootElement?.contains(document.activeElement)) {
            const root = $getRoot();
            const lastNode = root.getLastChild();
            if (lastNode) {
              lastNode.selectEnd();
            }
          }
        },
        { discrete: true },
      );
    } catch (err) {
      console.error("Failed to parse markdown", err);
    } finally {
      isSyncingFromValueRef.current = false;
    }
  }, [editor, value, transformers]);

  // Handle editor changes (editor → external)
  useEffect(() => {
    return editor.registerUpdateListener(({ editorState }) => {
      onEditorStateChangeRef.current?.(editorState);
      if (isSyncingFromValueRef.current || !onChangeRef.current) return;

      const markdown = editorState.read(() =>
        $convertToMarkdownString(transformers),
      );

      if (markdown === lastSerializedRef.current) return;

      lastSerializedRef.current = markdown;
      onChangeRef.current(markdown);
    });
  }, [editor, transformers]);

  return null;
}
