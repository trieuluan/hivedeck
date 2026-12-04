import { memo } from 'react';
import { AnsiHtml } from 'fancy-ansi/react';
import { hasAnsi } from 'fancy-ansi';
import { clsx } from 'clsx';

interface RawLogTextProps {
  content: string;
  channel?: 'stdout' | 'stderr';
  as?: 'div' | 'span';
  className?: string;
  linkifyUrls?: boolean;
  onClickDartRef?: (rawRef: string) => void;
  canLinkDartRef?: (rawRef: string) => boolean;
  searchQuery?: string;
  isCurrentMatch?: boolean;
}

const TOKEN_SPLIT_RE =
  /(https?:\/\/\S+|(?:package:[a-zA-Z0-9_]+\/|(?:[a-zA-Z0-9_.-]+\/)*lib\/)[a-zA-Z0-9_./-]+\.dart[: ]\d+(?::\d+)?)/g;
const EXACT_URL_RE = /^https?:\/\/\S+$/;
const EXACT_DART_REF_RE =
  /^(?:package:[a-zA-Z0-9_]+\/|(?:[a-zA-Z0-9_.-]+\/)*lib\/)[a-zA-Z0-9_./-]+\.dart[: ]\d+(?::\d+)?$/;

const RawLogText = memo(
  ({
    content,
    channel = 'stdout',
    as: Component = 'div',
    className,
    linkifyUrls = false,
    onClickDartRef,
    canLinkDartRef,
    searchQuery,
    isCurrentMatch = false,
  }: RawLogTextProps) => {
    // Only apply stderr fallback color when no ANSI codes are present
    const hasAnsiCodes = hasAnsi(content);
    const shouldApplyStderrFallback = channel === 'stderr' && !hasAnsiCodes;

    const highlightClass = isCurrentMatch
      ? 'bg-yellow-500/60 ring-1 ring-yellow-500 rounded-sm'
      : 'bg-yellow-500/30 rounded-sm';

    const highlightMatches = (text: string, key: string | number) => {
      if (!searchQuery) {
        return <AnsiHtml key={key} text={text} />;
      }

      const regex = new RegExp(
        `(${searchQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`,
        'gi'
      );
      const parts = text.split(regex);

      return parts.map((part, idx) => {
        if (part.toLowerCase() === searchQuery.toLowerCase()) {
          return (
            <mark key={`${key}-${idx}`} className={highlightClass}>
              <AnsiHtml text={part} />
            </mark>
          );
        }
        return <AnsiHtml key={`${key}-${idx}`} text={part} />;
      });
    };

    const renderContent = () => {
      if (!linkifyUrls && !onClickDartRef) {
        return highlightMatches(content, 'content');
      }

      const parts = content.split(TOKEN_SPLIT_RE);

      return parts.map((part, index) => {
        if (linkifyUrls && EXACT_URL_RE.test(part)) {
          return (
            <a
              key={index}
              href={part}
              target="_blank"
              rel="noopener noreferrer"
              className="underline text-info hover:text-info/80 cursor-pointer"
              onClick={(e) => e.stopPropagation()}
            >
              {part}
            </a>
          );
        }
        if (
          onClickDartRef &&
          EXACT_DART_REF_RE.test(part) &&
          (!canLinkDartRef || canLinkDartRef(part))
        ) {
          return (
            <button
              key={index}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onClickDartRef(part);
              }}
              className="inline font-mono text-sky-400 underline hover:text-sky-300 cursor-pointer"
              title="Mở file trong Inspector"
            >
              {part}
            </button>
          );
        }
        // For non-URL/non-Dart parts, apply ANSI formatting with highlighting
        return highlightMatches(part, index);
      });
    };

    return (
      <Component
        className={clsx(
          'font-mono text-xs break-all whitespace-pre-wrap',
          shouldApplyStderrFallback && 'text-error',
          className
        )}
      >
        {renderContent()}
      </Component>
    );
  }
);

RawLogText.displayName = 'RawLogText';

export default RawLogText;
