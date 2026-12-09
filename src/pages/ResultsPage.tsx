import React, { useEffect, useState } from 'react';
import {
  Bookmark,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Loader2,
  MinusCircle,
  Plus,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import { jsPDF } from 'jspdf';
import { api } from '../lib/api';
import type { AttemptDetail, MistakeExplanation } from '../types/quiz';

interface ResultsPageProps {
  attemptId: string;
  onRetakeQuiz: (quizId: string) => void;
  onRetryWrong: (quizId: string, wrongIds: string[]) => void;
  onNavigate: (path: string) => void;
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${s}s`;
}

export const ResultsPage: React.FC<ResultsPageProps> = ({
  attemptId,
  onRetakeQuiz,
  onRetryWrong,
  onNavigate,
}) => {
  const [attempt, setAttempt] = useState<AttemptDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [aiExplanations, setAiExplanations] = useState<Record<string, MistakeExplanation>>({});
  const [explainingId, setExplainingId] = useState<string | null>(null);

  const loadResult = async () => {
    setLoading(true);
    setError(null);
    try {
      const { attempt: detail } = await api.getAttemptDetail(attemptId);
      setAttempt(detail);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load quiz result.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadResult();
  }, [attemptId]);

  const toggleExplain = async (item: AttemptDetail['items'][number]) => {
    const qId = item.question_id;
    const isCurrentlyOpen = expandedIds.has(qId);
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (isCurrentlyOpen) next.delete(qId);
      else next.add(qId);
      return next;
    });

    if (!isCurrentlyOpen && !aiExplanations[qId] && !item.is_correct) {
      setExplainingId(qId);
      try {
        const exp = await api.explainMistake({
          question_id: qId,
          selected_index: item.selected_index,
          notes: attempt?.source_text,
        });
        setAiExplanations((prev) => ({ ...prev, [qId]: exp }));
      } catch {
        // Fallback to stored explanation gracefully
      } finally {
        setExplainingId(null);
      }
    }
  };

  const toggleBookmark = async (questionId: string, currentlyBookmarked: boolean) => {
    if (!attempt) return;
    setAttempt({
      ...attempt,
      items: attempt.items.map((it) =>
        it.question_id === questionId ? { ...it, bookmarked: !currentlyBookmarked } : it
      ),
    });
    try {
      if (currentlyBookmarked) {
        await api.removeBookmark(questionId);
      } else {
        await api.addBookmark(questionId);
      }
    } catch {
      setAttempt({
        ...attempt,
        items: attempt.items.map((it) =>
          it.question_id === questionId ? { ...it, bookmarked: currentlyBookmarked } : it
        ),
      });
    }
  };

  const downloadPdf = () => {
    if (!attempt) return;
    const doc = new jsPDF();
    let y = 18;
    doc.setFontSize(16);
    doc.text('Smart Quiz Generator — Mock Test Report', 14, y);
    y += 8;
    doc.setFontSize(11);
    doc.text(`Topic: ${attempt.quiz_topic}`, 14, y);
    y += 6;
    doc.text(
      `Exam: ${attempt.exam_type} | Score: ${attempt.score} / ${attempt.max_score} (${attempt.percentage}%) | Time: ${formatDuration(attempt.time_taken_seconds)}`,
      14,
      y
    );
    y += 6;
    doc.text(
      `Correct: ${attempt.correct_count} | Wrong: ${attempt.wrong_count} | Skipped: ${attempt.skipped_count}`,
      14,
      y
    );
    y += 10;

    attempt.items.forEach((item, idx) => {
      if (y > 265) {
        doc.addPage();
        y = 18;
      }
      const status = item.is_correct ? 'CORRECT' : item.is_skipped ? 'SKIPPED' : 'WRONG';
      const stemLines = doc.splitTextToSize(`Q${idx + 1}. [${status}] ${item.stem}`, 180);
      doc.setFontSize(10);
      doc.text(stemLines, 14, y);
      y += stemLines.length * 5;

      const yourAns =
        item.selected_index !== null
          ? `${String.fromCharCode(65 + item.selected_index)}) ${item.options[item.selected_index]}`
          : 'Skipped';
      const rightAns = `${String.fromCharCode(65 + item.correct_index)}) ${item.options[item.correct_index]}`;
      doc.text(`Your Answer: ${yourAns}`, 18, y);
      y += 5;
      doc.text(`Correct Answer: ${rightAns}`, 18, y);
      y += 7;
    });

    doc.save(`smart-quiz-result-${attempt.id}.pdf`);
  };

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10 space-y-6">
        <div className="h-44 bg-slate-200 dark:bg-slate-800 rounded-2xl animate-pulse" />
        <div className="h-64 bg-slate-200 dark:bg-slate-800 rounded-2xl animate-pulse" />
      </div>
    );
  }

  if (error || !attempt) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-12">
        <div className="rounded-2xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 p-6 space-y-4">
          <p className="text-red-800 dark:text-red-200 font-medium">{error || 'Result not found.'}</p>
          <button
            type="button"
            onClick={() => void loadResult()}
            className="px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-medium"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  const passed = attempt.percentage >= 50;
  const wrongOrSkippedIds = attempt.items
    .filter((it) => !it.is_correct)
    .map((it) => it.question_id);

  // Donut chart geometry (r = 54, circumference = 2 * pi * 54 = 339.29)
  const r = 54;
  const c = 2 * Math.PI * r;
  const total = Math.max(1, attempt.total);
  const correctLen = (attempt.correct_count / total) * c;
  const wrongLen = (attempt.wrong_count / total) * c;
  const skippedLen = (attempt.skipped_count / total) * c;

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      {/* Score Summary Card */}
      <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 sm:p-8">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 items-center">
          <div className="md:col-span-2 space-y-4">
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
              <span>{attempt.exam_type}</span>
              <span aria-hidden="true">·</span>
              <span>{attempt.difficulty}</span>
              <span aria-hidden="true">·</span>
              <span>Submitted {new Date(attempt.submitted_at).toLocaleString()}</span>
            </div>

            <h1 className="text-2xl font-display font-bold text-slate-900 dark:text-white">
              {attempt.quiz_topic}
            </h1>

            <div className="flex flex-wrap items-baseline gap-4">
              <div className="text-4xl font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                {attempt.score} / {attempt.max_score}
              </div>
              <div className="text-lg font-mono font-semibold text-blue-600 dark:text-blue-400 tabular-nums">
                {attempt.percentage}% accuracy
              </div>
              <span
                className={`inline-flex items-center gap-1.5 text-sm font-semibold ${
                  passed ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                }`}
              >
                {passed ? <CheckCircle2 className="w-4 h-4" /> : <XCircle className="w-4 h-4" />}
                {passed ? 'Passed' : 'Needs Review'}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-4 pt-2 border-t border-slate-200 dark:border-slate-800 text-sm">
              <div>
                <span className="text-slate-500 dark:text-slate-400 block text-xs">Time Taken</span>
                <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                  {formatDuration(attempt.time_taken_seconds)}
                </span>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400 block text-xs">Marking Scheme</span>
                <span className="font-medium text-slate-900 dark:text-white">
                  {attempt.negative_marking ? '+1 / -0.25' : '+1 / 0'}
                </span>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400 block text-xs">Questions</span>
                <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                  {attempt.total}
                </span>
              </div>
            </div>
          </div>

          {/* Donut Chart */}
          <div className="flex flex-col items-center gap-3">
            <div className="relative w-36 h-36">
              <svg viewBox="0 0 140 140" className="w-full h-full -rotate-90" role="img" aria-label={`Score donut chart: ${attempt.correct_count} correct, ${attempt.wrong_count} wrong, ${attempt.skipped_count} skipped`}>
                <circle cx="70" cy="70" r={r} fill="none" stroke="currentColor" strokeWidth="14" className="text-slate-100 dark:text-slate-800" />
                {attempt.correct_count > 0 && (
                  <circle
                    cx="70"
                    cy="70"
                    r={r}
                    fill="none"
                    stroke="#059669"
                    strokeWidth="14"
                    strokeDasharray={`${correctLen} ${c}`}
                    strokeDashoffset={0}
                  />
                )}
                {attempt.wrong_count > 0 && (
                  <circle
                    cx="70"
                    cy="70"
                    r={r}
                    fill="none"
                    stroke="#DC2626"
                    strokeWidth="14"
                    strokeDasharray={`${wrongLen} ${c}`}
                    strokeDashoffset={-correctLen}
                  />
                )}
                {attempt.skipped_count > 0 && (
                  <circle
                    cx="70"
                    cy="70"
                    r={r}
                    fill="none"
                    stroke="#94A3B8"
                    strokeWidth="14"
                    strokeDasharray={`${skippedLen} ${c}`}
                    strokeDashoffset={-(correctLen + wrongLen)}
                  />
                )}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-2xl font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                  {attempt.percentage}%
                </span>
              </div>
            </div>

            <div className="flex items-center gap-4 text-xs text-slate-600 dark:text-slate-300 tabular-nums">
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600" />
                Correct: {attempt.correct_count}
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-xs bg-red-600" />
                Wrong: {attempt.wrong_count}
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-xs bg-slate-400" />
                Skipped: {attempt.skipped_count}
              </span>
            </div>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="mt-6 pt-5 border-t border-slate-200 dark:border-slate-800 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => onRetakeQuiz(attempt.quiz_id)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium"
          >
            <RotateCcw className="w-4 h-4" />
            Retake quiz
          </button>

          <button
            type="button"
            disabled={wrongOrSkippedIds.length === 0}
            onClick={() => onRetryWrong(attempt.quiz_id, wrongOrSkippedIds)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
          >
            Retry only wrong questions ({wrongOrSkippedIds.length})
          </button>

          <button
            type="button"
            onClick={() => onNavigate('/create')}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Plus className="w-4 h-4" />
            Create new quiz
          </button>

          <button
            type="button"
            onClick={downloadPdf}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 ml-auto"
          >
            <Download className="w-4 h-4" />
            Download result as PDF
          </button>
        </div>
      </section>

      {/* Per-Question Breakdown */}
      <section className="space-y-4">
        <h2 className="text-xl font-display font-bold text-slate-900 dark:text-white">
          Question-by-Question Review
        </h2>

        {attempt.items.map((item, idx) => {
          const isOpen = expandedIds.has(item.question_id);
          const aiExp = aiExplanations[item.question_id];
          const isExplaining = explainingId === item.question_id;

          return (
            <article
              key={item.question_id}
              className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-xs font-medium">
                    <span className="font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                      Q{idx + 1}
                    </span>
                    <span aria-hidden="true">·</span>
                    {item.is_correct ? (
                      <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Correct
                      </span>
                    ) : item.is_skipped ? (
                      <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-400">
                        <MinusCircle className="w-3.5 h-3.5" />
                        Skipped
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400">
                        <XCircle className="w-3.5 h-3.5" />
                        Incorrect
                      </span>
                    )}
                  </div>
                  <p className="text-base font-medium text-slate-900 dark:text-white leading-relaxed">
                    {item.stem}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => void toggleBookmark(item.question_id, item.bookmarked)}
                  aria-label={item.bookmarked ? 'Remove bookmark' : 'Bookmark question'}
                  className={`p-2 rounded-lg border shrink-0 transition-colors ${
                    item.bookmarked
                      ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <Bookmark className={`w-4 h-4 ${item.bookmarked ? 'fill-current' : ''}`} />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-sm">
                {item.options.map((opt, optIdx) => {
                  if (!opt.trim()) return null;
                  const isCorrectOpt = optIdx === item.correct_index;
                  const isSelectedOpt = optIdx === item.selected_index;
                  let style = 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300';
                  if (isCorrectOpt) {
                    style =
                      'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200 font-medium';
                  } else if (isSelectedOpt) {
                    style =
                      'border-red-400 bg-red-50 dark:bg-red-950/30 text-red-900 dark:text-red-200';
                  }
                  return (
                    <div key={optIdx} className={`px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-2 ${style}`}>
                      <span>
                        <strong className="font-mono text-xs mr-2">
                          {String.fromCharCode(65 + optIdx)}.
                        </strong>
                        {opt}
                      </span>
                      {isCorrectOpt && <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />}
                      {!isCorrectOpt && isSelectedOpt && <XCircle className="w-4 h-4 text-red-600 shrink-0" />}
                    </div>
                  );
                })}
              </div>

              <div>
                <button
                  type="button"
                  onClick={() => void toggleExplain(item)}
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-600 dark:text-blue-400 hover:underline"
                >
                  {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  {item.is_correct ? 'View explanation' : 'Why you got this wrong'}
                </button>

                {isOpen && (
                  <div className="mt-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-4 space-y-2 text-sm text-slate-700 dark:text-slate-200">
                    {isExplaining ? (
                      <div className="flex items-center gap-2 text-slate-500">
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Analyzing mistake against your study notes...
                      </div>
                    ) : aiExp ? (
                      <>
                        {!item.is_correct && (
                          <p>
                            <strong className="text-red-700 dark:text-red-300">Why your choice was wrong: </strong>
                            {aiExp.why_wrong}
                          </p>
                        )}
                        <p>
                          <strong className="text-emerald-700 dark:text-emerald-300">Why the right answer works: </strong>
                          {aiExp.why_right}
                        </p>
                        <p>
                          <strong className="text-blue-700 dark:text-blue-300">Memory tip: </strong>
                          {aiExp.memory_tip}
                        </p>
                      </>
                    ) : (
                      <p>{item.explanation || 'No explanation provided for this question.'}</p>
                    )}
                  </div>
                )}
              </div>
            </article>
          );
        })}
      </section>
    </div>
  );
};
