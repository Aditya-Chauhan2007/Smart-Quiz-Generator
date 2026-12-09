import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Edit3,
  Info,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Send,
  Trash2,
} from 'lucide-react';
import { api } from '../lib/api';
import type { Difficulty, ExamType, Question, Quiz } from '../types/quiz';

interface QuestionReviewPageProps {
  quizId: string;
  initialQuiz?: Quiz | null;
  aiNotice?: string;
  onNavigate: (path: string) => void;
}

const EXAM_TYPES: ExamType[] = ['UPSC', 'SSC', 'JEE', 'NEET', 'Banking', 'GATE', 'Other'];
const DIFFICULTIES: Difficulty[] = ['Easy', 'Medium', 'Hard', 'Mixed'];

export const QuestionReviewPage: React.FC<QuestionReviewPageProps> = ({
  quizId,
  initialQuiz,
  aiNotice,
  onNavigate,
}) => {
  const [quiz, setQuiz] = useState<Quiz | null>(initialQuiz && initialQuiz.id === quizId ? initialQuiz : null);
  const [questions, setQuestions] = useState<Question[]>(initialQuiz?.questions ?? []);
  const [topic, setTopic] = useState(initialQuiz?.topic ?? '');
  const [examType, setExamType] = useState<ExamType>(initialQuiz?.exam_type ?? 'UPSC');
  const [difficulty, setDifficulty] = useState<Difficulty>(initialQuiz?.difficulty ?? 'Mixed');
  const [timeLimit, setTimeLimit] = useState<string>(
    initialQuiz?.time_limit_minutes ? String(initialQuiz.time_limit_minutes) : ''
  );
  const [negativeMarking, setNegativeMarking] = useState<boolean>(initialQuiz?.negative_marking ?? false);

  const [editingIds, setEditingIds] = useState<Set<string>>(new Set());
  const [regeneratingId, setRegeneratingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(!quiz);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const loadQuiz = async () => {
    setLoading(true);
    setError(null);
    try {
      const { quiz: fetched } = await api.getQuiz(quizId);
      setQuiz(fetched);
      setQuestions(fetched.questions ?? []);
      setTopic(fetched.topic);
      setExamType(fetched.exam_type);
      setDifficulty(fetched.difficulty);
      setTimeLimit(fetched.time_limit_minutes ? String(fetched.time_limit_minutes) : '');
      setNegativeMarking(fetched.negative_marking);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load quiz.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!quiz || quiz.id !== quizId) {
      void loadQuiz();
    }
  }, [quizId]);

  const toggleEdit = (id: string) => {
    setEditingIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const updateQuestion = (index: number, patch: Partial<Question>) => {
    setValidationError(null);
    setQuestions((prev) => prev.map((q, idx) => (idx === index ? { ...q, ...patch } : q)));
  };

  const updateOption = (qIndex: number, optIndex: number, value: string) => {
    setValidationError(null);
    setQuestions((prev) =>
      prev.map((q, idx) => {
        if (idx !== qIndex) return q;
        const nextOpts = [...q.options] as [string, string, string, string];
        nextOpts[optIndex] = value;
        return { ...q, options: nextOpts };
      })
    );
  };

  const deleteQuestion = (index: number) => {
    setQuestions((prev) => prev.filter((_, idx) => idx !== index));
  };

  const addQuestionManually = () => {
    const tempId = `manual_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const newQ: Question = {
      id: tempId,
      position: questions.length,
      stem: '',
      options: ['', '', '', ''],
      correct_index: 0,
      explanation: '',
    };
    setQuestions((prev) => [...prev, newQ]);
    setEditingIds((prev) => new Set(prev).add(tempId));
  };

  const handleRegenerate = async (index: number) => {
    const q = questions[index];
    if (!quiz?.source_text) {
      setError('Source study notes are unavailable to regenerate this question.');
      return;
    }
    setRegeneratingId(q.id);
    setError(null);
    try {
      const res = await api.regenerateQuestion({
        topic,
        notes: quiz.source_text,
        difficulty,
        exam_type: examType,
        existingStem: q.stem,
      });
      updateQuestion(index, {
        stem: res.question.stem,
        options: res.question.options,
        correct_index: res.question.correct_index,
        explanation: res.question.explanation,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to regenerate question.');
    } finally {
      setRegeneratingId(null);
    }
  };

  const validateForPublish = (): string | null => {
    if (!topic.trim()) return 'Quiz topic cannot be empty.';
    if (questions.length === 0) return 'Add at least one question before publishing.';
    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
      if (!q.stem.trim()) {
        return `Question ${i + 1} has an empty question stem.`;
      }
      const nonEmpty = q.options.filter((o) => o.trim().length > 0);
      if (nonEmpty.length < 2) {
        return `Question ${i + 1} must have at least 2 non-empty options.`;
      }
      if (q.correct_index < 0 || q.correct_index > 3 || !q.options[q.correct_index]?.trim()) {
        return `Question ${i + 1} does not have a valid correct option chosen.`;
      }
    }
    return null;
  };

  const persistQuiz = async () => {
    const parsedTime = timeLimit.trim() === '' ? null : Math.max(1, Math.min(180, Number(timeLimit)));
    const { quiz: updated } = await api.updateQuiz(quizId, {
      topic: topic.trim(),
      exam_type: examType,
      difficulty,
      time_limit_minutes: Number.isFinite(parsedTime) ? parsedTime : null,
      negative_marking: negativeMarking,
      questions: questions.map((q) => ({
        id: q.id.startsWith('manual_') ? undefined : q.id,
        stem: q.stem,
        options: q.options,
        correct_index: q.correct_index,
        explanation: q.explanation,
      })),
    });
    setQuiz(updated);
    if (updated.questions) setQuestions(updated.questions);
    return updated;
  };

  const handleSaveDraft = async () => {
    setSaving(true);
    setError(null);
    setStatusMessage(null);
    try {
      await persistQuiz();
      setStatusMessage('Quiz saved as draft.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save draft.');
    } finally {
      setSaving(false);
    }
  };

  const handlePublishAndStart = async () => {
    const vErr = validateForPublish();
    if (vErr) {
      setValidationError(vErr);
      return;
    }
    setValidationError(null);
    setPublishing(true);
    setError(null);
    try {
      await persistQuiz();
      await api.publishQuiz(quizId);
      onNavigate(`/quiz/${quizId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to publish quiz.');
    } finally {
      setPublishing(false);
    }
  };

  const handleCopyShareLink = async () => {
    const url = `${window.location.origin}/quiz/${quizId}`;
    await navigator.clipboard.writeText(url);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10 space-y-4">
        <div className="h-8 w-64 bg-slate-200 dark:bg-slate-800 rounded-lg animate-pulse" />
        <div className="h-44 bg-slate-200 dark:bg-slate-800 rounded-2xl animate-pulse" />
        <div className="h-44 bg-slate-200 dark:bg-slate-800 rounded-2xl animate-pulse" />
      </div>
    );
  }

  if (error && !quiz) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12">
        <div className="rounded-2xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 p-6 space-y-4">
          <p className="text-red-800 dark:text-red-200 font-medium">{error}</p>
          <button
            type="button"
            onClick={() => void loadQuiz()}
            className="px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-medium"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-6 pb-28">
      {aiNotice && (
        <div
          role="status"
          className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 flex items-center gap-3 text-sm text-amber-900 dark:text-amber-200"
        >
          <Info className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <span>{aiNotice}</span>
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Question Review · {quiz?.status === 'published' ? 'Published' : 'Draft'} · {questions.length} questions
          </p>
          <h1 className="text-2xl font-display font-bold text-slate-900 dark:text-white mt-0.5">
            Review &amp; Refine Questions
          </h1>
        </div>
        {quiz?.status === 'published' && (
          <button
            type="button"
            onClick={handleCopyShareLink}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 self-start"
          >
            {copiedLink ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
            {copiedLink ? 'Share link copied' : 'Copy share link'}
          </button>
        )}
      </div>

      {/* Quiz Metadata Bar */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="sm:col-span-2">
          <label htmlFor="review-topic" className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
            Topic
          </label>
          <input
            id="review-topic"
            type="text"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
          />
        </div>
        <div>
          <label htmlFor="review-exam" className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
            Exam Type
          </label>
          <select
            id="review-exam"
            value={examType}
            onChange={(e) => setExamType(e.target.value as ExamType)}
            className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
          >
            {EXAM_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor="review-diff" className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
              Difficulty
            </label>
            <select
              id="review-diff"
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value as Difficulty)}
              className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
            >
              {DIFFICULTIES.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="review-timer" className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
              Timer (min)
            </label>
            <input
              id="review-timer"
              type="number"
              min={1}
              max={180}
              value={timeLimit}
              onChange={(e) => setTimeLimit(e.target.value)}
              placeholder="None"
              className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white tabular-nums"
            />
          </div>
        </div>
      </div>

      {validationError && (
        <div role="alert" className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-3 flex items-center gap-2.5 text-sm text-red-700 dark:text-red-300">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{validationError}</span>
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {statusMessage && (
        <div role="status" className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200">
          {statusMessage}
        </div>
      )}

      {/* Question Cards */}
      <div className="space-y-4">
        {questions.map((q, qIdx) => {
          const isEditing = editingIds.has(q.id);
          const isRegenerating = regeneratingId === q.id;
          return (
            <article
              key={q.id}
              className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-mono font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                  Question {qIdx + 1} of {questions.length}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => toggleEdit(q.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    {isEditing ? 'Done' : 'Edit'}
                  </button>
                  <button
                    type="button"
                    disabled={isRegenerating}
                    onClick={() => void handleRegenerate(qIdx)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isRegenerating ? 'animate-spin' : ''}`} />
                    {isRegenerating ? 'Regenerating...' : 'Regenerate'}
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteQuestion(qIdx)}
                    aria-label={`Delete question ${qIdx + 1}`}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete
                  </button>
                </div>
              </div>

              {isEditing ? (
                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Question stem
                    </label>
                    <textarea
                      rows={2}
                      value={q.stem}
                      onChange={(e) => updateQuestion(qIdx, { stem: e.target.value })}
                      placeholder="Enter question stem..."
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white text-base"
                    />
                  </div>

                  <div className="space-y-2.5">
                    <span className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                      Options (select the radio button for the correct answer)
                    </span>
                    {q.options.map((opt, optIdx) => (
                      <div key={optIdx} className="flex items-center gap-3">
                        <input
                          type="radio"
                          name={`correct-${q.id}`}
                          checked={q.correct_index === optIdx}
                          onChange={() => updateQuestion(qIdx, { correct_index: optIdx })}
                          aria-label={`Mark option ${String.fromCharCode(65 + optIdx)} as correct`}
                          className="w-4 h-4 text-blue-600 focus:ring-blue-600"
                        />
                        <span className="w-6 text-xs font-mono font-semibold text-slate-500">
                          {String.fromCharCode(65 + optIdx)}
                        </span>
                        <input
                          type="text"
                          value={opt}
                          onChange={(e) => updateOption(qIdx, optIdx, e.target.value)}
                          placeholder={`Option ${String.fromCharCode(65 + optIdx)}`}
                          className="flex-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
                        />
                      </div>
                    ))}
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Explanation
                    </label>
                    <textarea
                      rows={2}
                      value={q.explanation}
                      onChange={(e) => updateQuestion(qIdx, { explanation: e.target.value })}
                      placeholder="Explain why the correct option is right..."
                      className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-base font-medium text-slate-900 dark:text-white leading-relaxed">
                    {q.stem || <span className="text-red-500 italic">Empty stem — click Edit to complete</span>}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {q.options.map((opt, optIdx) => {
                      const isCorrect = q.correct_index === optIdx;
                      return (
                        <label
                          key={optIdx}
                          className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border text-sm cursor-pointer transition-colors ${
                            isCorrect
                              ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200 font-medium'
                              : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          <input
                            type="radio"
                            name={`quick-correct-${q.id}`}
                            checked={isCorrect}
                            onChange={() => updateQuestion(qIdx, { correct_index: optIdx })}
                            className="w-4 h-4 text-emerald-600"
                          />
                          <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                            {String.fromCharCode(65 + optIdx)}.
                          </span>
                          <span className="flex-1">{opt || <em className="text-slate-400">Blank</em>}</span>
                        </label>
                      );
                    })}
                  </div>
                  {q.explanation && (
                    <p className="text-sm text-slate-600 dark:text-slate-300 pt-1">
                      <span className="font-medium text-slate-800 dark:text-slate-200">Explanation: </span>
                      {q.explanation}
                    </p>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </div>

      <button
        type="button"
        onClick={addQuestionManually}
        className="w-full py-3.5 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-900 inline-flex items-center justify-center gap-2 transition-colors"
      >
        <Plus className="w-4 h-4" />
        Add question manually
      </button>

      {/* Bottom Action Bar */}
      <div className="fixed bottom-0 inset-x-0 z-20 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={negativeMarking}
              onChange={(e) => setNegativeMarking(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 text-blue-600"
            />
            Negative marking (-0.25)
          </label>
          <div className="flex items-center gap-3 ml-auto">
            <button
              type="button"
              disabled={saving || publishing}
              onClick={() => void handleSaveDraft()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Save as Draft
            </button>
            <button
              type="button"
              disabled={saving || publishing}
              onClick={() => void handlePublishAndStart()}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium disabled:opacity-50 whitespace-nowrap"
            >
              {publishing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              Publish &amp; Start Quiz
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
