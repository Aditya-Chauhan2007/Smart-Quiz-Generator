import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eraser,
  Flag,
  Grid,
  Loader2,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import type { Difficulty, ExamType, PublicQuestion, User } from '../types/quiz';

interface TakeQuizPageProps {
  quizId: string;
  retryQuestionIds?: string[];
  user: User | null;
  onRequireAuth: () => void;
  onSubmitted: (attemptId: string) => void;
  onNavigate: (path: string) => void;
}

function formatSeconds(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const TakeQuizPage: React.FC<TakeQuizPageProps> = ({
  quizId,
  retryQuestionIds,
  user,
  onRequireAuth,
  onSubmitted,
  onNavigate,
}) => {
  const [attemptMeta, setAttemptMeta] = useState<{
    id: string;
    topic: string;
    exam_type: ExamType;
    difficulty: Difficulty;
    time_limit_minutes: number | null;
    negative_marking: boolean;
  } | null>(null);
  const [questions, setQuestions] = useState<PublicQuestion[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number | null>>({});
  const [markedIds, setMarkedIds] = useState<Set<string>>(new Set());
  const [bookmarkedIds, setBookmarkedIds] = useState<Set<string>>(new Set());
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [mobilePaletteOpen, setMobilePaletteOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submittedRef = useRef(false);
  const answersRef = useRef(answers);
  answersRef.current = answers;
  const elapsedRef = useRef(elapsedSeconds);
  elapsedRef.current = elapsedSeconds;

  const initAttempt = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    submittedRef.current = false;
    try {
      const res = await api.startAttempt({
        quiz_id: quizId,
        question_ids: retryQuestionIds,
      });
      setAttemptMeta({
        id: res.attempt.id,
        topic: res.attempt.topic,
        exam_type: res.attempt.exam_type,
        difficulty: res.attempt.difficulty,
        time_limit_minutes: res.attempt.time_limit_minutes,
        negative_marking: res.attempt.negative_marking,
      });
      setQuestions(res.questions);
      setCurrentIndex(0);
      setAnswers({});
      setMarkedIds(new Set());
      setBookmarkedIds(new Set(res.questions.filter((q) => q.bookmarked).map((q) => q.id)));
      setElapsedSeconds(0);
      setRemainingSeconds(
        res.attempt.time_limit_minutes ? res.attempt.time_limit_minutes * 60 : null
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start quiz attempt.');
    } finally {
      setLoading(false);
    }
  }, [quizId, retryQuestionIds, user]);

  useEffect(() => {
    void initAttempt();
  }, [initAttempt]);

  const performSubmit = useCallback(async () => {
    if (!attemptMeta || submittedRef.current) return;
    submittedRef.current = true;
    setSubmitting(true);
    setConfirmOpen(false);
    try {
      const payloadAnswers = questions.map((q) => ({
        question_id: q.id,
        selected_index: answersRef.current[q.id] ?? null,
      }));
      const res = await api.submitAttempt(attemptMeta.id, {
        answers: payloadAnswers,
        time_taken_seconds: elapsedRef.current,
        negative_marking: attemptMeta.negative_marking,
      });
      onSubmitted(res.attempt.id);
    } catch (err) {
      submittedRef.current = false;
      setSubmitting(false);
      setError(err instanceof Error ? err.message : 'Failed to submit quiz.');
    }
  }, [attemptMeta, questions, onSubmitted]);

  // Countdown + elapsed timer
  useEffect(() => {
    if (!attemptMeta || loading || submittedRef.current) return;
    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
      setRemainingSeconds((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          void performSubmit();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [attemptMeta, loading, performSubmit]);

  // Warn before page refresh / close
  useEffect(() => {
    if (!attemptMeta || submittedRef.current) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!submittedRef.current) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [attemptMeta]);

  const currentQuestion = questions[currentIndex];

  const selectOption = useCallback(
    (optIdx: number) => {
      if (!currentQuestion) return;
      setAnswers((prev) => ({ ...prev, [currentQuestion.id]: optIdx }));
    },
    [currentQuestion]
  );

  const toggleMarkForReview = useCallback(() => {
    if (!currentQuestion) return;
    setMarkedIds((prev) => {
      const next = new Set(prev);
      if (next.has(currentQuestion.id)) next.delete(currentQuestion.id);
      else next.add(currentQuestion.id);
      return next;
    });
  }, [currentQuestion]);

  // Keyboard shortcuts: 1-4 select, N next, P prev, M mark
  useEffect(() => {
    if (!currentQuestion || confirmOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;

      if (e.key >= '1' && e.key <= '4') {
        const idx = Number(e.key) - 1;
        if (currentQuestion.options[idx]?.trim()) {
          selectOption(idx);
        }
      } else if (e.key.toLowerCase() === 'n') {
        setCurrentIndex((i) => Math.min(questions.length - 1, i + 1));
      } else if (e.key.toLowerCase() === 'p') {
        setCurrentIndex((i) => Math.max(0, i - 1));
      } else if (e.key.toLowerCase() === 'm') {
        toggleMarkForReview();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentQuestion, confirmOpen, questions.length, selectOption, toggleMarkForReview]);

  const toggleBookmark = async () => {
    if (!currentQuestion) return;
    const isBookmarked = bookmarkedIds.has(currentQuestion.id);
    setBookmarkedIds((prev) => {
      const next = new Set(prev);
      if (isBookmarked) next.delete(currentQuestion.id);
      else next.add(currentQuestion.id);
      return next;
    });
    try {
      if (isBookmarked) {
        await api.removeBookmark(currentQuestion.id);
      } else {
        await api.addBookmark(currentQuestion.id);
      }
    } catch {
      // Revert silently if bookmark call fails
      setBookmarkedIds((prev) => {
        const next = new Set(prev);
        if (isBookmarked) next.add(currentQuestion.id);
        else next.delete(currentQuestion.id);
        return next;
      });
    }
  };

  if (!user) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
        <h1 className="text-2xl font-display font-bold text-slate-900 dark:text-white">
          Sign in to take this mock test
        </h1>
        <p className="text-slate-600 dark:text-slate-300">
          Your answers, timing, and score analytics are saved securely to your account.
        </p>
        <button
          type="button"
          onClick={onRequireAuth}
          className="px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-medium"
        >
          Sign in to start quiz
        </button>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 space-y-6">
        <div className="h-14 bg-slate-200 dark:bg-slate-800 rounded-xl animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
          <div className="lg:col-span-3 h-96 bg-slate-200 dark:bg-slate-800 rounded-2xl animate-pulse" />
          <div className="h-72 bg-slate-200 dark:bg-slate-800 rounded-2xl animate-pulse" />
        </div>
      </div>
    );
  }

  if (error || !attemptMeta || !currentQuestion) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-12">
        <div className="rounded-2xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 p-6 space-y-4">
          <h2 className="text-lg font-display font-semibold text-red-900 dark:text-red-200">
            Could not start quiz
          </h2>
          <p className="text-sm text-red-800 dark:text-red-300">{error || 'Quiz unavailable.'}</p>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => void initAttempt()}
              className="px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-medium"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/quizzes')}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium"
            >
              Back to My Quizzes
            </button>
          </div>
        </div>
      </div>
    );
  }

  const answeredCount = questions.filter(
    (q) => answers[q.id] !== undefined && answers[q.id] !== null
  ).length;
  const unansweredCount = questions.length - answeredCount;
  const markedCount = markedIds.size;
  const progressPct = Math.round(((currentIndex + 1) / questions.length) * 100);
  const selectedForCurrent = answers[currentQuestion.id] ?? null;
  const isMarked = markedIds.has(currentQuestion.id);
  const isBookmarked = bookmarkedIds.has(currentQuestion.id);

  const renderPaletteGrid = () => (
    <div className="space-y-4">
      <div className="grid grid-cols-5 gap-2">
        {questions.map((q, idx) => {
          const isCurrent = idx === currentIndex;
          const isAns = answers[q.id] !== undefined && answers[q.id] !== null;
          const isMrk = markedIds.has(q.id);

          let btnClass =
            'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700';
          if (isMrk) {
            btnClass =
              'bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 border-amber-400 dark:border-amber-700';
          } else if (isAns) {
            btnClass = 'bg-blue-600 text-white border-blue-600';
          }

          return (
            <button
              key={q.id}
              type="button"
              onClick={() => {
                setCurrentIndex(idx);
                setMobilePaletteOpen(false);
              }}
              aria-label={`Question ${idx + 1}: ${isAns ? 'Answered' : 'Unanswered'}${isMrk ? ', marked for review' : ''}`}
              className={`h-10 rounded-lg border font-mono text-sm font-medium tabular-nums transition-all ${btnClass} ${
                isCurrent ? 'ring-2 ring-blue-600 ring-offset-2 dark:ring-offset-slate-900' : ''
              }`}
            >
              {idx + 1}
            </button>
          );
        })}
      </div>

      <div className="pt-3 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 gap-y-2 text-xs text-slate-600 dark:text-slate-400">
        <div className="flex items-center gap-2">
          <span className="w-3 h-3 rounded bg-blue-600 inline-block" />
          <span>Answered ({answeredCount})</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="w-3 h-3 rounded bg-slate-200 dark:bg-slate-700 inline-block" />
          <span>Unanswered ({unansweredCount})</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="w-3 h-3 rounded bg-amber-400 inline-block" />
          <span>Marked ({markedCount})</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="w-3 h-3 rounded border-2 border-blue-600 inline-block" />
          <span>Current</span>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-[calc(100vh-4rem)] flex flex-col">
      {/* Sticky Exam Header */}
      <div className="sticky top-16 z-20 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-2.5 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-sm sm:text-base font-display font-semibold text-slate-900 dark:text-white truncate">
              {attemptMeta.topic}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              Question {currentIndex + 1} of {questions.length} · {attemptMeta.exam_type}
              {attemptMeta.negative_marking ? ' · -0.25 negative marking' : ''}
            </p>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <div
              aria-live="polite"
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border font-mono text-sm font-medium tabular-nums ${
                remainingSeconds !== null && remainingSeconds < 60
                  ? 'border-red-300 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/50 dark:text-red-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200'
              }`}
            >
              <Clock className="w-4 h-4" />
              {remainingSeconds !== null
                ? formatSeconds(remainingSeconds)
                : formatSeconds(elapsedSeconds)}
            </div>

            <button
              type="button"
              onClick={() => setMobilePaletteOpen(true)}
              aria-label="Open question palette"
              className="lg:hidden inline-flex items-center justify-center w-10 h-10 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
            >
              <Grid className="w-4 h-4" />
            </button>

            <button
              type="button"
              disabled={submitting}
              onClick={() => setConfirmOpen(true)}
              className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium whitespace-nowrap disabled:opacity-60"
            >
              Submit Test
            </button>
          </div>
        </div>
        {/* Progress bar */}
        <div className="h-1 w-full bg-slate-100 dark:bg-slate-800">
          <div
            className="h-full bg-blue-600 transition-all duration-200"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      {/* Main Test Body */}
      <div className="max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 grid grid-cols-1 lg:grid-cols-4 gap-6 items-start">
        <div className="lg:col-span-3 space-y-6">
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-8 space-y-6">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <span className="text-xs font-mono font-medium text-blue-600 dark:text-blue-400 tabular-nums">
                  Question {currentIndex + 1}
                </span>
                <h2 className="text-lg sm:text-xl font-medium text-slate-900 dark:text-white leading-relaxed">
                  {currentQuestion.stem}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => void toggleBookmark()}
                aria-label={isBookmarked ? 'Remove bookmark' : 'Bookmark for revision'}
                aria-pressed={isBookmarked}
                className={`p-2.5 rounded-xl border shrink-0 transition-colors ${
                  isBookmarked
                    ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <Bookmark className={`w-4 h-4 ${isBookmarked ? 'fill-current' : ''}`} />
              </button>
            </div>

            {/* 4 Large Option Buttons */}
            <div role="radiogroup" aria-label={`Options for question ${currentIndex + 1}`} className="space-y-3">
              {currentQuestion.options.map((opt, idx) => {
                if (!opt.trim()) return null;
                const isSelected = selectedForCurrent === idx;
                return (
                  <button
                    key={idx}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    onClick={() => selectOption(idx)}
                    className={`w-full min-h-[54px] text-left px-4 py-3.5 rounded-xl border flex items-center gap-3.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                      isSelected
                        ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-950 dark:text-blue-100 font-medium'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950/50 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <span
                      className={`w-7 h-7 rounded-lg font-mono text-xs font-semibold flex items-center justify-center shrink-0 border ${
                        isSelected
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {String.fromCharCode(65 + idx)}
                    </span>
                    <span className="text-base leading-snug">{opt}</span>
                  </button>
                );
              })}
            </div>

            {/* Action Row */}
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={toggleMarkForReview}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-sm font-medium transition-colors ${
                    isMarked
                      ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-200'
                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <Flag className="w-4 h-4" />
                  {isMarked ? 'Marked for review' : 'Mark for review'}
                </button>
                <button
                  type="button"
                  disabled={selectedForCurrent === null}
                  onClick={() =>
                    setAnswers((prev) => ({ ...prev, [currentQuestion.id]: null }))
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
                >
                  <Eraser className="w-4 h-4" />
                  Clear answer
                </button>
              </div>

              <div className="flex items-center gap-2 ml-auto">
                <button
                  type="button"
                  disabled={currentIndex === 0}
                  onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
                  className="inline-flex items-center gap-1 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
                >
                  <ChevronLeft className="w-4 h-4" />
                  Previous
                </button>
                {currentIndex < questions.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => setCurrentIndex((i) => Math.min(questions.length - 1, i + 1))}
                    className="inline-flex items-center gap-1 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium"
                  >
                    Next
                    <ChevronRight className="w-4 h-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmOpen(true)}
                    className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium"
                  >
                    Review &amp; Submit
                  </button>
                )}
              </div>
            </div>
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400">
            Shortcuts: Press <kbd className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 font-mono">1</kbd>–
            <kbd className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 font-mono">4</kbd> to choose an option,{' '}
            <kbd className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 font-mono">N</kbd> for next,{' '}
            <kbd className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 font-mono">P</kbd> for previous,{' '}
            <kbd className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 font-mono">M</kbd> to mark.
          </p>
        </div>

        {/* Desktop Question Palette Sidebar */}
        <aside className="hidden lg:block rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sticky top-36">
          <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-white mb-4">
            Question Palette
          </h2>
          {renderPaletteGrid()}
        </aside>
      </div>

      {/* Mobile Palette Drawer */}
      {mobilePaletteOpen && (
        <div role="dialog" aria-modal="true" className="lg:hidden fixed inset-0 z-50 bg-slate-950/50 flex items-end sm:items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-display font-semibold text-slate-900 dark:text-white">
                Question Palette
              </h2>
              <button type="button" onClick={() => setMobilePaletteOpen(false)} aria-label="Close palette">
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>
            {renderPaletteGrid()}
          </div>
        </div>
      )}

      {/* Submit Confirmation Modal */}
      {confirmOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="submit-confirm-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4"
        >
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl p-6 space-y-5">
            <h2 id="submit-confirm-title" className="text-xl font-display font-bold text-slate-900 dark:text-white">
              Submit your mock test?
            </h2>

            <div className="grid grid-cols-3 gap-3 text-center">
              <div className="rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 p-3">
                <div className="text-xl font-mono font-bold text-blue-700 dark:text-blue-300 tabular-nums">
                  {answeredCount}
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">Answered</div>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-3">
                <div className="text-xl font-mono font-bold text-slate-800 dark:text-slate-100 tabular-nums">
                  {unansweredCount}
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">Unanswered</div>
              </div>
              <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 p-3">
                <div className="text-xl font-mono font-bold text-amber-700 dark:text-amber-300 tabular-nums">
                  {markedCount}
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">Marked</div>
              </div>
            </div>

            {unansweredCount > 0 && (
              <p className="text-sm text-slate-600 dark:text-slate-300">
                You still have {unansweredCount} unanswered question{unansweredCount > 1 ? 's' : ''}. Unanswered questions carry zero penalty.
              </p>
            )}

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200"
              >
                Continue Test
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void performSubmit()}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium disabled:opacity-60"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                Confirm Submit
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
