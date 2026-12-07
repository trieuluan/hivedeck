import {
  useState,
  useCallback,
  useMemo,
  useEffect,
  useLayoutEffect,
  useRef,
} from "react";
import { createPortal } from "react-dom";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import {
  LexicalTypeaheadMenuPlugin,
  MenuOption,
} from "@lexical/react/LexicalTypeaheadMenuPlugin";
import {
  $createTextNode,
  $getSelection,
  $isRangeSelection,
  $isTextNode,
  $nodesOfType,
  COMMAND_PRIORITY_CRITICAL,
  COMMAND_PRIORITY_NORMAL,
  KEY_ENTER_COMMAND,
  KEY_ESCAPE_COMMAND,
  KEY_TAB_COMMAND,
  type LexicalNode,
} from "lexical";
import {
  BrainIcon,
  CheckIcon,
  FileTextIcon,
  GearIcon,
  PlugsIcon,
  PlusIcon,
  SparkleIcon,
  TagIcon,
  XIcon,
} from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { cn } from "../lib/cn";
import { useTypeaheadOpen } from "./TypeaheadOpenContext";
import { TypeaheadMenu } from "./TypeaheadMenu";
import { $createMentionPillNode, MentionPillNode } from "./mention-pill-node";

const MAX_ALL_FILE_RESULTS = 15;
const FILES_TAB_PAGE_SIZE = 40;

type DiffFileResult = {
  path: string;
  name: string;
  is_file: boolean;
  match_type: "FileName" | "DirectoryName" | "FullPath";
  score: bigint;
  isDiff?: boolean;
};

export type FileTagLike = {
  id: string | number;
  tag_name: string;
  content: string;
};

export type FileResultLike = {
  path: string;
  name: string;
  is_file: boolean;
  match_type: "FileName" | "DirectoryName" | "FullPath";
  score: bigint | number;
  isDiff?: boolean;
};

export type PluginMentionLike = {
  name: string;
  display_name?: string | null;
  description?: string | null;
  skills_count: number;
  mcp_count: number;
  roles: string[];
  forCrewOnly?: boolean;
  isOnDemand?: boolean;
  mcp_names?: string[];
  skill_names?: string[];
};

export type SkillMentionLike = {
  id: string;
  name: string;
  plugin_name: string;
  description?: string | null;
  forCrewOnly?: boolean;
  isOnDemand?: boolean;
};

export type MemoryMentionLike = {
  slug: string;
  category: string;
  content: string;
  scope: string;
  isOnDemand: boolean;
};

export type SearchResultItemLike =
  | {
      type: "plugin";
      plugin: PluginMentionLike;
    }
  | {
      type: "skill";
      skill: SkillMentionLike;
    }
  | {
      type: "memory";
      memory: MemoryMentionLike;
    }
  | {
      type: "tag";
      tag: FileTagLike;
    }
  | {
      type: "file";
      file: FileResultLike;
    }
  | {
      type: "create_tag";
    };

export type RepoLike = {
  id: string;
  name: string;
  display_name?: string | null;
};

type ChooseRepoResult = {
  repoId: string;
};

type SearchArgs = {
  repoIds?: string[];
};

type MentionTab = "all" | "files" | "plugins" | "skills" | "memories" | "tags";

type PinnableSearchItem = Exclude<SearchResultItemLike, { type: "create_tag" }>;

interface PinnedMentionEntry {
  key: string;
  label: string;
  item: PinnableSearchItem;
}

function getSearchItemKey(item: PinnableSearchItem): string {
  switch (item.type) {
    case "plugin":
      return `plugin:${item.plugin.name}`;
    case "skill":
      return `skill:${item.skill.id}`;
    case "memory":
      return `memory:${item.memory.slug}`;
    case "tag":
      return `tag:${item.tag.id}`;
    case "file":
      return `file:${item.file.path}`;
  }
}

function getItemAttachedKey(item: PinnableSearchItem): string {
  switch (item.type) {
    case "plugin":
      return `plugin:${item.plugin.name}`;
    case "skill":
      return `skill:${item.skill.name}`;
    case "memory":
      return `memory:${item.memory.slug}`;
    case "tag":
      return `tag:${item.tag.tag_name}`;
    case "file": {
      const fullPath = (item.file.path ?? item.file.name ?? "")
        .trim()
        .replace(/^@+/, "");
      return `file:${fullPath}`;
    }
  }
}

function isToggleableAttachedItem(item: PinnableSearchItem): boolean {
  return (
    item.type === "plugin" || item.type === "skill" || item.type === "memory"
  );
}

function getSearchItemShortLabel(item: PinnableSearchItem): string {
  switch (item.type) {
    case "plugin":
      return `@${item.plugin.name}`;
    case "skill":
      return item.skill.name;
    case "memory":
      return item.memory.slug;
    case "tag":
      return `@${item.tag.tag_name}`;
    case "file":
      return (
        item.file.name || item.file.path.split("/").pop() || item.file.path
      );
  }
}

function isAlwaysMentionItem(item: SearchResultItemLike): boolean {
  if (item.type === "plugin") return item.plugin.isOnDemand === false;
  if (item.type === "skill") return item.skill.isOnDemand === false;
  if (item.type === "memory") return item.memory.isOnDemand === false;
  return false;
}

function parseMentionQuery(rawQuery: string): {
  prefixTab: MentionTab | null;
  cleanQuery: string;
  rawPrefix: string;
} {
  if (rawQuery.startsWith("/")) {
    return {
      prefixTab: "files",
      cleanQuery: rawQuery.slice(1),
      rawPrefix: "/",
    };
  }
  if (rawQuery.startsWith("f:")) {
    return {
      prefixTab: "files",
      cleanQuery: rawQuery.slice(2),
      rawPrefix: "f:",
    };
  }
  if (rawQuery.startsWith("m:")) {
    return {
      prefixTab: "plugins",
      cleanQuery: rawQuery.slice(2),
      rawPrefix: "m:",
    };
  }
  if (rawQuery.startsWith("p:")) {
    return {
      prefixTab: "plugins",
      cleanQuery: rawQuery.slice(2),
      rawPrefix: "p:",
    };
  }
  if (rawQuery.startsWith("s:")) {
    return {
      prefixTab: "skills",
      cleanQuery: rawQuery.slice(2),
      rawPrefix: "s:",
    };
  }
  if (rawQuery.startsWith("t:")) {
    return {
      prefixTab: "tags",
      cleanQuery: rawQuery.slice(2),
      rawPrefix: "t:",
    };
  }
  if (rawQuery.startsWith("mem:")) {
    return {
      prefixTab: "memories",
      cleanQuery: rawQuery.slice(4),
      rawPrefix: "mem:",
    };
  }
  return { prefixTab: null, cleanQuery: rawQuery, rawPrefix: "" };
}

function buildNodesForItem(item: PinnableSearchItem): LexicalNode[] {
  if (item.type === "plugin") {
    return [
      $createMentionPillNode({
        kind: "plugin",
        value: item.plugin.name,
      }),
      $createTextNode(" "),
    ];
  }
  if (item.type === "skill") {
    return [
      $createMentionPillNode({
        kind: "skill",
        value: item.skill.name,
      }),
      $createTextNode(" "),
    ];
  }
  if (item.type === "memory") {
    return [
      $createMentionPillNode({
        kind: "memory",
        value: item.memory.slug,
      }),
      $createTextNode(" "),
    ];
  }
  if (item.type === "tag") {
    return [
      $createMentionPillNode({
        kind: "tag",
        value: item.tag.tag_name,
      }),
      $createTextNode(" "),
    ];
  }
  const fullPath = (item.file.path ?? item.file.name ?? "")
    .trim()
    .replace(/^@+/, "");
  if (!fullPath) return [];
  return [
    $createMentionPillNode({
      kind: "file",
      value: fullPath,
    }),
    $createTextNode(" "),
  ];
}

class FileTagOption extends MenuOption {
  item: SearchResultItemLike;

  constructor(item: SearchResultItemLike) {
    const key =
      item.type === "create_tag"
        ? "action-create-tag"
        : item.type === "plugin"
          ? `plugin-${item.plugin.name}`
          : item.type === "skill"
            ? `skill-${item.skill.id}`
            : item.type === "memory"
              ? `memory-${item.memory.slug}`
              : item.type === "tag"
                ? `tag-${item.tag.id}`
                : `file-${item.file.path}`;
    super(key);
    this.item = item;
  }
}

const PRIORITY_ROOT_FILES = new Set([
  "package.json",
  "cargo.toml",
  "pubspec.yaml",
  "pyproject.toml",
]);

function isKeyProjectFile(path: string): boolean {
  const lower = path.toLowerCase();
  const base = lower.split("/").pop() || lower;
  return base.startsWith("readme") || PRIORITY_ROOT_FILES.has(base);
}

function getMatchingDiffFiles(
  query: string,
  diffPaths: Set<string>,
): DiffFileResult[] {
  const lowerQuery = query.trim().toLowerCase();
  return Array.from(diffPaths)
    .filter((path) => {
      if (!lowerQuery) return true;
      const name = path.split("/").pop() || path;
      return (
        name.toLowerCase().includes(lowerQuery) ||
        path.toLowerCase().includes(lowerQuery)
      );
    })
    .map((path) => {
      const name = path.split("/").pop() || path;
      const nameMatches =
        !lowerQuery || name.toLowerCase().includes(lowerQuery);
      return {
        path,
        name,
        is_file: true,
        match_type: nameMatches ? ("FileName" as const) : ("FullPath" as const),
        score: BigInt(Number.MAX_SAFE_INTEGER),
        isDiff: true,
      };
    });
}

function searchWorkspaceFiles(
  query: string,
  workspaceFiles: string[],
  diffPaths: Set<string>,
  limit?: number,
): DiffFileResult[] {
  const seen = new Set<string>();
  const combined: string[] = [];
  for (const p of diffPaths) {
    if (p && !seen.has(p)) {
      seen.add(p);
      combined.push(p);
    }
  }
  for (const p of workspaceFiles) {
    if (p && !seen.has(p)) {
      seen.add(p);
      combined.push(p);
    }
  }

  const q = query.trim().toLowerCase();
  if (!q) {
    const sorted = combined.sort((a, b) => {
      const diffDiff = (diffPaths.has(a) ? 0 : 1) - (diffPaths.has(b) ? 0 : 1);
      if (diffDiff !== 0) return diffDiff;
      const keyDiff =
        (isKeyProjectFile(a) ? 0 : 1) - (isKeyProjectFile(b) ? 0 : 1);
      if (keyDiff !== 0) return keyDiff;
      const depthDiff = a.split("/").length - b.split("/").length;
      if (depthDiff !== 0) return depthDiff;
      return a.localeCompare(b);
    });
    const sliced = limit !== undefined ? sorted.slice(0, limit) : sorted;
    return sliced.map((path) => ({
      path,
      name: path.split("/").pop() || path,
      is_file: true,
      match_type: "FileName" as const,
      score: BigInt(diffPaths.has(path) ? Number.MAX_SAFE_INTEGER : 100),
      isDiff: diffPaths.has(path),
    }));
  }

  const scored: Array<{
    path: string;
    tier: number;
    matchType: "FileName" | "FullPath";
  }> = [];
  for (const path of combined) {
    const name = path.split("/").pop() || path;
    const nameLower = name.toLowerCase();
    const pathLower = path.toLowerCase();
    const isDiff = diffPaths.has(path);

    let tier = -1;
    let matchType: "FileName" | "FullPath" = "FullPath";
    if (nameLower === q) {
      tier = isDiff ? 0 : 1;
      matchType = "FileName";
    } else if (nameLower.startsWith(q)) {
      tier = isDiff ? 0 : 2;
      matchType = "FileName";
    } else if (nameLower.includes(q)) {
      tier = isDiff ? 0 : 3;
      matchType = "FileName";
    } else if (pathLower.includes(q)) {
      tier = isDiff ? 0 : 4;
      matchType = "FullPath";
    }

    if (tier >= 0) {
      scored.push({ path, tier, matchType });
    }
  }

  scored.sort((a, b) => {
    if (a.tier !== b.tier) return a.tier - b.tier;
    if (a.path.length !== b.path.length) return a.path.length - b.path.length;
    return a.path.localeCompare(b.path);
  });

  const slicedScored = limit !== undefined ? scored.slice(0, limit) : scored;
  return slicedScored.map(({ path, tier, matchType }) => ({
    path,
    name: path.split("/").pop() || path,
    is_file: true,
    match_type: matchType,
    score: BigInt(1000 - tier * 100),
    isDiff: diffPaths.has(path),
  }));
}

function getRepoDisplayName(repo: RepoLike): string {
  return repo.display_name || repo.name;
}

function MenuOpenLifecycleSync({
  onActiveChange,
}: {
  onActiveChange: (open: boolean) => void;
}) {
  useLayoutEffect(() => {
    onActiveChange(true);
    return () => {
      onActiveChange(false);
    };
  }, [onActiveChange]);

  return null;
}

type FileTagTypeaheadPluginProps = {
  repoIds?: string[];
  workspaceFiles?: string[];
  diffPaths?: Set<string>;
  preferredRepoId?: string | null;
  setPreferredRepoId?: (repoId: string | null) => void;
  listRecentRepos?: () => Promise<RepoLike[]>;
  getRepoById?: (repoId: string) => Promise<RepoLike | null>;
  chooseRepo?: (repos: RepoLike[]) => Promise<ChooseRepoResult | undefined>;
  onCreateTag?: () => Promise<boolean>;
  searchTagsAndFiles?: (
    query: string,
    args: SearchArgs,
  ) => Promise<SearchResultItemLike[]>;
  plugins?: PluginMentionLike[];
  skills?: SkillMentionLike[];
  memories?: MemoryMentionLike[];
};

export function FileTagTypeaheadPlugin({
  repoIds,
  workspaceFiles,
  diffPaths,
  preferredRepoId,
  setPreferredRepoId,
  listRecentRepos,
  getRepoById,
  chooseRepo,
  onCreateTag,
  searchTagsAndFiles,
  plugins,
  skills,
  memories,
}: FileTagTypeaheadPluginProps) {
  const [editor] = useLexicalComposerContext();
  const [options, setOptions] = useState<FileTagOption[]>([]);
  const [activeTab, setActiveTab] = useState<MentionTab>("all");
  const [filesTabVisibleCount, setFilesTabVisibleCount] =
    useState(FILES_TAB_PAGE_SIZE);
  const [pinnedItems, setPinnedItems] = useState<PinnedMentionEntry[]>([]);
  const [attachedCounts, setAttachedCounts] = useState<Map<string, number>>(
    () => new Map(),
  );
  const attachedCountsRef = useRef<Map<string, number>>(new Map());
  const [recentRepoCatalog, setRecentRepoCatalog] = useState<RepoLike[] | null>(
    null,
  );
  const [preferredRepoName, setPreferredRepoName] = useState<string | null>(
    null,
  );
  const [showMissingRepoState, setShowMissingRepoState] = useState(false);
  const [isChoosingRepo, setIsChoosingRepo] = useState(false);
  const { t } = useTranslation("common");
  const { setMenuOpen } = useTypeaheadOpen();
  const [isMentionMenuOpen, setIsMentionMenuOpen] = useState(false);
  const searchRequestRef = useRef(0);
  const lastRawQueryRef = useRef<string | null>(null);
  const lastPrefixTabRef = useRef<MentionTab | null>(null);

  // Refs for synchronous keyboard command handlers
  const isMenuOpenRef = useRef(false);
  const pinnedItemsRef = useRef<PinnedMentionEntry[]>([]);
  const filteredOptionsRef = useRef<FileTagOption[]>([]);
  const selectedIndexRef = useRef<number | null>(null);
  const activeTabRef = useRef<MentionTab>("all");
  const visibleTabsRef = useRef<MentionTab[]>(["all"]);
  const setHighlightedIndexRef = useRef<((index: number) => void) | null>(null);
  const selectOptionAndCleanUpRef = useRef<
    ((option: FileTagOption) => void) | null
  >(null);

  const handleMenuLifecycleChange = useCallback(
    (open: boolean) => {
      isMenuOpenRef.current = open;
      setIsMentionMenuOpen(open);
      setMenuOpen("mention", open);
      if (!open) {
        setPinnedItems([]);
      }
    },
    [setMenuOpen],
  );

  useEffect(() => {
    return () => {
      isMenuOpenRef.current = false;
      setMenuOpen("mention", false);
    };
  }, [setMenuOpen]);

  pinnedItemsRef.current = pinnedItems;
  attachedCountsRef.current = attachedCounts;
  activeTabRef.current = activeTab;

  const refreshAttachedCounts = useCallback(() => {
    const counts = new Map<string, number>();
    editor.getEditorState().read(() => {
      for (const node of $nodesOfType(MentionPillNode)) {
        const data = node.getData();
        const key = `${data.kind}:${data.value}`;
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    });
    attachedCountsRef.current = counts;
    setAttachedCounts(counts);
  }, [editor]);

  useEffect(() => {
    if (!isMentionMenuOpen) return;
    refreshAttachedCounts();
    return editor.registerUpdateListener(() => {
      refreshAttachedCounts();
    });
  }, [editor, isMentionMenuOpen, refreshAttachedCounts]);

  const removeAttachedPill = useCallback(
    (item: PinnableSearchItem) => {
      const targetKey = getItemAttachedKey(item);
      editor.update(() => {
        for (const node of $nodesOfType(MentionPillNode)) {
          const data = node.getData();
          if (`${data.kind}:${data.value}` === targetKey) {
            node.remove();
          }
        }
      });
      refreshAttachedCounts();
    },
    [editor, refreshAttachedCounts],
  );

  const effectiveDiffPaths = useMemo(
    () => diffPaths ?? new Set<string>(),
    [diffPaths],
  );
  const usePreferenceRepoSelection = repoIds === undefined;
  const canManageRepoPreference =
    usePreferenceRepoSelection &&
    !!setPreferredRepoId &&
    !!listRecentRepos &&
    !!chooseRepo;

  const effectiveRepoIds = useMemo(() => {
    if (!usePreferenceRepoSelection) {
      return repoIds;
    }
    return preferredRepoId ? [preferredRepoId] : undefined;
  }, [preferredRepoId, repoIds, usePreferenceRepoSelection]);

  const hasWorkspaceFiles = Boolean(
    workspaceFiles && workspaceFiles.length > 0,
  );
  const canSearchFiles = Boolean(
    hasWorkspaceFiles || (effectiveRepoIds && effectiveRepoIds.length),
  );

  const loadRecentRepos = useCallback(
    async (force = false): Promise<RepoLike[]> => {
      if (!force && recentRepoCatalog !== null) {
        return recentRepoCatalog;
      }
      if (!listRecentRepos) {
        setRecentRepoCatalog([]);
        return [];
      }
      const repos = await listRecentRepos();
      setRecentRepoCatalog(repos);
      return repos;
    },
    [listRecentRepos, recentRepoCatalog],
  );

  const runSearch = useCallback(
    async (rawQuery: string, overrideRepoIds?: string[]) => {
      const requestId = ++searchRequestRef.current;
      const { cleanQuery } = parseMentionQuery(rawQuery);
      const scopedRepoIds = overrideRepoIds ?? effectiveRepoIds;
      const useLocalWorkspaceIndex =
        overrideRepoIds === undefined &&
        Boolean(workspaceFiles && workspaceFiles.length > 0);
      const fileSearchEnabled = Boolean(
        useLocalWorkspaceIndex || (scopedRepoIds && scopedRepoIds.length > 0),
      );

      const localFiles = useLocalWorkspaceIndex
        ? searchWorkspaceFiles(cleanQuery, workspaceFiles!, effectiveDiffPaths)
        : fileSearchEnabled
          ? getMatchingDiffFiles(cleanQuery, effectiveDiffPaths)
          : [];
      const localFilePaths = new Set(localFiles.map((f) => f.path));

      try {
        const serverResults = searchTagsAndFiles
          ? await searchTagsAndFiles(cleanQuery, {
              repoIds: useLocalWorkspaceIndex ? undefined : scopedRepoIds,
            })
          : [];

        if (requestId !== searchRequestRef.current) {
          return;
        }

        const normalizedQuery = cleanQuery.trim().toLowerCase();
        const pluginResults: SearchResultItemLike[] = (plugins ?? [])
          .filter((p) => p.mcp_count > 0)
          .filter((p) => {
            if (!normalizedQuery) return true;
            return (
              p.name.toLowerCase().includes(normalizedQuery) ||
              (p.display_name ?? "").toLowerCase().includes(normalizedQuery) ||
              (p.description ?? "").toLowerCase().includes(normalizedQuery) ||
              (p.mcp_names ?? []).some((m) =>
                m.toLowerCase().includes(normalizedQuery),
              )
            );
          })
          .sort(
            (a, b) =>
              Number(a.isOnDemand === false) - Number(b.isOnDemand === false),
          )
          .slice(0, 20)
          .map((plugin) => ({ type: "plugin" as const, plugin }));

        const skillResults: SearchResultItemLike[] = (skills ?? [])
          .filter((s) => {
            if (!normalizedQuery) return true;
            return (
              s.name.toLowerCase().includes(normalizedQuery) ||
              s.plugin_name.toLowerCase().includes(normalizedQuery) ||
              (s.description ?? "").toLowerCase().includes(normalizedQuery)
            );
          })
          .sort(
            (a, b) =>
              Number(a.isOnDemand === false) - Number(b.isOnDemand === false),
          )
          .slice(0, 25)
          .map((skill) => ({ type: "skill" as const, skill }));

        const memoryResults: SearchResultItemLike[] = (memories ?? [])
          .filter((m) => {
            if (!normalizedQuery) return true;
            return (
              m.slug.toLowerCase().includes(normalizedQuery) ||
              m.category.toLowerCase().includes(normalizedQuery) ||
              m.content.toLowerCase().includes(normalizedQuery)
            );
          })
          .sort(
            (a, b) =>
              Number(a.isOnDemand === false) - Number(b.isOnDemand === false),
          )
          .slice(0, 25)
          .map((memory) => ({ type: "memory" as const, memory }));

        const tagResults = serverResults.filter((r) => r.type === "tag");
        const serverFileResults = useLocalWorkspaceIndex
          ? []
          : serverResults
              .filter(
                (r): r is Extract<SearchResultItemLike, { type: "file" }> =>
                  r.type === "file",
              )
              .filter((r) => !localFilePaths.has(r.file.path))
              .map((r) => ({
                type: "file" as const,
                file: {
                  ...r.file,
                  isDiff: effectiveDiffPaths.has(r.file.path),
                },
              }));

        const includeCreateTag = Boolean(onCreateTag) && !normalizedQuery;
        const createTagEntry: SearchResultItemLike[] = includeCreateTag
          ? [{ type: "create_tag" }]
          : [];

        // Prioritize Files first (diff files at top), then Plugins, Skills, Memories, Tags
        const mergedResults: SearchResultItemLike[] = [
          ...localFiles.map((file) => ({
            type: "file" as const,
            file,
          })),
          ...serverFileResults,
          ...pluginResults,
          ...skillResults,
          ...memoryResults,
          ...tagResults,
          ...createTagEntry,
        ];

        setOptions(mergedResults.map((result) => new FileTagOption(result)));
      } catch (err) {
        if (requestId === searchRequestRef.current) {
          setOptions([]);
        }
        console.error("Failed to search tags/files", {
          requestId,
          rawQuery,
          err,
        });
      }
    },
    [
      effectiveDiffPaths,
      effectiveRepoIds,
      memories,
      onCreateTag,
      plugins,
      searchTagsAndFiles,
      skills,
      workspaceFiles,
    ],
  );

  useEffect(() => {
    if (lastRawQueryRef.current !== null) {
      void runSearch(lastRawQueryRef.current);
    }
  }, [runSearch]);

  useEffect(() => {
    if (!usePreferenceRepoSelection || !preferredRepoId || !listRecentRepos) {
      if (!preferredRepoId) {
        setPreferredRepoName(null);
      }
      return;
    }

    let canceled = false;
    void loadRecentRepos()
      .then(async (recentRepos) => {
        if (canceled) return;

        const matchingRecentRepo = recentRepos.find(
          (repo) => repo.id === preferredRepoId,
        );
        if (matchingRecentRepo) {
          setPreferredRepoName(getRepoDisplayName(matchingRecentRepo));
          setShowMissingRepoState(false);
          return;
        }

        const existingRepo = getRepoById
          ? await getRepoById(preferredRepoId)
          : null;

        if (canceled) return;
        if (existingRepo) {
          setPreferredRepoName(getRepoDisplayName(existingRepo));
          setShowMissingRepoState(false);
          return;
        }

        setPreferredRepoName(null);
        setShowMissingRepoState(true);
        setPreferredRepoId?.(null);

        const queryToRefresh = lastRawQueryRef.current;
        if (queryToRefresh !== null) {
          void runSearch(queryToRefresh, []);
        }
      })
      .catch((err) => {
        console.error("Failed to load repos for file-search preference", err);
      });

    return () => {
      canceled = true;
    };
  }, [
    getRepoById,
    listRecentRepos,
    loadRecentRepos,
    preferredRepoId,
    runSearch,
    setPreferredRepoId,
    usePreferenceRepoSelection,
  ]);

  const handleChooseRepo = useCallback(async () => {
    if (!chooseRepo || !setPreferredRepoId) {
      return;
    }

    setIsChoosingRepo(true);
    try {
      const repos = await loadRecentRepos(true);
      const repoResult = await chooseRepo(repos);

      if (!repoResult?.repoId) {
        return;
      }

      const selectedRepo = repos.find((repo) => repo.id === repoResult.repoId);
      if (!selectedRepo) {
        return;
      }

      setPreferredRepoId(selectedRepo.id);
      setPreferredRepoName(getRepoDisplayName(selectedRepo));
      setShowMissingRepoState(false);

      const queryToRefresh = lastRawQueryRef.current;
      if (queryToRefresh !== null) {
        void runSearch(queryToRefresh, [selectedRepo.id]);
      }
    } catch (err) {
      console.error("Failed to choose repo for file search", err);
    } finally {
      setIsChoosingRepo(false);
    }
  }, [chooseRepo, loadRecentRepos, runSearch, setPreferredRepoId]);

  const closeTypeahead = useCallback(() => {
    editor.dispatchCommand(KEY_ESCAPE_COMMAND, new KeyboardEvent("keydown"));
  }, [editor]);

  const handleCreateTag = useCallback(async () => {
    closeTypeahead();
    if (!onCreateTag) {
      return;
    }

    try {
      const saved = await onCreateTag();
      if (saved) {
        const queryToRefresh = lastRawQueryRef.current;
        if (queryToRefresh !== null) {
          void runSearch(queryToRefresh);
        }
      }
    } catch {
      // User cancelled.
    }
  }, [closeTypeahead, onCreateTag, runSearch]);

  const replaceActiveMentionWithText = useCallback(
    (replacementText: string) => {
      editor.update(() => {
        const selection = $getSelection();
        if (!$isRangeSelection(selection) || !selection.isCollapsed()) return;
        const anchorNode = selection.anchor.getNode();
        if (!$isTextNode(anchorNode)) return;
        const offset = selection.anchor.offset;
        const textBeforeCursor = anchorNode.getTextContent().slice(0, offset);
        const match = /(?:^|\s)(@[^\s@]*)$/.exec(textBeforeCursor);
        if (!match) return;
        const tokenStart = offset - match[1].length;
        selection.anchor.set(anchorNode.getKey(), tokenStart, "text");
        selection.focus.set(anchorNode.getKey(), offset, "text");
        selection.removeText();
        const node = $createTextNode(replacementText);
        node.setFormat(0);
        selection.insertNodes([node]);
        node.select(replacementText.length, replacementText.length);
      });
    },
    [editor],
  );

  const insertItemsIntoEditor = useCallback(
    (
      items: PinnableSearchItem[],
      explicitNodeToReplace?: { replace: (n: LexicalNode) => void } | null,
    ) => {
      if (items.length === 0) return;

      editor.update(() => {
        const nodesToInsert: LexicalNode[] = [];
        for (const item of items) {
          nodesToInsert.push(...buildNodesForItem(item));
        }
        if (nodesToInsert.length === 0) return;

        if (explicitNodeToReplace) {
          const first = nodesToInsert[0];
          explicitNodeToReplace.replace(first);
          let cursorTarget: LexicalNode = first;
          for (let i = 1; i < nodesToInsert.length; i += 1) {
            cursorTarget.insertAfter(nodesToInsert[i]);
            cursorTarget = nodesToInsert[i];
          }
          if ($isTextNode(cursorTarget)) {
            cursorTarget.setFormat(0);
            cursorTarget.select(
              cursorTarget.getTextContentSize(),
              cursorTarget.getTextContentSize(),
            );
          }
          return;
        }

        const selection = $getSelection();
        if (!$isRangeSelection(selection) || !selection.isCollapsed()) return;
        const anchorNode = selection.anchor.getNode();
        if ($isTextNode(anchorNode)) {
          const offset = selection.anchor.offset;
          const textBeforeCursor = anchorNode.getTextContent().slice(0, offset);
          const match = /(?:^|\s)(@[^\s@]*)$/.exec(textBeforeCursor);
          if (match) {
            const tokenStart = offset - match[1].length;
            selection.anchor.set(anchorNode.getKey(), tokenStart, "text");
            selection.focus.set(anchorNode.getKey(), offset, "text");
            selection.removeText();
          }
        }
        selection.insertNodes(nodesToInsert);
        const lastNode = nodesToInsert[nodesToInsert.length - 1];
        if ($isTextNode(lastNode)) {
          lastNode.setFormat(0);
          lastNode.select(
            lastNode.getTextContentSize(),
            lastNode.getTextContentSize(),
          );
        }
      });
    },
    [editor],
  );

  const togglePinItem = useCallback(
    (item: PinnableSearchItem, resetQueryIfTyping = true) => {
      if (isAlwaysMentionItem(item)) return;
      const attachedKey = getItemAttachedKey(item);
      if (
        isToggleableAttachedItem(item) &&
        (attachedCountsRef.current.get(attachedKey) ?? 0) > 0
      ) {
        removeAttachedPill(item);
        return;
      }
      const key = getSearchItemKey(item);
      setPinnedItems((prev) => {
        const exists = prev.some((entry) => entry.key === key);
        if (exists) {
          return prev.filter((entry) => entry.key !== key);
        }
        return [
          ...prev,
          {
            key,
            label: getSearchItemShortLabel(item),
            item,
          },
        ];
      });

      if (resetQueryIfTyping && lastRawQueryRef.current !== null) {
        const { cleanQuery, rawPrefix } = parseMentionQuery(
          lastRawQueryRef.current,
        );
        if (cleanQuery.length > 0) {
          replaceActiveMentionWithText(`@${rawPrefix}`);
          setHighlightedIndexRef.current?.(0);
        }
      }
    },
    [removeAttachedPill, replaceActiveMentionWithText],
  );

  const commitPinnedItems = useCallback(() => {
    const itemsToInsert = pinnedItemsRef.current.map((e) => e.item);
    if (itemsToInsert.length === 0) return;
    insertItemsIntoEditor(itemsToInsert);
    setPinnedItems([]);
    closeTypeahead();
  }, [closeTypeahead, insertItemsIntoEditor]);

  const onQueryChange = useCallback(
    (query: string | null) => {
      if (query === null) {
        lastRawQueryRef.current = null;
        lastPrefixTabRef.current = null;
        setOptions([]);
        return;
      }

      lastRawQueryRef.current = query;
      setFilesTabVisibleCount(FILES_TAB_PAGE_SIZE);
      const { prefixTab } = parseMentionQuery(query);
      if (prefixTab !== null) {
        lastPrefixTabRef.current = prefixTab;
        setActiveTab(prefixTab);
      } else if (lastPrefixTabRef.current !== null) {
        lastPrefixTabRef.current = null;
        setActiveTab("all");
      }

      void runSearch(query);
    },
    [runSearch],
  );

  const tabCounts = useMemo(() => {
    const files = options.filter((o) => o.item.type === "file").length;
    const plg = options.filter((o) => o.item.type === "plugin").length;
    const skl = options.filter((o) => o.item.type === "skill").length;
    const mem = options.filter((o) => o.item.type === "memory").length;
    const tgs = options.filter((o) => o.item.type === "tag").length;
    return {
      all: Math.min(files, MAX_ALL_FILE_RESULTS) + plg + skl + mem + tgs,
      files,
      plugins: plg,
      skills: skl,
      memories: mem,
      tags: tgs,
    };
  }, [options]);

  const visibleTabs = useMemo<MentionTab[]>(() => {
    const tabs: MentionTab[] = ["all"];
    if (tabCounts.files > 0 || canSearchFiles || canManageRepoPreference) {
      tabs.push("files");
    }
    if (tabCounts.plugins > 0) tabs.push("plugins");
    if (tabCounts.skills > 0) tabs.push("skills");
    if (tabCounts.memories > 0) tabs.push("memories");
    if (tabCounts.tags > 0 || Boolean(onCreateTag)) tabs.push("tags");
    return tabs;
  }, [
    canManageRepoPreference,
    canSearchFiles,
    onCreateTag,
    tabCounts.files,
    tabCounts.memories,
    tabCounts.plugins,
    tabCounts.skills,
    tabCounts.tags,
  ]);

  visibleTabsRef.current = visibleTabs;

  // Ensure activeTab stays valid when visible tabs shrink
  useEffect(() => {
    if (!visibleTabs.includes(activeTab)) {
      setActiveTab("all");
    }
  }, [activeTab, visibleTabs]);

  const filteredOptions = useMemo(() => {
    if (activeTab === "all") {
      let seenFiles = 0;
      return options.filter((opt) => {
        if (opt.item.type === "file") {
          seenFiles += 1;
          return seenFiles <= MAX_ALL_FILE_RESULTS;
        }
        return true;
      });
    }
    if (activeTab === "files") {
      return options
        .filter((opt) => opt.item.type === "file")
        .slice(0, filesTabVisibleCount);
    }
    return options.filter((opt) => {
      if (opt.item.type === "plugin" && activeTab === "plugins") return true;
      if (opt.item.type === "skill" && activeTab === "skills") return true;
      if (opt.item.type === "memory" && activeTab === "memories") return true;
      if (
        activeTab === "tags" &&
        (opt.item.type === "tag" || opt.item.type === "create_tag")
      ) {
        return true;
      }
      return false;
    });
  }, [activeTab, filesTabVisibleCount, options]);

  filteredOptionsRef.current = filteredOptions;

  const loadMoreFiles = useCallback(() => {
    setFilesTabVisibleCount((prev) =>
      prev < tabCounts.files ? prev + FILES_TAB_PAGE_SIZE : prev,
    );
  }, [tabCounts.files]);

  useEffect(() => {
    if (activeTab !== "files") {
      setFilesTabVisibleCount(FILES_TAB_PAGE_SIZE);
    }
    if (isMenuOpenRef.current) {
      setHighlightedIndexRef.current?.(0);
    }
  }, [activeTab]);

  // Critical-priority Lexical command handlers + Ctrl+Space listener when menu is open
  useEffect(() => {
    const unregisterTab = editor.registerCommand(
      KEY_TAB_COMMAND,
      (event: KeyboardEvent | null) => {
        if (!isMenuOpenRef.current) return false;
        if (event?.isComposing || editor.isComposing()) return false;
        const tabs = visibleTabsRef.current;
        if (tabs.length <= 1) return true;
        event?.preventDefault();
        event?.stopPropagation();
        const dir = event?.shiftKey ? -1 : 1;
        setActiveTab((prev) => {
          const idx = tabs.indexOf(prev);
          const nextIdx =
            idx === -1 ? 0 : (idx + dir + tabs.length) % tabs.length;
          return tabs[nextIdx];
        });
        setHighlightedIndexRef.current?.(0);
        return true;
      },
      COMMAND_PRIORITY_CRITICAL,
    );

    const unregisterEnter = editor.registerCommand(
      KEY_ENTER_COMMAND,
      (event: KeyboardEvent | null) => {
        if (!isMenuOpenRef.current) return false;
        if (event?.isComposing || editor.isComposing()) return false;

        if (event?.shiftKey) {
          event.preventDefault();
          event.stopPropagation();
          event.stopImmediatePropagation();
          const currentOpts = filteredOptionsRef.current;
          const idx = selectedIndexRef.current ?? 0;
          const highlighted = currentOpts[idx] ?? currentOpts[0];
          if (highlighted && highlighted.item.type !== "create_tag") {
            togglePinItem(highlighted.item, true);
          }
          return true;
        }

        event?.preventDefault();
        event?.stopPropagation();
        event?.stopImmediatePropagation();

        if (pinnedItemsRef.current.length > 0) {
          commitPinnedItems();
          return true;
        }

        const currentOpts = filteredOptionsRef.current;
        const idx = selectedIndexRef.current ?? 0;
        const target = currentOpts[idx] ?? currentOpts[0];
        if (target) {
          selectOptionAndCleanUpRef.current?.(target);
        } else {
          closeTypeahead();
        }
        return true;
      },
      COMMAND_PRIORITY_CRITICAL,
    );

    return () => {
      unregisterTab();
      unregisterEnter();
    };
  }, [closeTypeahead, commitPinnedItems, editor, togglePinItem]);

  useEffect(() => {
    if (!isMentionMenuOpen) return;
    const rootEl = editor.getRootElement();
    if (!rootEl) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (!isMenuOpenRef.current) return;
      if (event.ctrlKey && event.code === "Space") {
        event.preventDefault();
        event.stopPropagation();
        const currentOpts = filteredOptionsRef.current;
        const idx = selectedIndexRef.current ?? 0;
        const highlighted = currentOpts[idx];
        if (highlighted && highlighted.item.type !== "create_tag") {
          togglePinItem(highlighted.item, true);
        }
      }
    };

    rootEl.addEventListener("keydown", handleKeyDown, true);
    return () => {
      rootEl.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [editor, isMentionMenuOpen, togglePinItem]);

  const pinnedKeySet = useMemo(
    () => new Set(pinnedItems.map((p) => p.key)),
    [pinnedItems],
  );

  return (
    <LexicalTypeaheadMenuPlugin<FileTagOption>
      commandPriority={COMMAND_PRIORITY_NORMAL}
      triggerFn={(text) => {
        const match = /(?:^|\s)@([^\s@]*)$/.exec(text);
        if (!match) return null;
        const offset = match.index + match[0].indexOf("@");
        return {
          leadOffset: offset,
          matchingString: match[1],
          replaceableString: match[0].slice(match[0].indexOf("@")),
        };
      }}
      options={filteredOptions}
      onQueryChange={onQueryChange}
      onOpen={() => {
        isMenuOpenRef.current = true;
        setActiveTab("all");
        setFilesTabVisibleCount(FILES_TAB_PAGE_SIZE);
        setPinnedItems([]);
        refreshAttachedCounts();
        setIsMentionMenuOpen(true);
        setMenuOpen("mention", true);
      }}
      onClose={() => {
        isMenuOpenRef.current = false;
        setPinnedItems([]);
        setIsMentionMenuOpen(false);
        setMenuOpen("mention", false);
      }}
      onSelectOption={(option, nodeToReplace, closeMenu) => {
        if (option.item.type === "create_tag") {
          closeMenu();
          void handleCreateTag();
          return;
        }

        if (pinnedItemsRef.current.length > 0) {
          insertItemsIntoEditor(
            pinnedItemsRef.current.map((p) => p.item),
            nodeToReplace,
          );
          setPinnedItems([]);
          closeMenu();
          return;
        }

        if (
          isToggleableAttachedItem(option.item) &&
          (attachedCountsRef.current.get(getItemAttachedKey(option.item)) ??
            0) > 0
        ) {
          if (nodeToReplace) {
            editor.update(() => {
              nodeToReplace.remove();
            });
          }
          closeMenu();
          return;
        }

        insertItemsIntoEditor([option.item], nodeToReplace);
        closeMenu();
      }}
      menuRenderFn={(
        anchorRef,
        { selectedIndex, selectOptionAndCleanUp, setHighlightedIndex },
      ) => {
        if (!anchorRef.current) return null;

        const safeSelectedIndex =
          selectedIndex !== null && selectedIndex < filteredOptions.length
            ? selectedIndex
            : filteredOptions.length > 0
              ? 0
              : null;

        selectedIndexRef.current = safeSelectedIndex;
        setHighlightedIndexRef.current = setHighlightedIndex;
        selectOptionAndCleanUpRef.current = selectOptionAndCleanUp;

        const showFilesSection = activeTab === "all" || activeTab === "files";
        const showTagsSection = activeTab === "all" || activeTab === "tags";

        const fileResults = filteredOptions.filter(
          (r) => r.item.type === "file",
        );
        const pluginResults = filteredOptions.filter(
          (r) => r.item.type === "plugin",
        );
        const skillResults = filteredOptions.filter(
          (r) => r.item.type === "skill",
        );
        const memoryResults = filteredOptions.filter(
          (r) => r.item.type === "memory",
        );
        const tagResults = filteredOptions.filter((r) => r.item.type === "tag");
        const createTagOption = filteredOptions.find(
          (r) => r.item.type === "create_tag",
        );

        const showChooseRepoControl =
          canManageRepoPreference && !preferredRepoId;
        const showSelectedRepoState =
          canManageRepoPreference && Boolean(preferredRepoId);

        const repoCtaLabel = isChoosingRepo
          ? t("typeahead.choosingRepo")
          : preferredRepoId
            ? t("typeahead.changeRepoWithSelection", {
                repoName: preferredRepoName ?? preferredRepoId,
              })
            : t("typeahead.chooseRepo");

        const activeOption =
          (safeSelectedIndex !== null
            ? filteredOptions[safeSelectedIndex]
            : null) ??
          filteredOptions[0] ??
          null;

        const allTabDefs: Array<{
          key: MentionTab;
          label: string;
          count: number;
        }> = [
          { key: "all", label: "Tất cả", count: tabCounts.all },
          { key: "files", label: "Files", count: tabCounts.files },
          { key: "plugins", label: "MCP", count: tabCounts.plugins },
          { key: "skills", label: "Skills", count: tabCounts.skills },
          { key: "memories", label: "Memory", count: tabCounts.memories },
          { key: "tags", label: "Tags", count: tabCounts.tags },
        ];
        const tabDefs = allTabDefs.filter((tab) =>
          visibleTabs.includes(tab.key),
        );

        const renderRoleBadge = (roles: string[], forCrewOnly?: boolean) => {
          if (forCrewOnly) {
            return (
              <span className="rounded bg-sky-500/15 border border-sky-500/30 px-1.5 py-0.5 text-[10px] font-medium text-sky-300 shrink-0">
                Cho Crew
              </span>
            );
          }
          if (roles.length === 0) return null;
          return (
            <span className="rounded bg-brand/15 px-1.5 py-0.5 text-[10px] font-medium text-brand shrink-0">
              {roles
                .map((r) =>
                  r === "crew" ? "Crew" : r === "captain" ? "Captain" : r,
                )
                .join(" · ")}
            </span>
          );
        };

        const renderCheckbox = (item: PinnableSearchItem) => {
          if (isAlwaysMentionItem(item)) {
            return (
              <span
                title="Đã tự động bật sẵn (Always) — không cần tích chọn"
                className="size-3.5 rounded-[3px] border border-emerald-500/35 bg-emerald-500/15 text-emerald-400 flex items-center justify-center shrink-0"
              >
                <CheckIcon className="size-2.5" weight="bold" />
              </span>
            );
          }
          const itemKey = getSearchItemKey(item);
          const isPinned = pinnedKeySet.has(itemKey);
          const isAttached =
            isToggleableAttachedItem(item) &&
            (attachedCounts.get(getItemAttachedKey(item)) ?? 0) > 0;
          const isChecked = isPinned || isAttached;
          return (
            <button
              type="button"
              tabIndex={-1}
              aria-label={
                isAttached
                  ? "Gỡ khỏi tin nhắn"
                  : isPinned
                    ? "Bỏ chọn"
                    : "Chọn nhiều"
              }
              title={
                isAttached ? "Đã gắn trong tin nhắn — bấm để gỡ" : undefined
              }
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                togglePinItem(item, true);
              }}
              className={cn(
                "size-3.5 rounded-[3px] border flex items-center justify-center shrink-0 transition-colors",
                isPinned
                  ? "bg-brand border-brand text-white"
                  : isAttached
                    ? "bg-sky-500/20 border-sky-400/60 text-sky-300 hover:bg-sky-500/30"
                    : "border-white/20 bg-white/[0.03] hover:border-white/40",
              )}
            >
              {isChecked && <CheckIcon className="size-2.5" weight="bold" />}
            </button>
          );
        };

        const renderAttachedBadge = (count: number) => {
          if (count <= 0) return null;
          return (
            <span className="rounded border border-sky-400/35 bg-sky-500/15 px-1.5 py-px text-[10px] font-medium text-sky-300 shrink-0">
              {count > 1 ? `Đã gắn ×${count}` : "Đã gắn"}
            </span>
          );
        };

        const renderPreviewPane = () => {
          if (!activeOption) {
            return (
              <div className="flex flex-col gap-2 text-xs text-low">
                <div className="font-medium text-high">
                  Tìm nhanh bằng tiền tố
                </div>
                <div className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1 text-[11px]">
                  <kbd className="rounded bg-white/[0.06] px-1.5 py-0.5 font-ibm-plex-mono text-high">
                    @/
                  </kbd>
                  <span>Chỉ tìm Files (hoặc @f:)</span>
                  <kbd className="rounded bg-white/[0.06] px-1.5 py-0.5 font-ibm-plex-mono text-high">
                    @m:
                  </kbd>
                  <span>Chỉ tìm MCP (hoặc @p:)</span>
                  <kbd className="rounded bg-white/[0.06] px-1.5 py-0.5 font-ibm-plex-mono text-high">
                    @s:
                  </kbd>
                  <span>Chỉ tìm Skills</span>
                  <kbd className="rounded bg-white/[0.06] px-1.5 py-0.5 font-ibm-plex-mono text-high">
                    @t:
                  </kbd>
                  <span>Chỉ tìm Tags / Snippets</span>
                </div>
              </div>
            );
          }

          const item = activeOption.item;
          if (item.type === "file") {
            return (
              <div className="flex flex-col gap-2 min-w-0">
                <div className="flex items-center gap-1.5">
                  <FileTextIcon
                    className="size-4 shrink-0 text-brand"
                    weight="bold"
                  />
                  <span className="font-medium text-xs text-high truncate">
                    {item.file.name}
                  </span>
                  {item.file.isDiff && (
                    <span className="rounded bg-amber-500/15 border border-amber-500/30 px-1.5 py-0.5 text-[10px] font-medium text-amber-300 shrink-0">
                      Diff
                    </span>
                  )}
                </div>
                <div className="rounded border border-white/[0.08] bg-[#1a1b21] px-2 py-1.5 font-ibm-plex-mono text-[11px] text-normal break-all">
                  {item.file.path}
                </div>
                <p className="text-[11px] text-low leading-relaxed">
                  Gắn pill tệp repo-relative vào hội thoại. Khi bấm sau khi gửi,
                  tệp sẽ mở trực tiếp trên Right Workbench.
                </p>
              </div>
            );
          }

          if (item.type === "plugin") {
            const plugin = item.plugin;
            return (
              <div className="flex flex-col gap-2 min-w-0">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <PlugsIcon
                      className="size-4 shrink-0 text-[#fb923c]"
                      weight="bold"
                    />
                    <div className="min-w-0">
                      <div className="font-medium text-xs text-high truncate">
                        {plugin.display_name || plugin.name}
                      </div>
                      <div className="font-ibm-plex-mono text-[10px] text-low truncate">
                        @{plugin.name}
                      </div>
                    </div>
                  </div>
                  {renderRoleBadge(plugin.roles, plugin.forCrewOnly)}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-low">
                  {plugin.mcp_count > 0 && (
                    <span className="rounded bg-white/[0.05] px-1.5 py-0.5">
                      {plugin.mcp_count} MCP
                    </span>
                  )}
                  {plugin.skills_count > 0 && (
                    <span className="rounded bg-white/[0.05] px-1.5 py-0.5">
                      {plugin.skills_count} skills
                    </span>
                  )}
                  {plugin.isOnDemand === false ? (
                    <span className="rounded bg-emerald-500/15 border border-emerald-500/30 px-1.5 py-0.5 text-emerald-300">
                      Luôn bật (Always)
                    </span>
                  ) : plugin.isOnDemand ? (
                    <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-300">
                      On-demand
                    </span>
                  ) : null}
                </div>

                {plugin.mcp_names && plugin.mcp_names.length > 0 && (
                  <div className="flex flex-col gap-1">
                    <span className="text-[10px] uppercase tracking-wider text-low">
                      MCP Servers
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {plugin.mcp_names.map((mcpName) => (
                        <span
                          key={mcpName}
                          className="rounded border border-white/[0.08] bg-[#1a1b21] px-1.5 py-0.5 font-ibm-plex-mono text-[10px] text-normal"
                        >
                          {mcpName}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {plugin.skill_names && plugin.skill_names.length > 0 && (
                  <div className="flex flex-col gap-1">
                    <span className="text-[10px] uppercase tracking-wider text-low">
                      Skills đi kèm
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {plugin.skill_names.slice(0, 8).map((skillName) => (
                        <span
                          key={skillName}
                          className="rounded bg-sky-500/10 px-1.5 py-0.5 text-[10px] text-sky-300"
                        >
                          {skillName}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {plugin.isOnDemand === false && (
                  <p className="rounded border border-emerald-500/25 bg-emerald-500/[0.08] px-2 py-1.5 text-[11px] text-emerald-200/90 leading-relaxed">
                    ✓ Đã tự động bật sẵn ở mọi phiên. Bạn không cần chọn để kích
                    hoạt — chỉ bấm chèn khi muốn nhắc đích danh model dùng công
                    cụ này trong câu lệnh.
                  </p>
                )}

                {plugin.forCrewOnly && (
                  <p className="rounded border border-sky-500/20 bg-sky-500/[0.07] px-2 py-1.5 text-[11px] text-sky-200/90 leading-relaxed">
                    {plugin.skills_count > 0
                      ? "Dành cho Crew: Captain sẽ giữ token để tự động gắn MCP & skills này khi tạo thẻ Kanban cho Crew."
                      : "Dành cho Crew: Captain sẽ giữ token để tự động gắn MCP này khi tạo thẻ Kanban cho Crew."}
                  </p>
                )}
              </div>
            );
          }

          if (item.type === "skill") {
            const skill = item.skill;
            return (
              <div className="flex flex-col gap-2 min-w-0">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <SparkleIcon
                      className="size-4 shrink-0 text-[#38bdf8]"
                      weight="bold"
                    />
                    <span className="font-medium text-xs text-high truncate">
                      {skill.name}
                    </span>
                  </div>
                  {skill.plugin_name && skill.plugin_name !== skill.name && (
                    <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-low shrink-0">
                      {skill.plugin_name}
                    </span>
                  )}
                </div>

                {(skill.forCrewOnly || skill.isOnDemand !== undefined) && (
                  <div className="flex flex-wrap gap-1">
                    {skill.forCrewOnly && (
                      <span className="rounded bg-sky-500/15 border border-sky-500/30 px-1.5 py-0.5 text-[10px] font-medium text-sky-300">
                        Cho Crew
                      </span>
                    )}
                    {skill.isOnDemand === false ? (
                      <span className="rounded bg-emerald-500/15 border border-emerald-500/30 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                        Luôn bật (Always)
                      </span>
                    ) : skill.isOnDemand ? (
                      <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-300">
                        On-demand
                      </span>
                    ) : null}
                  </div>
                )}

                <div className="rounded border border-white/[0.08] bg-[#1a1b21] p-2 text-[11px] text-normal leading-relaxed max-h-[160px] overflow-y-auto whitespace-pre-wrap">
                  {skill.description ||
                    "Kích hoạt skill này cho agent khi chạy."}
                </div>

                {skill.isOnDemand === false && (
                  <p className="rounded border border-emerald-500/25 bg-emerald-500/[0.08] px-2 py-1.5 text-[11px] text-emerald-200/90 leading-relaxed">
                    ✓ Đã tự động nạp sẵn ở mọi phiên. Chỉ bấm chèn khi muốn nhắc
                    đích danh model áp dụng skill này trong câu lệnh.
                  </p>
                )}

                {skill.forCrewOnly && (
                  <p className="rounded border border-sky-500/20 bg-sky-500/[0.07] px-2 py-1.5 text-[11px] text-sky-200/90 leading-relaxed">
                    Sẽ tự động được gắn vào thẻ Kanban & Crew workspace thay vì
                    chạy trên Captain.
                  </p>
                )}
              </div>
            );
          }

          if (item.type === "memory") {
            const memory = item.memory;
            return (
              <div className="flex flex-col gap-2 min-w-0">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <BrainIcon
                      className="size-4 shrink-0 text-[#ea762a]"
                      weight="bold"
                    />
                    <span className="font-ibm-plex-mono font-medium text-xs text-high truncate">
                      {memory.slug}
                    </span>
                  </div>
                  <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-low shrink-0">
                    {memory.scope} · {memory.category}
                  </span>
                </div>
                <div className="rounded border border-white/[0.08] bg-[#1a1b21] p-2 text-[11px] text-normal leading-relaxed max-h-[160px] overflow-y-auto whitespace-pre-wrap">
                  {memory.content}
                </div>
                <p className="text-[11px] text-low leading-relaxed">
                  {memory.isOnDemand
                    ? "On-demand: chèn @[memory:slug] để tự động bơm quy tắc này vào prompt của card/agent."
                    : "Always: đã tự động bơm ngầm ở mọi phiên của project này."}
                </p>
              </div>
            );
          }

          if (item.type === "tag") {
            return (
              <div className="flex flex-col gap-2 min-w-0">
                <div className="flex items-center gap-1.5">
                  <TagIcon
                    className="size-4 shrink-0 text-[#a78bfa]"
                    weight="bold"
                  />
                  <span className="font-medium text-xs text-high truncate">
                    @{item.tag.tag_name}
                  </span>
                </div>
                <div className="rounded border border-white/[0.08] bg-[#1a1b21] p-2 font-ibm-plex-mono text-[11px] text-normal leading-relaxed max-h-[160px] overflow-y-auto whitespace-pre-wrap">
                  {item.tag.content || "(Trống)"}
                </div>
                <p className="text-[11px] text-low leading-relaxed">
                  Chèn thành pill gọn, tự bung nội dung khi gửi. Nhấn đúp vào
                  pill trong ô chat nếu muốn bung ra sửa chữ.
                </p>
              </div>
            );
          }

          return (
            <div className="flex flex-col gap-2 min-w-0">
              <div className="flex items-center gap-1.5">
                <PlusIcon
                  className="size-4 shrink-0 text-brand"
                  weight="bold"
                />
                <span className="font-medium text-xs text-high">
                  {t("typeahead.createTag")}
                </span>
              </div>
              <p className="text-[11px] text-low leading-relaxed">
                Tạo snippet văn bản tái sử dụng nhanh bằng cú pháp `@ten_tag`.
              </p>
            </div>
          );
        };

        return createPortal(
          <TypeaheadMenu
            anchorEl={anchorRef.current}
            editorEl={editor.getRootElement()}
            onClickOutside={closeTypeahead}
            className="w-[min(640px,calc(100vw-24px))] !bg-[#17181d] border-white/[0.12] shadow-2xl"
          >
            <MenuOpenLifecycleSync onActiveChange={handleMenuLifecycleChange} />
            {/* Header Tab Bar */}
            <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 border-b border-white/[0.08] bg-[#14151a]">
              <div className="flex items-center gap-1 overflow-x-auto">
                {tabDefs.map((tab) => {
                  const isActive = activeTab === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      tabIndex={-1}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                      }}
                      onClick={() => {
                        setActiveTab(tab.key);
                        setHighlightedIndex(0);
                      }}
                      className={cn(
                        "px-2 py-0.5 rounded text-[11px] font-medium transition-colors flex items-center gap-1 shrink-0",
                        isActive
                          ? "bg-brand text-white"
                          : "text-low hover:text-high hover:bg-white/[0.06]",
                      )}
                    >
                      <span>{tab.label}</span>
                      {tab.count > 0 && (
                        <span
                          className={cn(
                            "text-[10px]",
                            isActive ? "text-white/80" : "text-low/70",
                          )}
                        >
                          {tab.count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              {tabDefs.length > 1 && (
                <kbd className="hidden sm:inline-flex items-center rounded border border-white/[0.1] bg-white/[0.04] px-1.5 py-0.5 font-ibm-plex-mono text-[10px] text-low shrink-0">
                  Tab
                </kbd>
              )}
            </div>

            {/* Multi-select Pinned Tray */}
            {pinnedItems.length > 0 && (
              <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 border-b border-white/[0.08] bg-white/[0.025]">
                <div className="flex items-center gap-1 flex-wrap min-w-0">
                  <span className="text-[11px] text-low shrink-0 mr-0.5">
                    Đã chọn:
                  </span>
                  {pinnedItems.map((entry) => (
                    <span
                      key={entry.key}
                      className="inline-flex items-center gap-1 rounded bg-white/[0.08] border border-white/[0.1] px-1.5 py-0.5 text-[11px] text-high max-w-[140px]"
                    >
                      <span className="truncate">{entry.label}</span>
                      <button
                        type="button"
                        tabIndex={-1}
                        aria-label={`Bỏ ${entry.label}`}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                        }}
                        onClick={() => togglePinItem(entry.item, false)}
                        className="text-low hover:text-high shrink-0"
                      >
                        <XIcon className="size-2.5" weight="bold" />
                      </button>
                    </span>
                  ))}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    tabIndex={-1}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                    }}
                    onClick={() => setPinnedItems([])}
                    className="px-1.5 py-0.5 rounded text-[11px] text-low hover:text-high"
                  >
                    Xóa
                  </button>
                  <button
                    type="button"
                    tabIndex={-1}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                    }}
                    onClick={commitPinnedItems}
                    className="px-2 py-0.5 rounded bg-brand text-white text-[11px] font-medium hover:opacity-90"
                  >
                    Chèn ({pinnedItems.length}) ↵
                  </button>
                </div>
              </div>
            )}

            {/* Split Two-Column Body */}
            <div className="flex h-[272px] min-h-[160px] max-h-[calc(var(--typeahead-menu-max-height,360px)-72px)]">
              {/* Left Column: Compact 1-Line List */}
              <div className="w-full sm:w-[58%] flex flex-col min-w-0 sm:border-r sm:border-white/[0.08]">
                <TypeaheadMenu.ScrollArea
                  className="py-1"
                  onScroll={(e) => {
                    if (
                      activeTab !== "files" ||
                      fileResults.length >= tabCounts.files
                    ) {
                      return;
                    }
                    const el = e.currentTarget;
                    if (el.scrollHeight - el.scrollTop - el.clientHeight < 80) {
                      loadMoreFiles();
                    }
                  }}
                >
                  {showFilesSection && (
                    <>
                      {fileResults.length > 0 && activeTab === "all" && (
                        <TypeaheadMenu.SectionHeader>
                          {t("typeahead.files")}
                        </TypeaheadMenu.SectionHeader>
                      )}
                      {showMissingRepoState && (
                        <TypeaheadMenu.Empty>
                          {t("typeahead.missingRepo")}
                        </TypeaheadMenu.Empty>
                      )}
                      {(showChooseRepoControl || showSelectedRepoState) && (
                        <TypeaheadMenu.Action
                          onClick={() => {
                            void handleChooseRepo();
                          }}
                          disabled={isChoosingRepo}
                        >
                          <span className="flex items-center gap-half text-xs">
                            <GearIcon className="size-icon-xs" weight="bold" />
                            <span>{repoCtaLabel}</span>
                          </span>
                        </TypeaheadMenu.Action>
                      )}
                      {fileResults.map((option) => {
                        if (option.item.type !== "file") return null;
                        const item = option.item;
                        const file = item.file;
                        const attachedCount =
                          attachedCounts.get(getItemAttachedKey(item)) ?? 0;
                        const index = filteredOptions.indexOf(option);
                        const isSelected = index === safeSelectedIndex;
                        return (
                          <TypeaheadMenu.Item
                            key={option.key}
                            isSelected={isSelected}
                            index={index}
                            setHighlightedIndex={setHighlightedIndex}
                            onClick={() => selectOptionAndCleanUp(option)}
                            className={cn(
                              "h-8 py-0 px-2 rounded-none flex items-center justify-between gap-2 border-l-2",
                              isSelected
                                ? "border-l-brand bg-white/[0.08] text-high"
                                : cn(
                                    "border-l-transparent hover:bg-white/[0.04]",
                                    attachedCount > 0 && "bg-sky-500/[0.04]",
                                  ),
                            )}
                          >
                            <div className="flex items-center gap-1.5 min-w-0 flex-1">
                              {renderCheckbox(item)}
                              <FileTextIcon
                                className="size-3.5 shrink-0 text-low"
                                weight="regular"
                              />
                              <span className="text-xs font-medium truncate">
                                {file.name}
                              </span>
                              <span className="text-[11px] text-low/75 truncate">
                                {file.path}
                              </span>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              {renderAttachedBadge(attachedCount)}
                              {file.isDiff && (
                                <span className="rounded bg-amber-500/15 px-1 py-px text-[10px] font-medium text-amber-300 shrink-0">
                                  Diff
                                </span>
                              )}
                            </div>
                          </TypeaheadMenu.Item>
                        );
                      })}
                      {activeTab === "files" &&
                        fileResults.length < tabCounts.files && (
                          <button
                            type="button"
                            tabIndex={-1}
                            onMouseDown={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                            }}
                            onClick={loadMoreFiles}
                            className="w-full px-2.5 py-1.5 text-left text-[11px] text-low hover:text-high hover:bg-white/[0.04] transition-colors"
                          >
                            Đang hiện {fileResults.length}/{tabCounts.files} tệp
                            — cuộn hoặc bấm để tải thêm
                          </button>
                        )}
                    </>
                  )}

                  {pluginResults.length > 0 &&
                    (() => {
                      const onDemandPlugins = pluginResults.filter(
                        (o) =>
                          o.item.type === "plugin" &&
                          o.item.plugin.isOnDemand !== false,
                      );
                      const alwaysPlugins = pluginResults.filter(
                        (o) =>
                          o.item.type === "plugin" &&
                          o.item.plugin.isOnDemand === false,
                      );
                      const renderPluginRow = (option: FileTagOption) => {
                        if (option.item.type !== "plugin") return null;
                        const item = option.item;
                        const plugin = item.plugin;
                        const isAlways = plugin.isOnDemand === false;
                        const attachedCount =
                          attachedCounts.get(getItemAttachedKey(item)) ?? 0;
                        const index = filteredOptions.indexOf(option);
                        const isSelected = index === safeSelectedIndex;
                        return (
                          <TypeaheadMenu.Item
                            key={option.key}
                            isSelected={isSelected}
                            index={index}
                            setHighlightedIndex={setHighlightedIndex}
                            onClick={() => selectOptionAndCleanUp(option)}
                            className={cn(
                              "h-8 py-0 px-2 rounded-none flex items-center justify-between gap-2 border-l-2",
                              isSelected
                                ? "border-l-brand bg-white/[0.08] text-high"
                                : cn(
                                    "border-l-transparent hover:bg-white/[0.04]",
                                    attachedCount > 0 && "bg-sky-500/[0.04]",
                                    isAlways && "opacity-75 hover:opacity-100",
                                  ),
                            )}
                          >
                            <div className="flex items-center gap-1.5 min-w-0 flex-1">
                              {renderCheckbox(item)}
                              <PlugsIcon
                                className="size-3.5 shrink-0 text-[#fb923c]"
                                weight="regular"
                              />
                              <span className="text-xs font-medium truncate">
                                {plugin.display_name || plugin.name}
                              </span>
                              <span className="text-[11px] text-low/75 truncate">
                                @{plugin.name}
                              </span>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              {!isAlways && renderAttachedBadge(attachedCount)}
                              {renderRoleBadge(
                                plugin.roles,
                                plugin.forCrewOnly,
                              )}
                              {isAlways && (
                                <span className="rounded-full border border-emerald-500/35 bg-emerald-500/12 px-1.5 py-px text-[10px] font-medium text-emerald-300 shrink-0">
                                  Luôn bật
                                </span>
                              )}
                            </div>
                          </TypeaheadMenu.Item>
                        );
                      };

                      return (
                        <>
                          {fileResults.length > 0 && activeTab === "all" && (
                            <TypeaheadMenu.Divider />
                          )}
                          {activeTab === "all" && (
                            <TypeaheadMenu.SectionHeader>
                              MCP
                            </TypeaheadMenu.SectionHeader>
                          )}
                          {onDemandPlugins.map(renderPluginRow)}
                          {alwaysPlugins.length > 0 && (
                            <>
                              <div
                                className={cn(
                                  "px-2 py-1 flex items-center justify-between text-[10px] text-low",
                                  onDemandPlugins.length > 0 &&
                                    "mt-1 pt-1.5 border-t border-white/[0.06]",
                                )}
                              >
                                <span className="font-semibold text-emerald-400/90">
                                  Đã tự động bật sẵn (Always)
                                </span>
                                <span className="text-low/75">
                                  Click để nhắc tên
                                </span>
                              </div>
                              {alwaysPlugins.map(renderPluginRow)}
                            </>
                          )}
                        </>
                      );
                    })()}

                  {skillResults.length > 0 &&
                    (() => {
                      const onDemandSkills = skillResults.filter(
                        (o) =>
                          o.item.type === "skill" &&
                          o.item.skill.isOnDemand !== false,
                      );
                      const alwaysSkills = skillResults.filter(
                        (o) =>
                          o.item.type === "skill" &&
                          o.item.skill.isOnDemand === false,
                      );
                      const renderSkillRow = (option: FileTagOption) => {
                        if (option.item.type !== "skill") return null;
                        const item = option.item;
                        const skill = item.skill;
                        const isAlways = skill.isOnDemand === false;
                        const attachedCount =
                          attachedCounts.get(getItemAttachedKey(item)) ?? 0;
                        const index = filteredOptions.indexOf(option);
                        const isSelected = index === safeSelectedIndex;
                        return (
                          <TypeaheadMenu.Item
                            key={option.key}
                            isSelected={isSelected}
                            index={index}
                            setHighlightedIndex={setHighlightedIndex}
                            onClick={() => selectOptionAndCleanUp(option)}
                            className={cn(
                              "h-8 py-0 px-2 rounded-none flex items-center justify-between gap-2 border-l-2",
                              isSelected
                                ? "border-l-brand bg-white/[0.08] text-high"
                                : cn(
                                    "border-l-transparent hover:bg-white/[0.04]",
                                    attachedCount > 0 && "bg-sky-500/[0.04]",
                                    isAlways && "opacity-75 hover:opacity-100",
                                  ),
                            )}
                          >
                            <div className="flex items-center gap-1.5 min-w-0 flex-1">
                              {renderCheckbox(item)}
                              <SparkleIcon
                                className="size-3.5 shrink-0 text-[#38bdf8]"
                                weight="regular"
                              />
                              <span className="text-xs font-medium truncate">
                                {skill.name}
                              </span>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              {!isAlways && renderAttachedBadge(attachedCount)}
                              {skill.forCrewOnly && (
                                <span className="rounded bg-sky-500/15 border border-sky-500/30 px-1 py-px text-[10px] font-medium text-sky-300">
                                  Cho Crew
                                </span>
                              )}
                              {skill.plugin_name &&
                                skill.plugin_name !== skill.name && (
                                  <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-low max-w-[90px] truncate">
                                    {skill.plugin_name}
                                  </span>
                                )}
                              {isAlways && (
                                <span className="rounded-full border border-emerald-500/35 bg-emerald-500/12 px-1.5 py-px text-[10px] font-medium text-emerald-300 shrink-0">
                                  Luôn bật
                                </span>
                              )}
                            </div>
                          </TypeaheadMenu.Item>
                        );
                      };

                      return (
                        <>
                          {(fileResults.length > 0 ||
                            pluginResults.length > 0) &&
                            activeTab === "all" && <TypeaheadMenu.Divider />}
                          {activeTab === "all" && (
                            <TypeaheadMenu.SectionHeader>
                              Skills
                            </TypeaheadMenu.SectionHeader>
                          )}
                          {onDemandSkills.map(renderSkillRow)}
                          {alwaysSkills.length > 0 && (
                            <>
                              <div
                                className={cn(
                                  "px-2 py-1 flex items-center justify-between text-[10px] text-low",
                                  onDemandSkills.length > 0 &&
                                    "mt-1 pt-1.5 border-t border-white/[0.06]",
                                )}
                              >
                                <span className="font-semibold text-emerald-400/90">
                                  Đã tự động bật sẵn (Always)
                                </span>
                                <span className="text-low/75">
                                  Click để nhắc tên
                                </span>
                              </div>
                              {alwaysSkills.map(renderSkillRow)}
                            </>
                          )}
                        </>
                      );
                    })()}

                  {memoryResults.length > 0 &&
                    (() => {
                      const onDemandMemories = memoryResults.filter(
                        (o) =>
                          o.item.type === "memory" && o.item.memory.isOnDemand,
                      );
                      const alwaysMemories = memoryResults.filter(
                        (o) =>
                          o.item.type === "memory" && !o.item.memory.isOnDemand,
                      );
                      const renderMemoryRow = (option: FileTagOption) => {
                        if (option.item.type !== "memory") return null;
                        const item = option.item;
                        const memory = item.memory;
                        const isAlways = !memory.isOnDemand;
                        const attachedCount =
                          attachedCounts.get(getItemAttachedKey(item)) ?? 0;
                        const index = filteredOptions.indexOf(option);
                        const isSelected = index === safeSelectedIndex;
                        return (
                          <TypeaheadMenu.Item
                            key={option.key}
                            isSelected={isSelected}
                            index={index}
                            setHighlightedIndex={setHighlightedIndex}
                            onClick={() => selectOptionAndCleanUp(option)}
                            className={cn(
                              "h-8 py-0 px-2 rounded-none flex items-center justify-between gap-2 border-l-2",
                              isSelected
                                ? "border-l-brand bg-white/[0.08] text-high"
                                : cn(
                                    "border-l-transparent hover:bg-white/[0.04]",
                                    attachedCount > 0 && "bg-sky-500/[0.04]",
                                    isAlways && "opacity-75 hover:opacity-100",
                                  ),
                            )}
                          >
                            <div className="flex items-center gap-1.5 min-w-0 flex-1">
                              {renderCheckbox(item)}
                              <BrainIcon
                                className="size-3.5 shrink-0 text-[#ea762a]"
                                weight="regular"
                              />
                              <span className="font-ibm-plex-mono text-xs font-medium truncate">
                                {memory.slug}
                              </span>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              {!isAlways && renderAttachedBadge(attachedCount)}
                              <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-low">
                                {memory.category}
                              </span>
                              {isAlways && (
                                <span className="rounded-full border border-emerald-500/35 bg-emerald-500/12 px-1.5 py-px text-[10px] font-medium text-emerald-300 shrink-0">
                                  Always
                                </span>
                              )}
                            </div>
                          </TypeaheadMenu.Item>
                        );
                      };

                      return (
                        <>
                          {(fileResults.length > 0 ||
                            pluginResults.length > 0 ||
                            skillResults.length > 0) &&
                            activeTab === "all" && <TypeaheadMenu.Divider />}
                          {activeTab === "all" && (
                            <TypeaheadMenu.SectionHeader>
                              Memory
                            </TypeaheadMenu.SectionHeader>
                          )}
                          {onDemandMemories.map(renderMemoryRow)}
                          {alwaysMemories.length > 0 && (
                            <>
                              <div
                                className={cn(
                                  "px-2 py-1 flex items-center justify-between text-[10px] text-low",
                                  onDemandMemories.length > 0 &&
                                    "mt-1 pt-1.5 border-t border-white/[0.06]",
                                )}
                              >
                                <span className="font-semibold text-emerald-400/90">
                                  Đã tự động bật sẵn (Always)
                                </span>
                                <span className="text-low/75">
                                  Click để nhắc tên
                                </span>
                              </div>
                              {alwaysMemories.map(renderMemoryRow)}
                            </>
                          )}
                        </>
                      );
                    })()}

                  {showTagsSection &&
                    (tagResults.length > 0 || createTagOption) && (
                      <>
                        {(fileResults.length > 0 ||
                          pluginResults.length > 0 ||
                          skillResults.length > 0 ||
                          memoryResults.length > 0) &&
                          activeTab === "all" && <TypeaheadMenu.Divider />}
                        {activeTab === "all" && (
                          <TypeaheadMenu.SectionHeader>
                            {t("typeahead.tags")}
                          </TypeaheadMenu.SectionHeader>
                        )}
                        {tagResults.map((option) => {
                          if (option.item.type !== "tag") return null;
                          const item = option.item;
                          const tag = item.tag;
                          const index = filteredOptions.indexOf(option);
                          const isSelected = index === safeSelectedIndex;
                          const singleLinePreview = tag.content
                            ? tag.content
                                .replace(/\s+/g, " ")
                                .trim()
                                .slice(0, 90)
                            : "";
                          return (
                            <TypeaheadMenu.Item
                              key={option.key}
                              isSelected={isSelected}
                              index={index}
                              setHighlightedIndex={setHighlightedIndex}
                              onClick={() => selectOptionAndCleanUp(option)}
                              className={cn(
                                "h-8 py-0 px-2 rounded-none flex items-center justify-between gap-2 border-l-2",
                                isSelected
                                  ? "border-l-brand bg-white/[0.08] text-high"
                                  : "border-l-transparent hover:bg-white/[0.04]",
                              )}
                            >
                              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                                {renderCheckbox(item)}
                                <TagIcon
                                  className="size-3.5 shrink-0 text-[#a78bfa]"
                                  weight="regular"
                                />
                                <span className="text-xs font-medium text-high shrink-0 max-w-[150px] truncate">
                                  @{tag.tag_name}
                                </span>
                                {singleLinePreview && (
                                  <span className="text-[11px] text-low/70 truncate flex-1 min-w-0">
                                    {singleLinePreview}
                                  </span>
                                )}
                              </div>
                            </TypeaheadMenu.Item>
                          );
                        })}
                        {createTagOption &&
                          (() => {
                            const index =
                              filteredOptions.indexOf(createTagOption);
                            const isSelected = index === safeSelectedIndex;
                            return (
                              <TypeaheadMenu.Item
                                key={createTagOption.key}
                                isSelected={isSelected}
                                index={index}
                                setHighlightedIndex={setHighlightedIndex}
                                onClick={() =>
                                  selectOptionAndCleanUp(createTagOption)
                                }
                                className={cn(
                                  "h-8 py-0 px-2 rounded-none flex items-center gap-1.5 border-l-2 text-low",
                                  isSelected
                                    ? "border-l-brand bg-white/[0.08] text-high"
                                    : "border-l-transparent hover:bg-white/[0.04]",
                                )}
                              >
                                <PlusIcon
                                  className="size-3.5 shrink-0"
                                  weight="bold"
                                />
                                <span className="text-xs">
                                  {t("typeahead.createTag")}
                                </span>
                              </TypeaheadMenu.Item>
                            );
                          })()}
                      </>
                    )}

                  {filteredOptions.length === 0 &&
                    !showChooseRepoControl &&
                    !showMissingRepoState && (
                      <TypeaheadMenu.Empty>
                        Không có kết quả phù hợp
                      </TypeaheadMenu.Empty>
                    )}
                </TypeaheadMenu.ScrollArea>
              </div>

              {/* Right Column: Live Detail Preview */}
              <div className="hidden sm:flex sm:w-[42%] flex-col justify-between p-3 bg-[#131419] overflow-y-auto">
                {renderPreviewPane()}
              </div>
            </div>

            {/* Bottom Keyboard Shortcut Hint Bar */}
            <div className="px-3 py-1.5 border-t border-white/[0.08] bg-[#111216] flex items-center justify-between gap-2 text-[10px] text-low">
              <div className="flex items-center gap-2.5 flex-wrap">
                <span>
                  <kbd className="rounded bg-white/[0.06] px-1 py-px font-ibm-plex-mono text-normal">
                    ↑↓
                  </kbd>{" "}
                  Chọn
                </span>
                <span>
                  <kbd className="rounded bg-white/[0.06] px-1 py-px font-ibm-plex-mono text-normal">
                    Tab
                  </kbd>{" "}
                  Đổi mục
                </span>
                <span>
                  <kbd className="rounded bg-white/[0.06] px-1 py-px font-ibm-plex-mono text-normal">
                    Shift+↵
                  </kbd>{" "}
                  Chọn nhiều
                </span>
              </div>
              <span className="shrink-0">
                <kbd className="rounded bg-white/[0.06] px-1 py-px font-ibm-plex-mono text-normal">
                  ↵
                </kbd>{" "}
                {pinnedItems.length > 0
                  ? `Chèn (${pinnedItems.length})`
                  : "Chèn"}
              </span>
            </div>
          </TypeaheadMenu>,
          document.body,
        );
      }}
    />
  );
}
