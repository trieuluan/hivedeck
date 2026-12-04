import { describe, expect, it } from 'vitest';
import { buildWorkspaceFileLookup } from '@/shared/hooks/useWorkspaceFileIndex';
import {
  classifyFlutterLogLine,
  extractFlutterSessionUrls,
  extractLatestFlutterErrorSummary,
  isFlutterWorkspaceLookup,
  resolveDartStacktraceRef,
} from './flutterLogParser';

const LOOKUP = buildWorkspaceFileLookup([
  'pubspec.yaml',
  'lib/main.dart',
  'lib/screens/schedule/schedule_screen.dart',
  'packages/core/lib/utils/currency.dart',
]);

describe('flutterLogParser', () => {
  it('detects Flutter workspaces from pubspec.yaml in lookup', () => {
    expect(isFlutterWorkspaceLookup(LOOKUP)).toBe(true);
    expect(
      isFlutterWorkspaceLookup(buildWorkspaceFileLookup(['package.json']))
    ).toBe(false);
    expect(isFlutterWorkspaceLookup(null)).toBe(false);
  });

  it('extracts Dart VM Service URI and DevTools URL even with ANSI colors', () => {
    const logs = [
      { content: 'Launching lib/main.dart on iPhone 16 Pro in debug mode...' },
      {
        content:
          '\u001b[32mA Dart VM Service on iPhone 16 Pro is available at: http://127.0.0.1:54321/abc=/\u001b[0m',
      },
      {
        content:
          'The Flutter DevTools debugger and profiler on iPhone 16 Pro is available at: http://127.0.0.1:9102?uri=http://127.0.0.1:54321/abc=/',
      },
    ];

    expect(extractFlutterSessionUrls(logs)).toEqual({
      vmServiceUri: 'http://127.0.0.1:54321/abc=/',
      devToolsUrl: 'http://127.0.0.1:9102?uri=http://127.0.0.1:54321/abc=/',
      isAppReady: true,
    });
  });

  it('tracks Chrome web debug service readiness and resets when session ends', () => {
    const runningLogs = [
      { content: 'Launching lib/main.dart on Chrome in debug mode...' },
      { content: 'Debug service listening on ws://127.0.0.1:55123/xyz=' },
    ];
    expect(extractFlutterSessionUrls(runningLogs)).toEqual({
      vmServiceUri: 'ws://127.0.0.1:55123/xyz=',
      devToolsUrl: null,
      isAppReady: true,
    });

    expect(
      extractFlutterSessionUrls([
        ...runningLogs,
        { content: 'Lost connection to device.' },
      ])
    ).toEqual({
      vmServiceUri: null,
      devToolsUrl: null,
      isAppReady: false,
    });

    expect(
      extractFlutterSessionUrls([
        ...runningLogs,
        { content: 'Application finished.' },
      ])
    ).toEqual({
      vmServiceUri: null,
      devToolsUrl: null,
      isAppReady: false,
    });
  });

  it('classifies flutter print, errors, and system build lines cleanly', () => {
    expect(classifyFlutterLogLine('flutter: [TourApi] 200 OK')).toBe('flutter');
    expect(classifyFlutterLogLine('I/flutter (1234): Sync complete')).toBe(
      'flutter'
    );
    expect(
      classifyFlutterLogLine('Reloaded 1 of 842 libraries in 118ms.')
    ).toBe('flutter');
    expect(
      classifyFlutterLogLine('A RenderFlex overflowed by 28 pixels on the right.')
    ).toBe('error');
    expect(classifyFlutterLogLine('Xcode build done. 11.2s')).toBe('system');
  });

  it('resolves workspace Dart package/lib stack frames and ignores Flutter framework frames', () => {
    expect(
      resolveDartStacktraceRef(
        'package:tourscomplete/screens/schedule/schedule_screen.dart:142:9',
        LOOKUP
      )
    ).toEqual({
      path: 'lib/screens/schedule/schedule_screen.dart',
      lineStart: 142,
    });

    expect(
      resolveDartStacktraceRef('package:core/utils/currency.dart:19:4', LOOKUP)
    ).toEqual({
      path: 'packages/core/lib/utils/currency.dart',
      lineStart: 19,
    });

    // Dart Web (chrome / web-server DDC) separates path and line:col with a space
    expect(
      resolveDartStacktraceRef(
        'package:tourscomplete/screens/schedule/schedule_screen.dart 142:9',
        LOOKUP
      )
    ).toEqual({
      path: 'lib/screens/schedule/schedule_screen.dart',
      lineStart: 142,
    });

    expect(
      resolveDartStacktraceRef(
        'package:flutter/src/widgets/framework.dart:5120:10',
        LOOKUP
      )
    ).toBeNull();
  });

  it('extracts latest RenderFlex overflow card with first workspace fileRef', () => {
    const logs = [
      { content: 'flutter: init ok' },
      { content: 'A RenderFlex overflowed by 28 pixels on the right.' },
      { content: 'The relevant error-causing widget was: Row' },
      {
        content:
          '#0      _ScheduleState.build (package:tourscomplete/screens/schedule/schedule_screen.dart:142:9)',
      },
      {
        content:
          '#1      StatelessElement.build (package:flutter/src/widgets/framework.dart:5120:10)',
      },
    ];

    expect(extractLatestFlutterErrorSummary(logs, LOOKUP)).toEqual({
      title: 'RenderFlex overflowed by 28 pixels on the right',
      snippet: expect.stringContaining('The relevant error-causing widget was: Row'),
      fileRef: 'package:tourscomplete/screens/schedule/schedule_screen.dart:142:9',
    });
  });
});
