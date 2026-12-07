import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import {
  LexicalTypeaheadMenuPlugin,
  MenuOption,
} from "@lexical/react/LexicalTypeaheadMenuPlugin";
import {
  $createTextNode,
  COMMAND_PRIORITY_CRITICAL,
  COMMAND_PRIORITY_HIGH,
  COMMAND_PRIORITY_NORMAL,
  KEY_ARROW_LEFT_COMMAND,
  KEY_ARROW_RIGHT_COMMAND,
  KEY_ENTER_COMMAND,
  KEY_ESCAPE_COMMAND,
  KEY_MODIFIER_COMMAND,
  KEY_TAB_COMMAND,
} from "lexical";
import { TerminalIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { cn } from "../lib/cn";
import { getModifierKey } from "../lib/platform";
import { useTypeaheadOpen } from "./TypeaheadOpenContext";
import { TypeaheadMenu } from "./TypeaheadMenu";

export type SlashCommandDescriptionLike = {
  name: string;
  description?: string | null;
};

export type SlashCommandCategory = "all" | "system" | "skills" | "plugins";

export type SlashCommandBadgeKey =
  | "badgeMemory"
  | "badgeCli"
  | "badgeSkill"
  | "badgePlugin";

export type SlashCommandArgHintKey =
  | "argOptionalNote"
  | "argOptionalInstructions"
  | "argOptionalTarget";

export type SlashCommandClassification = {
  category: Exclude<SlashCommandCategory, "all">;
  badgeKey: SlashCommandBadgeKey;
  argHintKey?: SlashCommandArgHintKey;
  namespace?: string;
  localName: string;
};

const KNOWN_CLI_COMMANDS = new Set([
  "batch",
  "bug",
  "claude-api",
  "clear",
  "compact",
  "config",
  "context",
  "cost",
  "debug",
  "doctor",
  "help",
  "init",
  "keybindings-help",
  "login",
  "logout",
  "loop",
  "mcp",
  "memory",
  "model",
  "permissions",
  "pr-comments",
  "release-notes",
  "review",
  "schedule",
  "security-review",
  "simplify",
  "status",
  "terminal-setup",
  "update-config",
  "vim",
]);

const CATEGORY_TABS: ReadonlyArray<{
  id: SlashCommandCategory;
  labelKey: string;
  fallback: string;
}> = [
  { id: "all", labelKey: "typeahead.categoryAll", fallback: "Tất cả" },
  {
    id: "system",
    labelKey: "typeahead.categorySystem",
    fallback: "Hệ thống",
  },
  { id: "skills", labelKey: "typeahead.categorySkills", fallback: "Skills" },
  {
    id: "plugins",
    labelKey: "typeahead.categoryPlugins",
    fallback: "Plugins",
  },
];

export function cleanSlashCommandDescription(
  raw?: string | null,
): string | null {
  if (!raw) return null;
  let cleaned = raw.replace(/\s+/g, " ").trim();
  if (!cleaned) return null;

  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"') && cleaned.length >= 2) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'") && cleaned.length >= 2)
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  } else if (cleaned.startsWith('"') || cleaned.startsWith("'")) {
    const quote = cleaned[0];
    if (cleaned.indexOf(quote, 1) === -1) {
      cleaned = cleaned.slice(1).trim();
    }
  }

  cleaned = cleaned.replace(/\\"/g, '"').replace(/\\'/g, "'").trim();
  return cleaned || null;
}

export function classifySlashCommand(
  cmd: SlashCommandDescriptionLike,
): SlashCommandClassification {
  const lower = cmd.name.toLowerCase();
  const colonIdx = cmd.name.indexOf(":");
  if (lower === "learn") {
    return {
      category: "system",
      badgeKey: "badgeMemory",
      argHintKey: "argOptionalNote",
      localName: cmd.name,
    };
  }
  if (colonIdx !== -1) {
    return {
      category: "plugins",
      badgeKey: "badgePlugin",
      namespace: cmd.name.slice(0, colonIdx),
      localName: cmd.name.slice(colonIdx + 1),
    };
  }
  if (KNOWN_CLI_COMMANDS.has(lower)) {
    const argHintKey: SlashCommandArgHintKey | undefined =
      lower === "compact"
        ? "argOptionalInstructions"
        : lower === "review"
          ? "argOptionalTarget"
          : undefined;
    return {
      category: "system",
      badgeKey: "badgeCli",
      argHintKey,
      localName: cmd.name,
    };
  }
  return {
    category: "skills",
    badgeKey: "badgeSkill",
    localName: cmd.name,
  };
}

class SlashCommandOption extends MenuOption {
  command: SlashCommandDescriptionLike;
  meta: SlashCommandClassification;
  cleanedDescription: string | null;

  constructor(command: SlashCommandDescriptionLike) {
    super(`slash-command-${command.name}`);
    this.command = command;
    this.meta = classifySlashCommand(command);
    this.cleanedDescription = cleanSlashCommandDescription(command.description);
  }
}

export function filterSlashCommands(
  all: SlashCommandDescriptionLike[],
  query: string,
  category: SlashCommandCategory = "all",
): SlashCommandDescriptionLike[] {
  const pool =
    category === "all"
      ? all
      : all.filter((c) => classifySlashCommand(c).category === category);

  const q = query.trim().toLowerCase();
  if (!q) return pool;

  const startsWith: SlashCommandDescriptionLike[] = [];
  const localStartsWith: SlashCommandDescriptionLike[] = [];
  const nameIncludes: SlashCommandDescriptionLike[] = [];
  const descIncludes: SlashCommandDescriptionLike[] = [];

  for (const cmd of pool) {
    const lowerName = cmd.name.toLowerCase();
    const meta = classifySlashCommand(cmd);
    const lowerLocal = meta.localName.toLowerCase();
    const cleanedDesc =
      cleanSlashCommandDescription(cmd.description)?.toLowerCase() ?? "";

    if (lowerName.startsWith(q)) {
      startsWith.push(cmd);
    } else if (lowerLocal.startsWith(q)) {
      localStartsWith.push(cmd);
    } else if (lowerName.includes(q)) {
      nameIncludes.push(cmd);
    } else if (cleanedDesc.includes(q)) {
      descIncludes.push(cmd);
    }
  }

  return [...startsWith, ...localStartsWith, ...nameIncludes, ...descIncludes];
}

export function SlashCommandTypeaheadPlugin({
  enabled,
  commands,
  isInitialized,
  isDiscovering,
  onExecuteCommand,
}: {
  enabled: boolean;
  commands: SlashCommandDescriptionLike[];
  isInitialized: boolean;
  isDiscovering: boolean;
  onExecuteCommand?: (commandPrompt: string) => void;
}) {
  const [editor] = useLexicalComposerContext();
  const { t } = useTranslation("common");
  const { setMenuOpen } = useTypeaheadOpen();
  const [options, setOptions] = useState<SlashCommandOption[]>([]);
  const [activeQuery, setActiveQuery] = useState<string | null>(null);
  const [activeCategory, setActiveCategory] =
    useState<SlashCommandCategory>("all");

  const isSlashMenuOpenRef = useRef(false);
  const optionsRef = useRef<SlashCommandOption[]>([]);
  const selectedIndexRef = useRef<number | null>(null);
  const activeQueryRef = useRef<string | null>(null);
  const visibleCategoriesRef = useRef<SlashCommandCategory[]>(["all"]);
  const runImmediatelyRef = useRef(false);
  const onExecuteCommandRef = useRef(onExecuteCommand);
  onExecuteCommandRef.current = onExecuteCommand;

  const setHighlightedIndexRef = useRef<((index: number) => void) | null>(null);
  const selectOptionAndCleanUpRef = useRef<
    ((option: SlashCommandOption) => void) | null
  >(null);

  const visibleCategories = useMemo<SlashCommandCategory[]>(() => {
    const counts: Record<Exclude<SlashCommandCategory, "all">, number> = {
      system: 0,
      skills: 0,
      plugins: 0,
    };
    for (const cmd of commands) {
      counts[classifySlashCommand(cmd).category] += 1;
    }
    const nonEmpty = (["system", "skills", "plugins"] as const).filter(
      (cat) => counts[cat] > 0,
    );
    return nonEmpty.length > 1 ? ["all", ...nonEmpty] : ["all"];
  }, [commands]);

  visibleCategoriesRef.current = visibleCategories;

  const closeTypeahead = useCallback(() => {
    editor.dispatchCommand(KEY_ESCAPE_COMMAND, new KeyboardEvent("keydown"));
  }, [editor]);

  const isLoading = !isInitialized && enabled;

  const refreshOptions = useCallback(
    (query: string | null, category: SlashCommandCategory) => {
      if (!enabled || query === null) {
        setOptions([]);
        optionsRef.current = [];
        return;
      }

      const effectiveCategory = visibleCategories.includes(category)
        ? category
        : "all";
      const next = filterSlashCommands(commands, query, effectiveCategory).map(
        (c) => new SlashCommandOption(c),
      );
      optionsRef.current = next;
      setOptions(next);
    },
    [commands, enabled, visibleCategories],
  );

  const updateQuery = useCallback(
    (query: string | null) => {
      activeQueryRef.current = query;
      setActiveQuery(query);
      refreshOptions(query, activeCategory);
    },
    [activeCategory, refreshOptions],
  );

  // Refresh options if command list or category changes while menu is open.
  useEffect(() => {
    if (activeQuery === null) return;
    refreshOptions(activeQuery, activeCategory);
  }, [activeCategory, activeQuery, refreshOptions]);

  useEffect(() => {
    if (!enabled) {
      isSlashMenuOpenRef.current = false;
      setMenuOpen("slash", false);
    }
    return () => {
      isSlashMenuOpenRef.current = false;
      setMenuOpen("slash", false);
    };
  }, [enabled, setMenuOpen]);

  // Own Tab / Enter / Cmd+Enter / category Left-Right while slash menu is open.
  useEffect(() => {
    const selectHighlighted = (runImmediately: boolean) => {
      const currentOpts = optionsRef.current;
      if (currentOpts.length === 0) {
        closeTypeahead();
        return;
      }
      const rawIdx = selectedIndexRef.current ?? 0;
      const target = currentOpts[rawIdx] ?? currentOpts[0];
      if (!target) {
        closeTypeahead();
        return;
      }
      runImmediatelyRef.current =
        runImmediately && Boolean(onExecuteCommandRef.current);
      selectOptionAndCleanUpRef.current?.(target);
    };

    const unregisterTab = editor.registerCommand(
      KEY_TAB_COMMAND,
      (event: KeyboardEvent | null) => {
        if (!isSlashMenuOpenRef.current) return false;
        if (event?.isComposing || editor.isComposing()) return false;
        event?.preventDefault();
        event?.stopPropagation();
        event?.stopImmediatePropagation();
        selectHighlighted(false);
        return true;
      },
      COMMAND_PRIORITY_HIGH,
    );

    const unregisterEnter = editor.registerCommand(
      KEY_ENTER_COMMAND,
      (event: KeyboardEvent | null) => {
        if (!isSlashMenuOpenRef.current) return false;
        if (event?.isComposing || editor.isComposing()) return false;
        event?.preventDefault();
        event?.stopPropagation();
        event?.stopImmediatePropagation();
        const runNow = Boolean(event?.metaKey || event?.ctrlKey);
        selectHighlighted(runNow);
        return true;
      },
      COMMAND_PRIORITY_CRITICAL,
    );

    const unregisterModifier = editor.registerCommand(
      KEY_MODIFIER_COMMAND,
      (event: KeyboardEvent) => {
        if (!isSlashMenuOpenRef.current) return false;
        if (event.isComposing || editor.isComposing()) return false;
        if (!(event.metaKey || event.ctrlKey) || event.key !== "Enter") {
          return false;
        }
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        selectHighlighted(true);
        return true;
      },
      COMMAND_PRIORITY_HIGH,
    );

    const cycleCategory = (delta: number, event: KeyboardEvent | null) => {
      if (!isSlashMenuOpenRef.current) return false;
      if ((activeQueryRef.current ?? "").length > 0) return false;
      const cats = visibleCategoriesRef.current;
      if (cats.length <= 1) return false;
      event?.preventDefault();
      event?.stopPropagation();
      setActiveCategory((prev) => {
        const idx = cats.indexOf(prev);
        const nextIdx =
          idx === -1 ? 0 : (idx + delta + cats.length) % cats.length;
        return cats[nextIdx];
      });
      setHighlightedIndexRef.current?.(0);
      return true;
    };

    const unregisterLeft = editor.registerCommand(
      KEY_ARROW_LEFT_COMMAND,
      (event: KeyboardEvent | null) => cycleCategory(-1, event),
      COMMAND_PRIORITY_HIGH,
    );

    const unregisterRight = editor.registerCommand(
      KEY_ARROW_RIGHT_COMMAND,
      (event: KeyboardEvent | null) => cycleCategory(1, event),
      COMMAND_PRIORITY_HIGH,
    );

    return () => {
      unregisterTab();
      unregisterEnter();
      unregisterModifier();
      unregisterLeft();
      unregisterRight();
    };
  }, [closeTypeahead, editor]);

  const hasVisibleResults = useMemo(() => {
    if (!enabled || activeQuery === null) return false;
    return true;
  }, [enabled, activeQuery]);

  const modKey = getModifierKey();

  return (
    <LexicalTypeaheadMenuPlugin<SlashCommandOption>
      commandPriority={COMMAND_PRIORITY_NORMAL}
      triggerFn={(text) => {
        const match = /^(\s*)\/([^\s/]*)$/.exec(text);
        if (!match) return null;

        const slashOffset = match[1].length;
        return {
          leadOffset: slashOffset,
          matchingString: match[2],
          replaceableString: match[0].slice(slashOffset),
        };
      }}
      options={options}
      onQueryChange={updateQuery}
      onOpen={() => {
        isSlashMenuOpenRef.current = true;
        runImmediatelyRef.current = false;
        setActiveCategory("all");
        setMenuOpen("slash", true);
      }}
      onClose={() => {
        isSlashMenuOpenRef.current = false;
        runImmediatelyRef.current = false;
        setMenuOpen("slash", false);
      }}
      onSelectOption={(option, nodeToReplace, closeMenu) => {
        const shouldRunNow = runImmediatelyRef.current;
        runImmediatelyRef.current = false;

        const commandText = `/${option.command.name}`;
        editor.update(() => {
          if (!nodeToReplace) return;

          const commandNode = $createTextNode(commandText);
          nodeToReplace.replace(commandNode);

          if (shouldRunNow) {
            commandNode.selectEnd();
          } else {
            const spaceNode = $createTextNode(" ");
            commandNode.insertAfter(spaceNode);
            spaceNode.select(1, 1);
          }
        });

        closeMenu();
        isSlashMenuOpenRef.current = false;
        setMenuOpen("slash", false);

        if (shouldRunNow) {
          onExecuteCommandRef.current?.(commandText);
        }
      }}
      menuRenderFn={(
        anchorRef,
        { selectedIndex, selectOptionAndCleanUp, setHighlightedIndex },
      ) => {
        selectedIndexRef.current = selectedIndex;
        selectOptionAndCleanUpRef.current = selectOptionAndCleanUp;
        setHighlightedIndexRef.current = setHighlightedIndex;

        if (!anchorRef.current) return null;
        if (!enabled) return null;
        if (!hasVisibleResults) return null;

        const isEmptyLibrary =
          !isLoading && !isDiscovering && commands.length === 0;
        const showLoadingRow = isLoading || isDiscovering;
        const loadingText = isLoading
          ? t("typeahead.loadingCommands", {
              defaultValue: "Đang tải danh sách lệnh…",
            })
          : t("typeahead.discoveringCommands", {
              defaultValue: "Đang quét thêm lệnh từ CLI…",
            });

        const safeSelectedIndex =
          options.length === 0
            ? 0
            : selectedIndex !== null &&
                selectedIndex >= 0 &&
                selectedIndex < options.length
              ? selectedIndex
              : 0;

        const fallbackSkillDesc = t("typeahead.customSkillDescription", {
          defaultValue: "Skill hoặc lệnh tuỳ chỉnh trong workspace",
        });

        return createPortal(
          <TypeaheadMenu
            anchorEl={anchorRef.current}
            editorEl={editor.getRootElement()}
            onClickOutside={closeTypeahead}
            className="w-[min(460px,calc(100vw-24px))]"
          >
            <TypeaheadMenu.Header className="py-1.5">
              <div className="flex w-full flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <span className="inline-flex items-center gap-half text-high">
                    <TerminalIcon
                      className="size-icon-xs text-brand shrink-0"
                      weight="bold"
                    />
                    {t("typeahead.commands")}
                  </span>

                  {visibleCategories.length > 1 && (
                    <div
                      className="flex flex-wrap items-center gap-1 ml-1"
                      role="tablist"
                      aria-label={t("typeahead.commands")}
                    >
                      {CATEGORY_TABS.filter((tab) =>
                        visibleCategories.includes(tab.id),
                      ).map((tab) => {
                        const isActive = activeCategory === tab.id;
                        return (
                          <button
                            key={tab.id}
                            type="button"
                            tabIndex={-1}
                            role="tab"
                            aria-selected={isActive}
                            onMouseDown={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                            }}
                            onClick={() => {
                              setActiveCategory(tab.id);
                              setHighlightedIndex(0);
                            }}
                            className={cn(
                              "px-1.5 py-0.5 rounded text-2xs transition-colors cursor-pointer",
                              isActive
                                ? "bg-brand/15 text-high font-medium border border-brand/40"
                                : "text-low hover:text-normal border border-transparent",
                            )}
                          >
                            {t(tab.labelKey, { defaultValue: tab.fallback })}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <span className="font-ibm-plex-mono tabular-nums text-2xs font-normal text-low shrink-0">
                  {options.length > 0
                    ? `${safeSelectedIndex + 1}/${options.length}`
                    : "0"}
                </span>
              </div>
            </TypeaheadMenu.Header>

            {isEmptyLibrary ? (
              <TypeaheadMenu.Empty>
                {t("typeahead.noCommands")}
              </TypeaheadMenu.Empty>
            ) : (
              <>
                <TypeaheadMenu.ScrollArea className="py-1">
                  {showLoadingRow && (
                    <div className="px-base py-half text-xs text-low select-none">
                      {loadingText}
                    </div>
                  )}

                  {options.length === 0 && !showLoadingRow ? (
                    <TypeaheadMenu.Empty>
                      {activeQuery
                        ? t("typeahead.noMatchingCommands", {
                            query: activeQuery,
                            defaultValue: `Không có lệnh khớp "/${activeQuery}"`,
                          })
                        : t("typeahead.noCommands")}
                    </TypeaheadMenu.Empty>
                  ) : (
                    options.map((option, index) => {
                      const isSelected = index === safeSelectedIndex;
                      const { meta, cleanedDescription } = option;
                      const badgeLabel = t(`typeahead.${meta.badgeKey}`, {
                        defaultValue:
                          meta.badgeKey === "badgeMemory"
                            ? "Bộ nhớ"
                            : meta.badgeKey === "badgePlugin"
                              ? "Plugin"
                              : meta.badgeKey === "badgeSkill"
                                ? "Skill"
                                : "CLI",
                      });
                      const argHint = meta.argHintKey
                        ? t(`typeahead.${meta.argHintKey}`, {
                            defaultValue:
                              meta.argHintKey === "argOptionalNote"
                                ? "[ghi chú]"
                                : meta.argHintKey === "argOptionalInstructions"
                                  ? "[hướng dẫn]"
                                  : "[PR/nhánh]",
                          })
                        : null;
                      const descriptionText =
                        cleanedDescription ?? fallbackSkillDesc;

                      return (
                        <TypeaheadMenu.Item
                          key={option.key}
                          isSelected={isSelected}
                          index={index}
                          setHighlightedIndex={setHighlightedIndex}
                          onClick={() => {
                            runImmediatelyRef.current = false;
                            selectOptionAndCleanUp(option);
                          }}
                          className={cn(
                            "px-base py-1.5 rounded-none border-l flex items-center justify-between gap-2",
                            isSelected
                              ? "border-l-brand bg-secondary text-high"
                              : "border-l-transparent hover:bg-secondary/60 text-normal",
                          )}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                              <span className="truncate font-ibm-plex-mono text-xs">
                                {meta.namespace ? (
                                  <>
                                    <span className="text-low">
                                      /{meta.namespace}:
                                    </span>
                                    <span className="font-semibold text-brand">
                                      {meta.localName}
                                    </span>
                                  </>
                                ) : (
                                  <span className="font-semibold text-brand">
                                    /{meta.localName}
                                  </span>
                                )}
                              </span>

                              {argHint && (
                                <span className="font-ibm-plex-mono text-2xs text-low shrink-0">
                                  {argHint}
                                </span>
                              )}

                              <span className="rounded border border-border bg-primary/60 px-1.5 py-px text-2xs text-low shrink-0">
                                {badgeLabel}
                              </span>
                            </div>

                            <div className="truncate text-2xs text-low mt-0.5">
                              {descriptionText}
                            </div>
                          </div>

                          {isSelected && (
                            <span className="shrink-0 rounded border border-border bg-primary/70 px-1.5 py-0.5 font-ibm-plex-mono text-2xs text-normal">
                              Tab / ↵
                            </span>
                          )}
                        </TypeaheadMenu.Item>
                      );
                    })
                  )}
                </TypeaheadMenu.ScrollArea>

                <div className="px-base py-1.5 border-t border-border bg-primary/50 flex items-center justify-between gap-2 text-2xs text-low">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <span>
                      <kbd className="rounded border border-border bg-secondary px-1 py-px font-ibm-plex-mono text-normal">
                        ↑↓
                      </kbd>{" "}
                      {t("typeahead.hintNavigate", { defaultValue: "Chọn" })}
                    </span>
                    {visibleCategories.length > 1 && !activeQuery && (
                      <span>
                        <kbd className="rounded border border-border bg-secondary px-1 py-px font-ibm-plex-mono text-normal">
                          ←→
                        </kbd>{" "}
                        {t("typeahead.hintCategory", {
                          defaultValue: "Nhóm",
                        })}
                      </span>
                    )}
                    <span>
                      <kbd className="rounded border border-border bg-secondary px-1 py-px font-ibm-plex-mono text-normal">
                        Tab
                      </kbd>
                      {" / "}
                      <kbd className="rounded border border-border bg-secondary px-1 py-px font-ibm-plex-mono text-normal">
                        ↵
                      </kbd>{" "}
                      {t("typeahead.hintFill", { defaultValue: "Điền lệnh" })}
                    </span>
                    {onExecuteCommand && (
                      <span>
                        <kbd className="rounded border border-border bg-secondary px-1 py-px font-ibm-plex-mono text-normal">
                          {modKey}↵
                        </kbd>{" "}
                        {t("typeahead.hintRunNow", {
                          defaultValue: "Chạy ngay",
                        })}
                      </span>
                    )}
                  </div>
                  <span className="shrink-0">
                    <kbd className="rounded border border-border bg-secondary px-1 py-px font-ibm-plex-mono text-normal">
                      Esc
                    </kbd>{" "}
                    {t("typeahead.hintClose", { defaultValue: "Đóng" })}
                  </span>
                </div>
              </>
            )}
          </TypeaheadMenu>,
          document.body,
        );
      }}
    />
  );
}
