import { useEffect, useState } from 'react';
import {
  $createNodeSelection,
  $createTextNode,
  $getNodeByKey,
  $getSelection,
  $isElementNode,
  $isNodeSelection,
  $isRangeSelection,
  $setSelection,
  COMMAND_PRIORITY_LOW,
  KEY_BACKSPACE_COMMAND,
  KEY_DELETE_COMMAND,
  type LexicalNode,
  type NodeKey,
} from 'lexical';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { useLexicalNodeSelection } from '@lexical/react/useLexicalNodeSelection';
import {
  ArrowsOutSimpleIcon,
  BrainIcon,
  FileCodeIcon,
  PlugsIcon,
  PuzzlePieceIcon,
  SparkleIcon,
  TagIcon,
  XIcon,
} from '@phosphor-icons/react';
import { cn } from '../lib/cn';
import {
  createDecoratorNode,
  type DecoratorNodeConfig,
  type GeneratedDecoratorNode,
} from './create-decorator-node';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from './RadixTooltip';
import {
  useMentionCatalog,
  useMentionFileOpenHandler,
} from './WorkspaceContext';

export type MentionPillKind = 'plugin' | 'skill' | 'file' | 'tag' | 'memory';

export interface MentionPillData {
  kind: MentionPillKind;
  value: string;
}

const FILE_LINE_FRAGMENT_RE = /#L(\d+)(?:-L?(\d+))?$/i;

function parseFileValue(rawValue: string): {
  filePath: string;
  baseName: string;
  lineStart?: number;
  lineEnd?: number;
  lineLabel: string | null;
} {
  const clean = rawValue.trim().replace(/^@+/, '');
  const match = FILE_LINE_FRAGMENT_RE.exec(clean);
  const filePath = match ? clean.slice(0, match.index) : clean;
  const lineStart = match ? Number.parseInt(match[1], 10) : undefined;
  const lineEnd = match && match[2] ? Number.parseInt(match[2], 10) : undefined;
  const baseName = filePath.split('/').pop() || filePath;
  const lineLabel =
    lineStart !== undefined && Number.isFinite(lineStart)
      ? lineEnd !== undefined && Number.isFinite(lineEnd) && lineEnd > lineStart
        ? `:${lineStart}–${lineEnd}`
        : `:${lineStart}`
      : null;

  return { filePath, baseName, lineStart, lineEnd, lineLabel };
}

function MentionPillComponent({
  data,
  nodeKey,
}: {
  data: MentionPillData;
  nodeKey: NodeKey;
  onDoubleClickEdit: (event: React.MouseEvent) => void;
}): JSX.Element {
  const [editor] = useLexicalComposerContext();
  const [isEditable, setIsEditable] = useState(() => editor.isEditable());
  const [isSelected, setSelected, clearSelection] =
    useLexicalNodeSelection(nodeKey);
  const catalog = useMentionCatalog();
  const openMentionFile = useMentionFileOpenHandler();

  useEffect(() => {
    setIsEditable(editor.isEditable());
    return editor.registerEditableListener((editable) => {
      setIsEditable(editable);
    });
  }, [editor]);

  const pluginInfo =
    data.kind === 'plugin'
      ? catalog.plugins?.find((p) => p.name === data.value)
      : undefined;
  const skillInfo =
    data.kind === 'skill'
      ? catalog.skills?.find((s) => s.name === data.value)
      : undefined;
  const tagInfo =
    data.kind === 'tag'
      ? catalog.tags?.find((t) => t.tag_name === data.value)
      : undefined;
  const memoryInfo =
    data.kind === 'memory'
      ? catalog.memories?.find((m) => m.slug === data.value)
      : undefined;
  const fileInfo = data.kind === 'file' ? parseFileValue(data.value) : null;

  const isClickableFile =
    !isEditable && data.kind === 'file' && !!openMentionFile;
  const canExpandTag =
    isEditable && data.kind === 'tag' && Boolean(tagInfo?.content);
  const isAlwaysMention =
    (data.kind === 'plugin' && pluginInfo?.isOnDemand === false) ||
    (data.kind === 'skill' && skillInfo?.isOnDemand === false) ||
    (data.kind === 'memory' && memoryInfo?.isOnDemand === false);

  const pillClasses = cn(
    'group/pill relative inline-flex items-center gap-1.5 rounded-md border px-1.5 py-0.5 text-xs leading-4 align-baseline select-none transition-colors',
    isAlwaysMention
      ? 'border-emerald-500/35 bg-emerald-500/12 text-emerald-200 hover:border-emerald-500/60 hover:bg-emerald-500/18'
      : data.kind === 'plugin' &&
          'border-[#f97316]/35 bg-[#f97316]/12 text-[#fdba74] hover:border-[#f97316]/60 hover:bg-[#f97316]/18',
    !isAlwaysMention &&
      data.kind === 'skill' &&
      'border-[#38bdf8]/35 bg-[#38bdf8]/12 text-[#7dd3fc] hover:border-[#38bdf8]/60 hover:bg-[#38bdf8]/18',
    !isAlwaysMention &&
      data.kind === 'memory' &&
      'border-[#ea762a]/40 bg-[#ea762a]/14 text-[#fdba74] hover:border-[#ea762a]/65 hover:bg-[#ea762a]/20',
    data.kind === 'tag' &&
      'border-[#a78bfa]/35 bg-[#a78bfa]/12 text-[#ddd6fe] hover:border-[#a78bfa]/60 hover:bg-[#a78bfa]/18',
    data.kind === 'file' &&
      'border-border bg-secondary/85 text-high hover:border-normal/45 hover:bg-secondary',
    isEditable && isSelected && 'ring-2 ring-brand/80',
    isEditable
      ? 'cursor-default'
      : isClickableFile
        ? 'cursor-pointer'
        : 'cursor-default'
  );

  const handleClick = (event: React.MouseEvent) => {
    if (isEditable) {
      event.preventDefault();
      event.stopPropagation();
      if (!event.shiftKey) {
        clearSelection();
      }
      setSelected(true);
      return;
    }

    if (isClickableFile && fileInfo) {
      event.preventDefault();
      event.stopPropagation();
      openMentionFile({
        path: fileInfo.filePath,
        lineStart: fileInfo.lineStart,
        lineEnd: fileInfo.lineEnd,
      });
    }
  };

  const handleRemove = (event: React.MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    editor.update(() => {
      const node = $getNodeByKey(nodeKey);
      if (node) {
        node.remove();
      }
    });
  };

  const handleExpandTag = (event: React.MouseEvent) => {
    if (!canExpandTag || !tagInfo?.content) return;
    event.preventDefault();
    event.stopPropagation();
    const rawContent = tagInfo.content;
    editor.update(() => {
      const node = $getNodeByKey(nodeKey);
      if (!node) return;
      const placeholder = $createTextNode('');
      node.replace(placeholder);
      placeholder.select(0, 0);
      const selection = $getSelection();
      if ($isRangeSelection(selection)) {
        selection.insertRawText(rawContent);
      }
    });
  };

  const isCrewHandoff =
    catalog?.editorRole === 'captain' &&
    ((data.kind === 'plugin' && Boolean(pluginInfo?.forCrewOnly)) ||
      (data.kind === 'skill' && Boolean(skillInfo?.forCrewOnly)));

  let tooltipTitle = '';
  let tooltipSubtitle = '';
  if (data.kind === 'plugin') {
    const isMcpPlugin = (pluginInfo?.mcp_count ?? 1) > 0;
    tooltipTitle = isMcpPlugin
      ? `MCP · @${data.value}`
      : `Plugin · @${data.value}`;
    const counts: string[] = [];
    if (pluginInfo?.skills_count)
      counts.push(`${pluginInfo.skills_count} skills`);
    if (pluginInfo?.mcp_count) counts.push(`${pluginInfo.mcp_count} MCP`);
    if (isCrewHandoff) {
      tooltipSubtitle =
        counts.length > 0
          ? `${counts.join(' · ')} — Tự động đính vào mô tả thẻ & gắn cho Crew`
          : 'Tự động đính vào mô tả thẻ & gắn cho Crew';
    } else if (isAlwaysMention) {
      tooltipSubtitle =
        counts.length > 0
          ? `${counts.join(' · ')} — Đã tự động bật sẵn (Always) · gắn để chỉ điểm cho model`
          : 'Đã tự động bật sẵn (Always) — gắn để chỉ điểm cho model trong câu lệnh';
    } else {
      tooltipSubtitle =
        counts.length > 0
          ? counts.join(' · ')
          : pluginInfo?.description || 'Tự động kích hoạt MCP & skills khi gửi';
    }
  } else if (data.kind === 'skill') {
    tooltipTitle = `Skill · ${data.value}`;
    const packName =
      skillInfo?.plugin_name && skillInfo.plugin_name !== data.value
        ? skillInfo.plugin_name
        : null;
    if (isCrewHandoff) {
      tooltipSubtitle = packName
        ? `Thuộc bộ ${packName} — Tự động đính vào mô tả thẻ & gắn cho Crew`
        : 'Tự động đính vào mô tả thẻ & gắn cho Crew';
    } else if (isAlwaysMention) {
      tooltipSubtitle = packName
        ? `Thuộc bộ ${packName} — Đã tự động bật sẵn (Always) · gắn để chỉ điểm cho model`
        : 'Đã tự động bật sẵn (Always) — gắn để chỉ điểm cho model trong câu lệnh';
    } else {
      tooltipSubtitle = packName
        ? `Thuộc bộ ${packName}${skillInfo?.description ? ` — ${skillInfo.description}` : ''}`
        : skillInfo?.description || 'Tự động kích hoạt skill khi gửi';
    }
  } else if (data.kind === 'memory') {
    tooltipTitle = `Memory · ${data.value}`;
    const preview = memoryInfo?.content?.trim() ?? '';
    const truncated =
      preview.length > 220 ? `${preview.slice(0, 220)}…` : preview;
    tooltipSubtitle = isAlwaysMention
      ? `Đã tự động bơm sẵn (Always)${truncated ? ` — ${truncated}` : ''}`
      : truncated || 'Đính kèm quy tắc On-demand này cho agent khi spawn';
  } else if (data.kind === 'tag') {
    tooltipTitle = `Tag · @${data.value}`;
    const preview = tagInfo?.content?.trim() ?? '';
    const truncated =
      preview.length > 220 ? `${preview.slice(0, 220)}…` : preview;
    if (canExpandTag) {
      tooltipSubtitle = truncated
        ? `${truncated}\n\n(Nhấn đúp hoặc bấm nút mở rộng để bung thành văn bản)`
        : 'Nhấn đúp để bung thành văn bản';
    } else {
      tooltipSubtitle = truncated || 'Tự động bung nội dung mẫu khi gửi';
    }
  } else {
    tooltipTitle = data.value;
    tooltipSubtitle = isClickableFile ? 'Bấm để mở trên Right Workbench' : '';
  }

  return (
    <TooltipProvider delayDuration={300}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            role={isClickableFile ? 'button' : undefined}
            tabIndex={isClickableFile ? 0 : undefined}
            onClick={handleClick}
            onDoubleClick={canExpandTag ? handleExpandTag : undefined}
            onKeyDown={
              isClickableFile
                ? (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      if (fileInfo) {
                        openMentionFile({
                          path: fileInfo.filePath,
                          lineStart: fileInfo.lineStart,
                          lineEnd: fileInfo.lineEnd,
                        });
                      }
                    }
                  }
                : undefined
            }
            data-mention-pill={data.kind}
            className={pillClasses}
          >
            {data.kind === 'plugin' &&
              ((pluginInfo?.mcp_count ?? 1) > 0 ? (
                <PlugsIcon
                  className={cn(
                    'size-3.5 shrink-0',
                    isAlwaysMention ? 'text-emerald-400' : 'text-[#fb923c]'
                  )}
                  weight="regular"
                />
              ) : (
                <PuzzlePieceIcon
                  className={cn(
                    'size-3.5 shrink-0',
                    isAlwaysMention ? 'text-emerald-400' : 'text-[#fb923c]'
                  )}
                  weight="regular"
                />
              ))}
            {data.kind === 'skill' && (
              <SparkleIcon
                className={cn(
                  'size-3.5 shrink-0',
                  isAlwaysMention ? 'text-emerald-400' : 'text-[#38bdf8]'
                )}
                weight="regular"
              />
            )}
            {data.kind === 'memory' && (
              <BrainIcon
                className={cn(
                  'size-3.5 shrink-0',
                  isAlwaysMention ? 'text-emerald-400' : 'text-[#ea762a]'
                )}
                weight="regular"
              />
            )}
            {data.kind === 'tag' && (
              <TagIcon
                className="size-3.5 shrink-0 text-[#a78bfa]"
                weight="regular"
              />
            )}
            {data.kind === 'file' && (
              <FileCodeIcon
                className="size-3.5 shrink-0 text-low"
                weight="regular"
              />
            )}

            {data.kind === 'file' && fileInfo ? (
              <>
                <span className="font-ibm-plex-mono text-xs truncate max-w-[200px]">
                  {fileInfo.baseName}
                </span>
                {fileInfo.lineLabel && (
                  <span className="font-ibm-plex-mono text-[11px] text-low shrink-0">
                    {fileInfo.lineLabel}
                  </span>
                )}
              </>
            ) : (
              <span className="font-medium text-xs truncate max-w-[180px]">
                {pluginInfo?.display_name || data.value}
              </span>
            )}

            {isCrewHandoff ? (
              <span className="rounded bg-white/10 px-1 py-px text-[10px] font-normal text-high/85 shrink-0">
                → Crew
              </span>
            ) : isAlwaysMention ? (
              <span className="text-[10px] font-normal text-emerald-300/80 shrink-0">
                (Luôn bật)
              </span>
            ) : null}

            {canExpandTag && (
              <button
                type="button"
                onMouseDown={handleExpandTag}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                }}
                aria-label={`Bung nội dung ${data.value}`}
                title="Bung thành văn bản để chỉnh sửa"
                className={cn(
                  'inline-flex items-center justify-center rounded-sm text-current/70 hover:text-high transition-all overflow-hidden',
                  isSelected
                    ? 'w-3.5 opacity-100 ml-0.5'
                    : 'w-0 opacity-0 group-hover/pill:w-3.5 group-hover/pill:opacity-100 group-hover/pill:ml-0.5'
                )}
              >
                <ArrowsOutSimpleIcon className="size-3" weight="bold" />
              </button>
            )}

            {isEditable && (
              <button
                type="button"
                onMouseDown={handleRemove}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                }}
                aria-label={`Xoá ${data.value}`}
                className={cn(
                  'inline-flex items-center justify-center rounded-sm text-current/70 hover:text-high transition-all overflow-hidden',
                  isSelected
                    ? 'w-3.5 opacity-100 ml-0.5'
                    : 'w-0 opacity-0 group-hover/pill:w-3.5 group-hover/pill:opacity-100 group-hover/pill:ml-0.5'
                )}
              >
                <XIcon className="size-3" weight="bold" />
              </button>
            )}
          </span>
        </TooltipTrigger>
        <TooltipContent
          side="top"
          className="max-w-[320px] px-2.5 py-1.5 text-xs"
        >
          <div className="flex flex-col gap-0.5">
            <span className="font-medium text-high break-all">
              {tooltipTitle}
            </span>
            {tooltipSubtitle && (
              <span className="text-[11px] text-low break-words whitespace-pre-line">
                {tooltipSubtitle}
              </span>
            )}
          </div>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

const config: DecoratorNodeConfig<MentionPillData> = {
  type: 'mention-pill',
  serialization: {
    format: 'inline',
    pattern: /@\[(plugin|skill|file|tag|memory):([^\][\r\n]+)\]/,
    trigger: ']',
    serialize: (data) => `@[${data.kind}:${data.value}]`,
    deserialize: (match) => ({
      kind: match[1] as MentionPillKind,
      value: match[2].trim(),
    }),
  },
  component: MentionPillComponent,
  domStyle: {
    display: 'inline-flex',
    verticalAlign: 'middle',
    marginLeft: '1px',
    marginRight: '1px',
  },
  keyboardSelectable: true,
  exportDOM: (data) => {
    const span = document.createElement('span');
    span.setAttribute('data-mention-kind', data.kind);
    span.setAttribute('data-mention-value', data.value);
    span.textContent = `@${data.value}`;
    return span;
  },
};

const result = createDecoratorNode(config);

export const MentionPillNode = result.Node;
export type MentionPillNodeInstance = GeneratedDecoratorNode<MentionPillData>;
export const $createMentionPillNode = result.createNode;
export const $isMentionPillNode = result.isNode;
export const [MENTION_PILL_TRANSFORMER] = result.transformers;

function selectPillNode(pill: LexicalNode): boolean {
  const nodeSelection = $createNodeSelection();
  nodeSelection.add(pill.getKey());
  $setSelection(nodeSelection);
  return true;
}

export function MentionPillKeyboardPlugin() {
  const [editor] = useLexicalComposerContext();

  useEffect(() => {
    const handleBackspace = (): boolean => {
      const selection = $getSelection();
      if ($isNodeSelection(selection)) {
        const pillNodes = selection.getNodes().filter($isMentionPillNode);
        if (pillNodes.length === 0) return false;
        for (const node of pillNodes) {
          node.remove();
        }
        return true;
      }

      if (!$isRangeSelection(selection) || !selection.isCollapsed()) {
        return false;
      }

      const anchor = selection.anchor;
      const anchorNode = anchor.getNode();

      if (
        anchor.type === 'element' &&
        anchor.offset > 0 &&
        $isElementNode(anchorNode)
      ) {
        const prevChild = anchorNode.getChildAtIndex(anchor.offset - 1);
        if ($isMentionPillNode(prevChild)) {
          return selectPillNode(prevChild);
        }
        return false;
      }

      if (anchor.type === 'text' && anchor.offset === 0) {
        const prevSibling = anchorNode.getPreviousSibling();
        if ($isMentionPillNode(prevSibling)) {
          return selectPillNode(prevSibling);
        }
      }

      return false;
    };

    const handleDelete = (): boolean => {
      const selection = $getSelection();
      if ($isNodeSelection(selection)) {
        const pillNodes = selection.getNodes().filter($isMentionPillNode);
        if (pillNodes.length === 0) return false;
        for (const node of pillNodes) {
          node.remove();
        }
        return true;
      }

      if (!$isRangeSelection(selection) || !selection.isCollapsed()) {
        return false;
      }

      const anchor = selection.anchor;
      const anchorNode = anchor.getNode();

      if (anchor.type === 'element' && $isElementNode(anchorNode)) {
        const nextChild = anchorNode.getChildAtIndex(anchor.offset);
        if ($isMentionPillNode(nextChild)) {
          return selectPillNode(nextChild);
        }
        return false;
      }

      if (
        anchor.type === 'text' &&
        anchor.offset === anchorNode.getTextContentSize()
      ) {
        const nextSibling = anchorNode.getNextSibling();
        if ($isMentionPillNode(nextSibling)) {
          return selectPillNode(nextSibling);
        }
      }

      return false;
    };

    const unregisterBackspace = editor.registerCommand(
      KEY_BACKSPACE_COMMAND,
      handleBackspace,
      COMMAND_PRIORITY_LOW
    );

    const unregisterDelete = editor.registerCommand(
      KEY_DELETE_COMMAND,
      handleDelete,
      COMMAND_PRIORITY_LOW
    );

    return () => {
      unregisterBackspace();
      unregisterDelete();
    };
  }, [editor]);

  return null;
}
