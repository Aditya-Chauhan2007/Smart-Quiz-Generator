import React, { useEffect, useMemo, useState } from 'react';
import { Award, Flame, Search, TrendingUp } from 'lucide-react';
import { api } from '../lib/api';
import type { AnalyticsData, AttemptSummary, ExamType, User } from '../types/quiz';

interface HistoryPageProps {
  user: User | null;
  onRequireAuth: () => void;
  onNavigate: (path: string) => void;
}

const EXAM_FILTERS: Array<'All' | ExamType> = ['All', 'UPSC', 'SSC', 'JEE', 'NEET', 'Banking', 'GATE', 'Other'];

export const HistoryPage: React.FC<HistoryPageProps> = ({
  user,
  onRequireAuth,
  onNavigate,
}) => {
  const [attempts, setAttempts] = useState<AttemptSummary[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [examFilter, setExamFilter] = useState<'All' | ExamType>('All');
  const [sortBy, setSortBy] = useState<'date' | 'score'>('date');

  const loadData = async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [attRes, anaRes] = await Promise.all([api.listAttempts(), api.getAnalytics()]);
      setAttempts(attRes.attempts);
      setAnalytics(anaRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load history.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, [user]);

  const filteredAttempts = useMemo(() => {
    return attempts
      .filter((a) => {
        if (examFilter !== 'All' && a.exam_type !== examFilter) return false;
        if (searchQuery.trim() && !a.quiz_topic.toLowerCase().includes(searchQuery.trim().toLowerCase())) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'score') return b.percentage - a.percentage;
        return new Date(b.submitted_at).getTime() - new Date(a.submitted_at).getTime();
      });
  }, [attempts, examFilter, searchQuery, sortBy]);

  if (!user) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
        <h1 className="text-2xl font-display font-bold text-slate-900 dark:text-white">
          Sign in to view your exam history
        </h1>
        <p className="text-slate-600 dark:text-slate-300">
          Track score trends, accuracy streaks, and weak topics across all your mock tests.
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

  if (loading) {
    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 bg-slate-200 dark:bg-slate-800 rounded-2xl animate-pulse" />
          ))}
        </div>
        <div className="h-64 bg-slate-200 dark:bg-slate-800 rounded-2xl animate-pulse" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-12">
        <div className="rounded-2xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 p-6 space-y-3">
          <p className="text-red-800 dark:text-red-200">{error}</p>
          <button
            type="button"
            onClick={() => void loadData()}
            className="px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-medium"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  const trend = analytics?.trend ?? [];
  const chartW = 640;
  const chartH = 190;
  const padX = 36;
  const padY = 20;
  const innerW = chartW - padX * 2;
  const innerH = chartH - padY * 2;

  const points = trend.map((pt, idx) => {
    const x = trend.length === 1 ? padX + innerW / 2 : padX + (idx / (trend.length - 1)) * innerW;
    const y = padY + innerH - (pt.percentage / 100) * innerH;
    return { ...pt, x, y };
  });

  const polylinePts = points.map((p) => `${p.x},${p.y}`).join(' ');

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-display font-bold text-slate-900 dark:text-white">
            Performance History &amp; Analytics
          </h1>
          <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 mt-1">
            Review past mock tests, monitor your accuracy trend, and focus on weak topics.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('/create')}
          className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium self-start sm:self-auto"
        >
          New Mock Test
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Tests Completed</div>
          <div className="text-2xl font-mono font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
            {analytics?.total_attempts ?? 0}
          </div>
        </div>
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Accuracy Badge</span>
            <Award className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          </div>
          <div className="text-2xl font-mono font-bold text-blue-600 dark:text-blue-400 mt-1 tabular-nums">
            {analytics?.average_accuracy ?? 0}%
          </div>
        </div>
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Study Streak</span>
            <Flame className="w-4 h-4 text-amber-500" />
          </div>
          <div className="text-2xl font-mono font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
            {analytics?.streak_days ?? 0} day{(analytics?.streak_days ?? 0) === 1 ? '' : 's'}
          </div>
        </div>
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Best Score</span>
            <TrendingUp className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-mono font-bold text-emerald-600 dark:text-emerald-400 mt-1 tabular-nums">
            {analytics?.best_score_pct ?? 0}%
          </div>
        </div>
      </div>

      {/* Chart + Weak Topics */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4">
          <h2 className="text-base font-display font-semibold text-slate-900 dark:text-white">
            Score Progress Over Time
          </h2>
          {points.length === 0 ? (
            <div className="h-44 flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
              Complete your first mock test to see your accuracy curve.
            </div>
          ) : (
            <div className="w-full overflow-x-auto">
              <svg viewBox={`0 0 ${chartW} ${chartH}`} className="w-full min-w-[420px] h-48" role="img" aria-label="Line chart of quiz score percentages">
                {[0, 25, 50, 75, 100].map((val) => {
                  const y = padY + innerH - (val / 100) * innerH;
                  return (
                    <g key={val}>
                      <line
                        x1={padX}
                        y1={y}
                        x2={chartW - padX}
                        y2={y}
                        stroke="currentColor"
                        strokeDasharray="3 3"
                        className="text-slate-200 dark:text-slate-800"
                      />
                      <text
                        x={6}
                        y={y + 4}
                        fontSize="10"
                        fill="currentColor"
                        className="text-slate-400 font-mono"
                      >
                        {val}%
                      </text>
                    </g>
                  );
                })}

                {points.length > 1 && (
                  <polyline
                    fill="none"
                    stroke="#2563EB"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={polylinePts}
                  />
                )}

                {points.map((pt) => (
                  <g key={pt.attempt_id}>
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r="5"
                      fill="#2563EB"
                      stroke="#FFFFFF"
                      strokeWidth="2"
                      className="cursor-pointer"
                      onClick={() => onNavigate(`/results/${pt.attempt_id}`)}
                    >
                      <title>{`${pt.topic}: ${pt.percentage}%`}</title>
                    </circle>
                  </g>
                ))}
              </svg>
            </div>
          )}
        </div>

        {/* Weak Topics Panel */}
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4">
          <h2 className="text-base font-display font-semibold text-slate-900 dark:text-white">
            Weak Topics to Revise
          </h2>
          {!analytics || analytics.weak_topics.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Your weakest topics will appear here after you submit quizzes.
            </p>
          ) : (
            <div className="space-y-3">
              {analytics.weak_topics.map((wt) => (
                <div key={wt.topic} className="space-y-1.5 pb-3 border-b last:border-b-0 border-slate-100 dark:border-slate-800">
                  <div className="flex items-start justify-between gap-2 text-sm">
                    <span className="font-medium text-slate-800 dark:text-slate-200 line-clamp-1">
                      {wt.topic}
                    </span>
                    <span
                      className={`font-mono font-semibold tabular-nums shrink-0 ${
                        wt.average_accuracy < 60
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {wt.average_accuracy}%
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        wt.average_accuracy < 60 ? 'bg-red-500' : 'bg-amber-500'
                      }`}
                      style={{ width: `${wt.average_accuracy}%` }}
                    />
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {wt.exam_type} · {wt.attempts} attempt{wt.attempts > 1 ? 's' : ''}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Filters + Attempts Table */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter by quiz topic..."
              aria-label="Filter attempts by topic"
              className="w-full pl-9 pr-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
            />
          </div>

          <div className="flex items-center gap-2">
            <select
              value={examFilter}
              onChange={(e) => setExamFilter(e.target.value as 'All' | ExamType)}
              aria-label="Filter by exam type"
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-700 dark:text-slate-200"
            >
              {EXAM_FILTERS.map((ef) => (
                <option key={ef} value={ef}>
                  {ef === 'All' ? 'All Exams' : ef}
                </option>
              ))}
            </select>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'date' | 'score')}
              aria-label="Sort attempts"
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-700 dark:text-slate-200"
            >
              <option value="date">Newest First</option>
              <option value="score">Highest Accuracy</option>
            </select>
          </div>
        </div>

        {filteredAttempts.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-slate-600 dark:text-slate-300">
              {attempts.length === 0
                ? 'You have not completed any mock tests yet.'
                : 'No attempts match your current filters.'}
            </p>
            <button
              type="button"
              onClick={() => onNavigate('/create')}
              className="px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-medium"
            >
              Create Your First Quiz
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-5">Quiz Topic</th>
                  <th className="py-3 px-4">Exam</th>
                  <th className="py-3 px-4 text-right">Score</th>
                  <th className="py-3 px-4 text-right">Accuracy</th>
                  <th className="py-3 px-4 text-right">Date</th>
                  <th className="py-3 px-5 text-right">Report</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {filteredAttempts.map((att) => (
                  <tr key={att.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                    <td className="py-3.5 px-5 font-medium text-slate-900 dark:text-white max-w-xs truncate">
                      {att.quiz_topic}
                    </td>
                    <td className="py-3.5 px-4 text-slate-600 dark:text-slate-300">{att.exam_type}</td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-900 dark:text-white">
                      {att.score} / {att.max_score}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums font-medium text-blue-600 dark:text-blue-400">
                      {att.percentage}%
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {new Date(att.submitted_at).toLocaleDateString()}
                    </td>
                    <td className="py-3.5 px-5 text-right">
                      <button
                        type="button"
                        onClick={() => onNavigate(`/results/${att.id}`)}
                        className="text-sm font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
                      >
                        View Results
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
