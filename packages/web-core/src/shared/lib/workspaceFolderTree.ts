export interface FolderTreeNode {
  id: string;
  name: string;
  path: string;
  type: 'folder' | 'file';
  isDotHidden: boolean;
  fileCount: number;
  children?: FolderTreeNode[];
}

function nodeSortBucket(node: Pick<FolderTreeNode, 'isDotHidden' | 'type'>): number {
  if (!node.isDotHidden && node.type === 'folder') return 0;
  if (!node.isDotHidden && node.type === 'file') return 1;
  if (node.isDotHidden && node.type === 'folder') return 2;
  return 3;
}

function compareFolderTreeNodes(a: FolderTreeNode, b: FolderTreeNode): number {
  const bucketDiff = nodeSortBucket(a) - nodeSortBucket(b);
  if (bucketDiff !== 0) return bucketDiff;
  return a.name.localeCompare(b.name, undefined, {
    numeric: true,
    sensitivity: 'base',
  });
}

interface MutableNode {
  id: string;
  name: string;
  path: string;
  type: 'folder' | 'file';
  isDotHidden: boolean;
  childrenMap: Map<string, MutableNode>;
}

function finalizeNodes(childrenMap: Map<string, MutableNode>): FolderTreeNode[] {
  const nodes: FolderTreeNode[] = [];
  for (const mutable of childrenMap.values()) {
    if (mutable.type === 'file') {
      nodes.push({
        id: mutable.id,
        name: mutable.name,
        path: mutable.path,
        type: 'file',
        isDotHidden: mutable.isDotHidden,
        fileCount: 1,
      });
    } else {
      const children = finalizeNodes(mutable.childrenMap);
      const fileCount = children.reduce((sum, child) => sum + child.fileCount, 0);
      nodes.push({
        id: mutable.id,
        name: mutable.name,
        path: mutable.path,
        type: 'folder',
        isDotHidden: mutable.isDotHidden,
        fileCount,
        children,
      });
    }
  }
  nodes.sort(compareFolderTreeNodes);
  return nodes;
}

/**
 * Builds a sorted hierarchical folder tree from flat workspace-relative file paths.
 */
export function buildWorkspaceFolderTree(files: string[]): FolderTreeNode[] {
  const rootMap = new Map<string, MutableNode>();

  for (const rawPath of files) {
    const cleanPath = rawPath.replace(/^\/+/, '').trim();
    if (!cleanPath) continue;
    const parts = cleanPath.split('/').filter(Boolean);
    if (parts.length === 0) continue;

    let currentMap = rootMap;
    for (let i = 0; i < parts.length; i++) {
      const name = parts[i];
      const isFile = i === parts.length - 1;
      const nodePath = parts.slice(0, i + 1).join('/');

      let existing = currentMap.get(name);
      if (!existing) {
        existing = {
          id: nodePath,
          name,
          path: nodePath,
          type: isFile ? 'file' : 'folder',
          isDotHidden: name.startsWith('.'),
          childrenMap: new Map(),
        };
        currentMap.set(name, existing);
      } else if (!isFile && existing.type === 'file') {
        // Guard against unusual inputs containing both a file and a folder at the same path.
        existing.type = 'folder';
      }

      if (!isFile) {
        currentMap = existing.childrenMap;
      }
    }
  }

  return finalizeNodes(rootMap);
}

/**
 * Collects every folder path across all depths of the tree.
 */
export function collectAllFolderPaths(nodes: FolderTreeNode[]): string[] {
  const result: string[] = [];
  const walk = (list: FolderTreeNode[]) => {
    for (const node of list) {
      if (node.type === 'folder') {
        result.push(node.path);
        if (node.children) {
          walk(node.children);
        }
      }
    }
  };
  walk(nodes);
  return result;
}

/**
 * Computes default collapsed folder paths so dot-hidden folders, nested folders,
 * and oversized trees start compact.
 */
export function buildDefaultCollapsedFolderPaths(
  nodes: FolderTreeNode[]
): Set<string> {
  const collapsed = new Set<string>();
  const totalFiles = nodes.reduce((sum, node) => sum + node.fileCount, 0);

  const walk = (list: FolderTreeNode[], depth: number) => {
    for (const node of list) {
      if (node.type !== 'folder') continue;
      if (node.isDotHidden || depth >= 1 || totalFiles > 25) {
        collapsed.add(node.path);
      }
      if (node.children) {
        walk(node.children, depth + 1);
      }
    }
  };

  walk(nodes, 0);
  return collapsed;
}

/**
 * Filters a folder tree by search query, keeping matching files or folders
 * and collecting ancestor folder paths that should auto-expand.
 */
export function filterWorkspaceFolderTree(
  nodes: FolderTreeNode[],
  rawQuery: string
): { nodes: FolderTreeNode[]; autoExpandedPaths: Set<string> } {
  const query = rawQuery.trim().toLowerCase();
  if (!query) {
    return { nodes, autoExpandedPaths: new Set<string>() };
  }

  const autoExpandedPaths = new Set<string>();

  const filterList = (
    list: FolderTreeNode[],
    ancestors: string[]
  ): FolderTreeNode[] => {
    const out: FolderTreeNode[] = [];

    for (const node of list) {
      if (node.type === 'file') {
        if (node.path.toLowerCase().includes(query)) {
          for (const ancestor of ancestors) {
            autoExpandedPaths.add(ancestor);
          }
          out.push(node);
        }
        continue;
      }

      const folderMatched = node.name.toLowerCase().includes(query);
      if (folderMatched) {
        for (const ancestor of ancestors) {
          autoExpandedPaths.add(ancestor);
        }
        out.push(node);
        continue;
      }

      const filteredChildren = filterList(node.children ?? [], [
        ...ancestors,
        node.path,
      ]);
      if (filteredChildren.length > 0) {
        const fileCount = filteredChildren.reduce(
          (sum, child) => sum + child.fileCount,
          0
        );
        out.push({
          ...node,
          fileCount,
          children: filteredChildren,
        });
      }
    }

    return out;
  };

  return {
    nodes: filterList(nodes, []),
    autoExpandedPaths,
  };
}
