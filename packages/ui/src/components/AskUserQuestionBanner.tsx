import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { AskUserQuestionItem, QuestionAnswer } from 'shared/types';
import { PencilSimpleIcon, QuestionIcon } from '@phosphor-icons/react';

export interface AskUserQuestionBannerProps {
  questions: AskUserQuestionItem[];
  onSubmitAnswers: (answers: QuestionAnswer[]) => void;
  isSubmitting: boolean;
  isTimedOut: boolean;
  error: string | null;
}

export function AskUserQuestionBanner({
  questions,
  onSubmitAnswers,
  isSubmitting,
  isTimedOut,
  error,
}: AskUserQuestionBannerProps) {
  const { t, i18n } = useTranslation('common');
  const isVietnamese = (
    i18n.resolvedLanguage ??
    i18n.language ??
    ''
  ).startsWith('vi');
  // Track completed answers: question text -> selected labels array
  const [answers, setAnswers] = useState<Record<string, string[]>>({});
  // Inline custom-answer composer local to the active question banner
  const [isCustomOpen, setIsCustomOpen] = useState(false);
  const [customDraft, setCustomDraft] = useState('');

  // Convert internal state to ordered QuestionAnswer[] for submission
  const toQuestionAnswers = useCallback(
    (rec: Record<string, string[]>): QuestionAnswer[] =>
      questions
        .filter((q) => rec[q.question] !== undefined)
        .map((q) => ({ question: q.question, answer: rec[q.question] })),
    [questions]
  );

  // Track which question index we're currently showing
  const currentIndex = useMemo(() => {
    for (let i = 0; i < questions.length; i++) {
      if (answers[questions[i].question] === undefined) return i;
    }
    return questions.length; // all answered
  }, [questions, answers]);

  // For multi-select: track toggled labels for the current question
  const [multiSelectLabels, setMultiSelectLabels] = useState<Set<string>>(
    new Set()
  );

  useEffect(() => {
    setIsCustomOpen(false);
    setCustomDraft('');
  }, [currentIndex]);

  const currentQuestion =
    currentIndex < questions.length ? questions[currentIndex] : null;
  const isAllAnswered = currentIndex >= questions.length;
  const disabled = isSubmitting || isTimedOut;

  // Select an option for single-select questions -> immediately advance
  const handleSelectOption = useCallback(
    (label: string) => {
      if (disabled || !currentQuestion) return;

      if (currentQuestion.multiSelect) {
        setMultiSelectLabels((prev) => {
          const next = new Set(prev);
          if (next.has(label)) {
            next.delete(label);
          } else {
            next.add(label);
          }
          return next;
        });
      } else {
        const newAnswers = {
          ...answers,
          [currentQuestion.question]: [label],
        };
        setAnswers(newAnswers);

        if (currentIndex === questions.length - 1) {
          onSubmitAnswers(toQuestionAnswers(newAnswers));
        }
      }
    },
    [
      disabled,
      currentQuestion,
      answers,
      currentIndex,
      questions.length,
      onSubmitAnswers,
      toQuestionAnswers,
    ]
  );

  // Confirm multi-select options (and optional custom text if entered)
  const handleConfirmMultiSelect = useCallback(() => {
    if (disabled || !currentQuestion) return;

    const labels = Array.from(multiSelectLabels);
    const trimmedCustom = customDraft.trim();
    if (trimmedCustom) {
      labels.push(trimmedCustom);
    }
    if (labels.length === 0) return;

    const newAnswers = {
      ...answers,
      [currentQuestion.question]: labels,
    };
    setAnswers(newAnswers);
    setMultiSelectLabels(new Set());
    setIsCustomOpen(false);
    setCustomDraft('');

    if (currentIndex === questions.length - 1) {
      onSubmitAnswers(toQuestionAnswers(newAnswers));
    }
  }, [
    disabled,
    currentQuestion,
    multiSelectLabels,
    customDraft,
    answers,
    currentIndex,
    questions.length,
    onSubmitAnswers,
    toQuestionAnswers,
  ]);

  const handleSubmitCustom = useCallback(() => {
    if (disabled || !currentQuestion) return;
    const trimmed = customDraft.trim();
    const combined =
      currentQuestion.multiSelect && multiSelectLabels.size > 0
        ? trimmed
          ? [...Array.from(multiSelectLabels), trimmed]
          : Array.from(multiSelectLabels)
        : trimmed
          ? [trimmed]
          : [];
    if (combined.length === 0) return;

    const newAnswers = {
      ...answers,
      [currentQuestion.question]: combined,
    };
    setAnswers(newAnswers);
    setMultiSelectLabels(new Set());
    setIsCustomOpen(false);
    setCustomDraft('');

    if (currentIndex === questions.length - 1) {
      onSubmitAnswers(toQuestionAnswers(newAnswers));
    }
  }, [
    disabled,
    currentQuestion,
    customDraft,
    multiSelectLabels,
    answers,
    currentIndex,
    questions.length,
    onSubmitAnswers,
    toQuestionAnswers,
  ]);

  if (isAllAnswered && !isSubmitting) return null;

  return (
    <div className="border-b border-border/80 bg-brand/[0.04]">
      {/* Header */}
      <div className="flex items-center gap-base px-double py-base">
        <QuestionIcon className="h-4 w-4 text-brand flex-shrink-0" />
        <span className="text-sm text-normal flex-1">
          {t('askQuestion.title')}
          {questions.length > 1 && (
            <span className="text-low ml-1">
              ({Math.min(currentIndex + 1, questions.length)}/{questions.length}
              )
            </span>
          )}
        </span>
      </div>

      {/* Current question */}
      {currentQuestion && (
        <div className="px-double pb-base">
          {(currentQuestion.header.trim() || currentQuestion.multiSelect) && (
            <div className="flex items-center gap-base mb-base">
              {currentQuestion.header.trim() && (
                <span className="text-xs font-medium text-low bg-secondary px-1 py-0.5 rounded">
                  {currentQuestion.header}
                </span>
              )}
              {currentQuestion.multiSelect && (
                <span className="text-xs text-low">
                  {t('askQuestion.selectMultiple')}
                </span>
              )}
            </div>
          )}
          <p className="text-sm font-medium text-normal mb-base">
            {currentQuestion.question}
          </p>
          <div className="flex flex-wrap gap-base">
            {currentQuestion.options.map((opt) => {
              const isSelected =
                currentQuestion.multiSelect && multiSelectLabels.has(opt.label);
              return (
                <button
                  key={opt.label}
                  type="button"
                  disabled={disabled}
                  onClick={() => handleSelectOption(opt.label)}
                  className={`
                    group relative rounded-md border px-2.5 py-1.5 text-xs transition-all
                    ${
                      isSelected
                        ? 'border-brand bg-brand/10 text-normal'
                        : 'border-border text-low hover:border-brand/40 hover:text-normal hover:bg-accent'
                    }
                    ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}
                  `}
                  title={opt.description}
                >
                  <span className="font-medium">{opt.label}</span>
                </button>
              );
            })}
            <button
              type="button"
              disabled={disabled}
              onClick={() => setIsCustomOpen((prev) => !prev)}
              className={`
                inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-xs transition-all
                ${
                  isCustomOpen
                    ? 'border-brand bg-brand/10 text-normal'
                    : 'border-border bg-secondary/70 text-low hover:border-brand/40 hover:text-normal'
                }
                ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}
              `}
            >
              <PencilSimpleIcon className="size-3.5" />
              <span className="font-medium">
                {t('askQuestion.otherOption', {
                  defaultValue: isVietnamese ? 'Khác…' : 'Other…',
                })}
              </span>
            </button>
          </div>

          {/* Self-contained inline custom-answer input (never hijacks main chat box) */}
          {isCustomOpen && (
            <div className="mt-2 flex items-center gap-1.5">
              <input
                type="text"
                autoFocus
                disabled={disabled}
                value={customDraft}
                onChange={(e) => setCustomDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.stopPropagation();
                    handleSubmitCustom();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    setIsCustomOpen(false);
                  }
                }}
                placeholder={t('askQuestion.customPlaceholder', {
                  defaultValue: isVietnamese
                    ? 'Nhập câu trả lời của bạn…'
                    : 'Type your own answer…',
                })}
                className="flex-1 min-w-0 rounded border border-border bg-primary px-2.5 py-1 text-xs text-high placeholder:text-low focus:border-brand focus:outline-none disabled:opacity-50"
              />
              <button
                type="button"
                disabled={disabled}
                onClick={() => setIsCustomOpen(false)}
                className="rounded border border-border bg-secondary px-2 py-1 text-xs text-low hover:text-normal disabled:opacity-50"
              >
                {t('buttons.cancel', {
                  defaultValue: isVietnamese ? 'Huỷ' : 'Cancel',
                })}
              </button>
              <button
                type="button"
                disabled={
                  disabled ||
                  (customDraft.trim().length === 0 &&
                    (!currentQuestion.multiSelect ||
                      multiSelectLabels.size === 0))
                }
                onClick={handleSubmitCustom}
                className="rounded bg-brand px-2.5 py-1 text-xs font-medium text-on-brand hover:bg-brand-hover disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {t('askQuestion.submitCustom', {
                  defaultValue: isVietnamese ? 'Gửi' : 'Send',
                })}
              </button>
            </div>
          )}

          {/* Multi-select confirm button */}
          {currentQuestion.multiSelect &&
            multiSelectLabels.size > 0 &&
            !isCustomOpen && (
              <button
                type="button"
                disabled={disabled}
                onClick={handleConfirmMultiSelect}
                className="mt-2 rounded-md bg-brand px-3 py-1 text-xs font-medium text-white hover:bg-brand/90 transition-colors disabled:opacity-50"
              >
                {t('askQuestion.confirmSelection')}
              </button>
            )}
        </div>
      )}

      {error && (
        <div className="px-double pb-base text-sm text-error">{error}</div>
      )}

      {isSubmitting && (
        <div className="px-double pb-base text-sm text-low">
          {t('askQuestion.submitting')}
        </div>
      )}
    </div>
  );
}
