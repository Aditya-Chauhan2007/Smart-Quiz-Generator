import React, { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Edit3, Play, Plus, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import type { Quiz, User } from '../types/quiz';

interface MyQuizzesPageProps {
  user: User | null;
  onRequireAuth: () => void;
  onNavigate: (path: string) => void;
}

export const MyQuizzesPage: React.FC<MyQuizzesPageProps> = ({
  user,
  onRequireAuth,
  onNavigate,
}) => {
  const [quizzes, setQuizzes] = useState<Quiz[]>([]);
  const [statusFilter, setStatusFilter] = useState<'all' | 'published' | 'draft'>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const loadQuizzes = async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await api.listQuizzes();
      setQuizzes(res.quizzes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load quizzes.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadQuizzes();
  }, [user]);

  const filtered = useMemo(() => {
    if (statusFilter === 'all') return quizzes;
    return quizzes.filter((q) => q.status === statusFilter);
  }, [quizzes, statusFilter]);

  const handleCopyShare = async (quizId: string) => {
    await navigator.clipboard.writeText(`${window.location.origin}/quiz/${quizId}`);
    setCopiedId(quizId);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleDelete = async (quizId: string) => {
    try {
      await api.deleteQuiz(quizId);
      setQuizzes((prev) => prev.filter((q) => q.id !== quizId));
      setConfirmDeleteId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete quiz.');
    }
  };

  if (!user) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
        <h1 className="text-2xl font-display font-bold text-slate-900 dark:text-white">
          Sign in to manage your quizzes
        </h1>
        <p className="text-slate-600 dark:text-slate-300">
          Access saved drafts, published mock tests, and shareable quiz links.
        </p>
        <button
          type="button"
          onClick={onRequireAuth}
          className="px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-medium"
        >
          Sign in
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-display font-bold text-slate-900 dark:text-white">
            My Quizzes
          </h1>
          <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 mt-1">
            Edit drafts, launch timed mock tests, or share published quizzes with students.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="inline-flex p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
            {(['all', 'published', 'draft'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg capitalize transition-colors ${
                  statusFilter === tab
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => onNavigate('/create')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Create Quiz
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 p-4 flex items-center justify-between gap-3 text-sm text-red-800 dark:text-red-200">
          <span>{error}</span>
          <button type="button" onClick={() => void loadQuizzes()} className="underline font-medium">
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="space-y-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-28 bg-slate-200 dark:bg-slate-800 rounded-2xl animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-12 text-center space-y-3">
          <p className="text-slate-600 dark:text-slate-300">
            {quizzes.length === 0
              ? 'You haven’t created any quizzes yet. Paste your notes to generate your first mock test.'
              : 'No quizzes match the selected status filter.'}
          </p>
          <button
            type="button"
            onClick={() => onNavigate('/create')}
            className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium"
          >
            Generate Your First Quiz
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((qz) => (
            <article
              key={qz.id}
              className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span className={qz.status === 'published' ? 'text-emerald-700 dark:text-emerald-400 font-medium' : 'text-amber-700 dark:text-amber-400 font-medium'}>
                    {qz.status === 'published' ? 'Published' : 'Draft'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{qz.exam_type}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{qz.question_count ?? 0} questions</span>
                  <span aria-hidden="true">·</span>
                  <span>{qz.difficulty}</span>
                  {qz.time_limit_minutes && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{qz.time_limit_minutes} min</span>
                    </>
                  )}
                </div>
                <h2 className="text-lg font-display font-semibold text-slate-900 dark:text-white truncate">
                  {qz.topic}
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {qz.status === 'published' && (
                  <>
                    <button
                      type="button"
                      onClick={() => onNavigate(`/quiz/${qz.id}`)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium whitespace-nowrap"
                    >
                      <Play className="w-3.5 h-3.5" />
                      Start Quiz
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopyShare(qz.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                    >
                      {copiedId === qz.id ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedId === qz.id ? 'Copied' : 'Share Link'}
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => onNavigate(`/review/${qz.id}`)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  Review / Edit
                </button>

                {confirmDeleteId === qz.id ? (
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleDelete(qz.id)}
                      className="px-3 py-2 rounded-xl bg-red-600 text-white text-xs font-medium"
                    >
                      Confirm
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(qz.id)}
                    aria-label={`Delete ${qz.topic}`}
                    className="p-2 rounded-xl text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
