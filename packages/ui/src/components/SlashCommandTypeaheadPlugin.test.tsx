/**
 * @vitest-environment jsdom
 */
import { useEffect, useState } from "react";
import { TRANSFORMERS } from "@lexical/markdown";
import { LexicalComposer } from "@lexical/react/LexicalComposer";
import { ContentEditable } from "@lexical/react/LexicalContentEditable";
import { LexicalErrorBoundary } from "@lexical/react/LexicalErrorBoundary";
import { RichTextPlugin } from "@lexical/react/LexicalRichTextPlugin";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  KEY_ENTER_COMMAND,
  KEY_MODIFIER_COMMAND,
  KEY_TAB_COMMAND,
  type LexicalEditor,
} from "lexical";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FileTagTypeaheadPlugin } from "./FileTagTypeaheadPlugin";
import { KeyboardCommandsPlugin } from "./KeyboardCommandsPlugin";
import { MarkdownSyncPlugin } from "./MarkdownSyncPlugin";
import { MentionPillNode } from "./mention-pill-node";
import {
  cleanSlashCommandDescription,
  filterSlashCommands,
  SlashCommandTypeaheadPlugin,
  type SlashCommandDescriptionLike,
} from "./SlashCommandTypeaheadPlugin";
import { TypeaheadOpenProvider } from "./TypeaheadOpenContext";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (_key: string, opts?: { defaultValue?: string; query?: string }) =>
      opts?.defaultValue ?? _key,
  }),
}));

const SAMPLE_COMMANDS: SlashCommandDescriptionLike[] = [
  {
    name: "learn",
    description: "Save a project memory rule across all CLIs",
  },
  {
    name: "compact",
    description: "Clear conversation history but keep summary",
  },
  {
    name: "review",
    description: "Review a pull request",
  },
  {
    name: "superset:superset-automation",
    description: '"Manage a single Paradev automation"',
  },
  {
    name: "design",
    description: null,
  },
];

function EditorCapture({
  onEditor,
}: {
  onEditor: (editor: LexicalEditor) => void;
}) {
  const [editor] = useLexicalComposerContext();
  useEffect(() => {
    onEditor(editor);
  }, [editor, onEditor]);
  return null;
}

function SlashHarness({
  onEditor,
  onExecuteCommand,
  onCmdEnter,
}: {
  onEditor: (editor: LexicalEditor) => void;
  onExecuteCommand: (prompt: string) => void;
  onCmdEnter: () => void;
}) {
  const [value, setValue] = useState("");

  return (
    <div>
      <LexicalComposer
        initialConfig={{
          namespace: "slash-test",
          nodes: [MentionPillNode],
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
          value={value}
          onChange={setValue}
          editable={true}
          transformers={TRANSFORMERS}
        />
        <TypeaheadOpenProvider>
          <FileTagTypeaheadPlugin />
          <SlashCommandTypeaheadPlugin
            enabled={true}
            commands={SAMPLE_COMMANDS}
            isInitialized={true}
            isDiscovering={false}
            onExecuteCommand={(prompt) => {
              setValue(prompt);
              onExecuteCommand(prompt);
            }}
          />
          <KeyboardCommandsPlugin
            onCmdEnter={onCmdEnter}
            onChange={setValue}
            transformers={TRANSFORMERS}
            sendShortcut="ModifierEnter"
          />
        </TypeaheadOpenProvider>
        <EditorCapture onEditor={onEditor} />
      </LexicalComposer>
      <div data-testid="markdown-value">{value}</div>
    </div>
  );
}

async function typeSlashText(editor: LexicalEditor, text: string) {
  await editor.update(() => {
    const root = $getRoot();
    root.clear();
    const paragraph = $createParagraphNode();
    const node = $createTextNode(text);
    paragraph.append(node);
    root.append(paragraph);
    node.select(text.length, text.length);
  });
}

describe("SlashCommandTypeaheadPlugin helpers", () => {
  it("cleans YAML quotes, escaped quotes, and whitespace", () => {
    expect(
      cleanSlashCommandDescription(
        '  "Manage a single Paradev automation: edit \\"prompt\\""  ',
      ),
    ).toBe('Manage a single Paradev automation: edit "prompt"');
    expect(cleanSlashCommandDescription("'Single quoted'")).toBe(
      "Single quoted",
    );
    expect(cleanSlashCommandDescription("   ")).toBeNull();
  });

  it("does not truncate past 20 items and matches description keywords", () => {
    const many: SlashCommandDescriptionLike[] = Array.from(
      { length: 28 },
      (_, idx) => ({
        name: `cmd-${idx + 1}`,
        description: idx === 25 ? "Deploy automation pipeline" : "Helper cmd",
      }),
    );
    expect(filterSlashCommands(many, "", "all")).toHaveLength(28);
    expect(
      filterSlashCommands(many, "pipeline", "all").map((c) => c.name),
    ).toContain("cmd-26");
    expect(
      filterSlashCommands(SAMPLE_COMMANDS, "automation", "plugins").map(
        (c) => c.name,
      ),
    ).toEqual(["superset:superset-automation"]);
  });
});

describe("SlashCommandTypeaheadPlugin keyboard selection alongside FileTagTypeaheadPlugin", () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
    if (!Range.prototype.getBoundingClientRect) {
      Range.prototype.getBoundingClientRect = () =>
        ({
          top: 0,
          left: 0,
          bottom: 20,
          right: 100,
          width: 100,
          height: 20,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        }) as DOMRect;
    }
    if (typeof globalThis.ResizeObserver === "undefined") {
      globalThis.ResizeObserver = class ResizeObserver {
        observe() {}
        unobserve() {}
        disconnect() {}
      };
    }
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("selects highlighted command on Enter without FileTagTypeaheadPlugin closing it", async () => {
    let editorRef: LexicalEditor | null = null;
    const onExecuteCommand = vi.fn();
    const onCmdEnter = vi.fn();

    render(
      <SlashHarness
        onEditor={(ed) => {
          editorRef = ed;
        }}
        onExecuteCommand={onExecuteCommand}
        onCmdEnter={onCmdEnter}
      />,
    );

    await waitFor(() => expect(editorRef).not.toBeNull());
    await typeSlashText(editorRef!, "/");

    await screen.findByText("/learn");

    editorRef!.dispatchCommand(
      KEY_ENTER_COMMAND,
      new KeyboardEvent("keydown", { key: "Enter", cancelable: true }),
    );

    await waitFor(() => {
      expect(screen.getByTestId("markdown-value").textContent).toBe("/learn ");
    });
    expect(onExecuteCommand).not.toHaveBeenCalled();
    expect(onCmdEnter).not.toHaveBeenCalled();
  });

  it("selects highlighted command on Tab instead of being swallowed by @ menu", async () => {
    let editorRef: LexicalEditor | null = null;
    const onExecuteCommand = vi.fn();
    const onCmdEnter = vi.fn();

    render(
      <SlashHarness
        onEditor={(ed) => {
          editorRef = ed;
        }}
        onExecuteCommand={onExecuteCommand}
        onCmdEnter={onCmdEnter}
      />,
    );

    await waitFor(() => expect(editorRef).not.toBeNull());
    await typeSlashText(editorRef!, "/comp");

    await screen.findByText("/compact");

    editorRef!.dispatchCommand(
      KEY_TAB_COMMAND,
      new KeyboardEvent("keydown", { key: "Tab", cancelable: true }),
    );

    await waitFor(() => {
      expect(screen.getByTestId("markdown-value").textContent).toBe(
        "/compact ",
      );
    });
    expect(onExecuteCommand).not.toHaveBeenCalled();
  });

  it("executes highlighted command immediately on Cmd+Enter while slash menu is open", async () => {
    let editorRef: LexicalEditor | null = null;
    const onExecuteCommand = vi.fn();
    const onCmdEnter = vi.fn();

    render(
      <SlashHarness
        onEditor={(ed) => {
          editorRef = ed;
        }}
        onExecuteCommand={onExecuteCommand}
        onCmdEnter={onCmdEnter}
      />,
    );

    await waitFor(() => expect(editorRef).not.toBeNull());
    await typeSlashText(editorRef!, "/le");

    await screen.findByText("/learn");

    editorRef!.dispatchCommand(
      KEY_MODIFIER_COMMAND,
      new KeyboardEvent("keydown", {
        key: "Enter",
        metaKey: true,
        cancelable: true,
      }),
    );

    await waitFor(() => {
      expect(onExecuteCommand).toHaveBeenCalledWith("/learn");
    });
    expect(onCmdEnter).not.toHaveBeenCalled();
  });
});
