import { describe, expect, it } from 'vitest';
import {
  isClickableHref,
  parseArtifactHref,
  parseWorkspaceFileHref,
  sanitizeHref,
} from './ReadOnlyLinkPlugin';

describe('ReadOnlyLinkPlugin href policy', () => {
  it('rewrites local .hivekanban/artifacts file:// URLs to /api/issues/.../artifacts/file', () => {
    const fileUrl =
      'file:///Users/louis/.hivekanban/artifacts/81c2f344-be88-4208-93a2-52b6aca17ade/11f04665-b42a-43f4-ab5f-3ebc8506581d/mockup.html';
    const sanitized = sanitizeHref(fileUrl);
    expect(sanitized).toBe(
      '/api/issues/81c2f344-be88-4208-93a2-52b6aca17ade/artifacts/file?path=11f04665-b42a-43f4-ab5f-3ebc8506581d%2Fmockup.html'
    );
    expect(isClickableHref(sanitized)).toBe(true);
    expect(parseArtifactHref(sanitized)).toEqual({
      issueId: '81c2f344-be88-4208-93a2-52b6aca17ade',
      path: '11f04665-b42a-43f4-ab5f-3ebc8506581d/mockup.html',
      href: sanitized,
    });
  });

  it('preserves #line fragments outside the path query param', () => {
    const fileUrl =
      'file:///Users/louis/.hivekanban/artifacts/81c2f344-be88-4208-93a2-52b6aca17ade/bde1d4dd-4888-4461-b41f-849e950c741d/mockup.html#L701-L760';
    const sanitized = sanitizeHref(fileUrl);
    expect(sanitized).toBe(
      '/api/issues/81c2f344-be88-4208-93a2-52b6aca17ade/artifacts/file?path=bde1d4dd-4888-4461-b41f-849e950c741d%2Fmockup.html#L701-L760'
    );
    expect(isClickableHref(sanitized)).toBe(true);
    expect(parseArtifactHref(sanitized)).toEqual({
      issueId: '81c2f344-be88-4208-93a2-52b6aca17ade',
      path: 'bde1d4dd-4888-4461-b41f-849e950c741d/mockup.html',
      lineStart: 701,
      lineEnd: 760,
      href: sanitized,
    });
  });

  it('blocks non-artifact file:// URLs and dangerous protocols', () => {
    expect(sanitizeHref('file:///etc/passwd')).toBeUndefined();
    expect(sanitizeHref('javascript:alert(1)')).toBeUndefined();
    expect(sanitizeHref('data:text/html,<script>alert(1)</script>')).toBeUndefined();
  });

  it('allows https and localhost http URLs', () => {
    expect(isClickableHref(sanitizeHref('https://example.com'))).toBe(true);
    expect(isClickableHref(sanitizeHref('http://localhost:3001/foo'))).toBe(true);
  });

  it('parses workspace file:// URLs with #L line ranges and rejects traversal', () => {
    expect(
      parseWorkspaceFileHref(
        'file:///Users/louis/repo/src/PreviewBrowser.tsx#L120-L128'
      )
    ).toEqual({
      path: '/Users/louis/repo/src/PreviewBrowser.tsx',
      lineStart: 120,
      lineEnd: 128,
      href: 'file:///Users/louis/repo/src/PreviewBrowser.tsx#L120-L128',
    });

    expect(
      parseWorkspaceFileHref('file:///Users/louis/repo/src/files.rs:42')
    ).toEqual({
      path: '/Users/louis/repo/src/files.rs',
      lineStart: 42,
      href: 'file:///Users/louis/repo/src/files.rs:42',
    });

    expect(
      parseWorkspaceFileHref('file:///Users/louis/repo/../secret.txt')
    ).toBeUndefined();
    expect(
      parseWorkspaceFileHref(
        'file:///Users/louis/.hivekanban/artifacts/81c2f344-be88-4208-93a2-52b6aca17ade/run/audit.md'
      )
    ).toBeUndefined();
  });
});
