import { describe, expect, it } from 'vitest';
import {
  buildDefaultCollapsedFolderPaths,
  buildWorkspaceFolderTree,
  collectAllFolderPaths,
  filterWorkspaceFolderTree,
} from './workspaceFolderTree';

describe('workspaceFolderTree', () => {
  const sampleFiles = [
    '.gitignore',
    '.vibe-attachments/shot-1.png',
    '.vibe-attachments/shot-2.png',
    '.codemap/local-index.db',
    'README.md',
    '00_Menu.sh',
    '01_Check.sh',
    'src/main.ts',
    'src/nested/helper.ts',
  ];

  it('sorts regular folders, regular files, dot folders, and dot files with numeric ordering', () => {
    const tree = buildWorkspaceFolderTree(sampleFiles);

    expect(tree.map((n) => n.name)).toEqual([
      'src',
      '00_Menu.sh',
      '01_Check.sh',
      'README.md',
      '.codemap',
      '.vibe-attachments',
      '.gitignore',
    ]);

    const srcNode = tree.find((n) => n.name === 'src');
    expect(srcNode?.fileCount).toBe(2);
    expect(srcNode?.children?.map((c) => c.name)).toEqual(['nested', 'main.ts']);

    const attachmentsNode = tree.find((n) => n.name === '.vibe-attachments');
    expect(attachmentsNode?.isDotHidden).toBe(true);
    expect(attachmentsNode?.fileCount).toBe(2);
  });

  it('collapses dot-hidden and nested folders by default', () => {
    const tree = buildWorkspaceFolderTree(sampleFiles);
    const collapsed = buildDefaultCollapsedFolderPaths(tree);

    expect(collapsed.has('.vibe-attachments')).toBe(true);
    expect(collapsed.has('.codemap')).toBe(true);
    expect(collapsed.has('src/nested')).toBe(true);
    expect(collapsed.has('src')).toBe(false);
    expect(collectAllFolderPaths(tree)).toEqual([
      'src',
      'src/nested',
      '.codemap',
      '.vibe-attachments',
    ]);
  });

  it('filters files by query and auto-expands matching ancestor folders', () => {
    const tree = buildWorkspaceFolderTree(sampleFiles);
    const { nodes, autoExpandedPaths } = filterWorkspaceFolderTree(
      tree,
      'shot-2.png'
    );

    expect(nodes.length).toBe(1);
    expect(nodes[0].name).toBe('.vibe-attachments');
    expect(nodes[0].fileCount).toBe(1);
    expect(nodes[0].children?.map((c) => c.path)).toEqual([
      '.vibe-attachments/shot-2.png',
    ]);
    expect(autoExpandedPaths.has('.vibe-attachments')).toBe(true);
  });
});
