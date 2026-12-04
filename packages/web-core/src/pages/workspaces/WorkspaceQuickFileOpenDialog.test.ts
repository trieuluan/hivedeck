import { describe, expect, it } from 'vitest';
import { rankQuickOpenFiles } from './WorkspaceQuickFileOpenDialog';

describe('rankQuickOpenFiles', () => {
  const files = [
    '.vibe-attachments/shot-1.png',
    '.codemap/index.db',
    'src/components/App.tsx',
    'plan_a_launcher.py',
    'plan_a_envcheck.py',
    'README.md',
  ];

  it('prioritizes modified and non-dot shallow files when query is empty', () => {
    const ranked = rankQuickOpenFiles(
      files,
      '',
      new Set(['src/components/App.tsx'])
    );

    expect(ranked[0]).toBe('src/components/App.tsx');
    expect(ranked.slice(1, 4)).toEqual([
      'plan_a_envcheck.py',
      'plan_a_launcher.py',
      'README.md',
    ]);
    expect(ranked.at(-1)).toBe('.vibe-attachments/shot-1.png');
  });

  it('ranks basename prefix matches above path substring and fuzzy matches', () => {
    const ranked = rankQuickOpenFiles(files, 'launcher');
    expect(ranked[0]).toBe('plan_a_launcher.py');

    const fuzzy = rankQuickOpenFiles(files, 'paly');
    expect(fuzzy).toContain('plan_a_launcher.py');
  });
});
