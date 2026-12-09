import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AskUserQuestionItem } from 'shared/types';
import { AskUserQuestionBanner } from './AskUserQuestionBanner';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { defaultValue?: string }) =>
      opts?.defaultValue ?? key,
    i18n: { language: 'en', resolvedLanguage: 'en' },
  }),
}));

afterEach(() => {
  cleanup();
});

const TWO_QUESTIONS: AskUserQuestionItem[] = [
  {
    question: 'Which queue strategy?',
    header: 'Queue',
    multiSelect: false,
    options: [
      { label: 'FIFO', description: 'Run sequentially' },
      { label: 'Batch', description: 'Merge together' },
    ],
  },
  {
    question: 'Include ADR doc?',
    header: 'Docs',
    multiSelect: false,
    options: [
      { label: 'Yes', description: 'Write ADR-054' },
      { label: 'No', description: 'Skip ADR' },
    ],
  },
];

describe('AskUserQuestionBanner', () => {
  it('submits single-select options across multiple questions', () => {
    const onSubmitAnswers = vi.fn();
    render(
      <AskUserQuestionBanner
        questions={TWO_QUESTIONS}
        onSubmitAnswers={onSubmitAnswers}
        isSubmitting={false}
        isTimedOut={false}
        error={null}
      />
    );

    fireEvent.click(screen.getByText('FIFO'));
    expect(onSubmitAnswers).not.toHaveBeenCalled();
    expect(screen.getByText('Include ADR doc?')).toBeTruthy();

    fireEvent.click(screen.getByText('Yes'));
    expect(onSubmitAnswers).toHaveBeenCalledWith([
      { question: 'Which queue strategy?', answer: ['FIFO'] },
      { question: 'Include ADR doc?', answer: ['Yes'] },
    ]);
  });

  it('supports inline custom answer via Other… chip, Enter key, and Escape close', () => {
    const onSubmitAnswers = vi.fn();
    render(
      <AskUserQuestionBanner
        questions={[TWO_QUESTIONS[0]]}
        onSubmitAnswers={onSubmitAnswers}
        isSubmitting={false}
        isTimedOut={false}
        error={null}
      />
    );

    fireEvent.click(screen.getByText('Other…'));
    const input = screen.getByPlaceholderText(
      'Type your own answer…'
    ) as HTMLInputElement;

    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByPlaceholderText('Type your own answer…')).toBeNull();

    fireEvent.click(screen.getByText('Other…'));
    const reopened = screen.getByPlaceholderText(
      'Type your own answer…'
    ) as HTMLInputElement;
    fireEvent.change(reopened, { target: { value: '  Hybrid FIFO  ' } });
    fireEvent.keyDown(reopened, { key: 'Enter' });

    expect(onSubmitAnswers).toHaveBeenCalledWith([
      { question: 'Which queue strategy?', answer: ['Hybrid FIFO'] },
    ]);
  });

  it('submits custom answer via Send button and combines multi-select chips', () => {
    const onSubmitAnswers = vi.fn();
    const multiQuestion: AskUserQuestionItem = {
      question: 'Select targets',
      header: 'Targets',
      multiSelect: true,
      options: [
        { label: 'Web', description: 'Web app' },
        { label: 'TUI', description: 'Terminal UI' },
      ],
    };

    render(
      <AskUserQuestionBanner
        questions={[multiQuestion]}
        onSubmitAnswers={onSubmitAnswers}
        isSubmitting={false}
        isTimedOut={false}
        error={null}
      />
    );

    fireEvent.click(screen.getByText('Web'));
    fireEvent.click(screen.getByText('Other…'));
    const input = screen.getByPlaceholderText('Type your own answer…');
    fireEvent.change(input, { target: { value: 'CLI' } });
    fireEvent.click(screen.getByText('Send'));

    expect(onSubmitAnswers).toHaveBeenCalledWith([
      { question: 'Select targets', answer: ['Web', 'CLI'] },
    ]);
  });
});
