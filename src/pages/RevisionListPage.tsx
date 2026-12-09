import React, { useEffect, useMemo, useState } from 'react';
import { BookmarkMinus, CheckCircle2, Eye, EyeOff, Search } from 'lucide-react';
import { api } from '../lib/api';
import type { BookmarkItem, User } from '../types/quiz';

interface RevisionListPageProps {
  user: User | null;
  onRequireAuth: () => void;
  onNavigate: (path: string) => void;
}

export const RevisionListPage: React.FC<RevisionListPageProps> = ({
  user,
  onRequireAuth,
  onNavigate,
}) => {
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [revealedIds, setRevealedIds] = useState<Set<string>>(new Set());

  const loadBookmarks = async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await api.listBookmarks();
      setBookmarks(res.bookmarks);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load revision list.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadBookmarks();
  }, [user]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return bookmarks;
    return bookmarks.filter(
      (b) => b.stem.toLowerCase().includes(q) || b.quiz_topic.toLowerCase().includes(q)
    );
  }, [bookmarks, search]);

  const toggleReveal = (id: string) => {
    setRevealedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleRemove = async (questionId: string) => {
    setBookmarks((prev) => prev.filter((b) => b.question_id !== questionId));
    try {
      await api.removeBookmark(questionId);
    } catch {
      void loadBookmarks();
    }
  };

  if (!user) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
        <h1 className="text-2xl font-display font-bold text-slate-900 dark:text-white">
          Sign in to view your Revision List
        </h1>
        <p className="text-slate-600 dark:text-slate-300">
          Bookmark tricky questions during mock tests or results review to build a focused revision deck.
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
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-display font-bold text-slate-900 dark:text-white">
            Revision List
          </h1>
          <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 mt-1">
            Review bookmarked questions and test your recall before revealing the answer.
          </p>
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search bookmarks..."
            aria-label="Search bookmarked questions"
            className="w-full pl-9 pr-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
          />
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 p-4 flex items-center justify-between text-sm text-red-800 dark:text-red-200">
          <span>{error}</span>
          <button type="button" onClick={() => void loadBookmarks()} className="underline font-medium">
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="space-y-4">
          {[1, 2].map((i) => (
            <div key={i} className="h-40 bg-slate-200 dark:bg-slate-800 rounded-2xl animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-12 text-center space-y-3">
          <p className="text-slate-600 dark:text-slate-300">
            {bookmarks.length === 0
              ? 'Your revision list is empty. Bookmark any question while taking a quiz or reviewing results.'
              : 'No bookmarked questions match your search.'}
          </p>
          <button
            type="button"
            onClick={() => onNavigate('/quizzes')}
            className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium"
          >
            Go to My Quizzes
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((item) => {
            const revealed = revealedIds.has(item.question_id);
            return (
              <article
                key={item.question_id}
                className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {item.exam_type} · {item.quiz_topic}
                    </div>
                    <h2 className="text-base sm:text-lg font-medium text-slate-900 dark:text-white leading-relaxed">
                      {item.stem}
                    </h2>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleRemove(item.question_id)}
                    aria-label="Remove from revision list"
                    className="p-2 rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 shrink-0"
                  >
                    <BookmarkMinus className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm">
                  {item.options.map((opt, idx) => {
                    if (!opt.trim()) return null;
                    const isCorrect = idx === item.correct_index;
                    return (
                      <div
                        key={idx}
                        className={`px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-2 ${
                          revealed && isCorrect
                            ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200 font-medium'
                            : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <span>
                          <strong className="font-mono text-xs mr-2">
                            {String.fromCharCode(65 + idx)}.
                          </strong>
                          {opt}
                        </span>
                        {revealed && isCorrect && (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => toggleReveal(item.question_id)}
                    className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    {revealed ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    {revealed ? 'Hide Answer & Explanation' : 'Reveal Answer & Explanation'}
                  </button>

                  <button
                    type="button"
                    onClick={() => onNavigate(`/quiz/${item.quiz_id}`)}
                    className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:underline"
                  >
                    Retake source quiz
                  </button>
                </div>

                {revealed && item.explanation && (
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-4 text-sm text-slate-700 dark:text-slate-200">
                    <span className="font-semibold">Explanation: </span>
                    {item.explanation}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
