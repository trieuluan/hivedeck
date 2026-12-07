/**
 * @vitest-environment jsdom
 */
import { useState } from "react";
import { $convertFromMarkdownString, TRANSFORMERS } from "@lexical/markdown";
import { LexicalComposer } from "@lexical/react/LexicalComposer";
import { ContentEditable } from "@lexical/react/LexicalContentEditable";
import { LexicalErrorBoundary } from "@lexical/react/LexicalErrorBoundary";
import { RichTextPlugin } from "@lexical/react/LexicalRichTextPlugin";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MarkdownSyncPlugin } from "./MarkdownSyncPlugin";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function ComposerHarness({
  initialCombined,
  onClearSpy,
}: {
  initialCombined: string;
  onClearSpy: (next: string) => void;
}) {
  const [combined, setCombined] = useState(initialCombined);
  const lines = combined.split("\n");
  const images = lines.filter((line) => line.startsWith("!["));
  const text = lines.filter((line) => !line.startsWith("![")).join("\n");

  const handleChange = (nextText: string) => {
    const next = [...images, ...(nextText ? [nextText] : [])].join("\n");
    onClearSpy(next);
    setCombined(next);
  };

  return (
    <div>
      <LexicalComposer
        initialConfig={{
          namespace: "test-sync",
          editorState: () => $convertFromMarkdownString(text, TRANSFORMERS),
          onError: (err) => {
            throw err;
          },
        }}
      >
        <RichTextPlugin
          contentEditable={<ContentEditable data-testid="editor" />}
          placeholder={null}
          ErrorBoundary={LexicalErrorBoundary}
        />
        <MarkdownSyncPlugin
          value={text}
          initialValue={text}
          onChange={handleChange}
          editable={true}
          transformers={TRANSFORMERS}
        />
      </LexicalComposer>
      <button
        type="button"
        onClick={() => setCombined("")}
        data-testid="send-btn"
      >
        Send
      </button>
      <div data-testid="combined-value">{combined}</div>
      <div data-testid="image-count">{images.length}</div>
    </div>
  );
}

describe("MarkdownSyncPlugin", () => {
  it("does not echo stale image attachments back via onChange when controlled value resets to empty", async () => {
    const onClearSpy = vi.fn();
    render(
      <ComposerHarness
        initialCombined={
          "![shot](.vibe-attachments/shot.png)\nnó không lấy được tổng GB"
        }
        onClearSpy={onClearSpy}
      />,
    );

    expect(screen.getByTestId("image-count").textContent).toBe("1");
    expect(screen.getByTestId("editor").textContent).toContain(
      "nó không lấy được tổng GB",
    );

    fireEvent.click(screen.getByTestId("send-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("combined-value").textContent).toBe("");
      expect(screen.getByTestId("image-count").textContent).toBe("0");
      expect(screen.getByTestId("editor").textContent).toBe("");
    });

    expect(onClearSpy).not.toHaveBeenCalled();
  });
});
