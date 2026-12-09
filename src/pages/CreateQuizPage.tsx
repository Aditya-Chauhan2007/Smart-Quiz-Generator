import React, { useState } from 'react';
import { AlertCircle, Loader2, RefreshCw } from 'lucide-react';
import { api } from '../lib/api';
import type { Difficulty, ExamType, Quiz, User } from '../types/quiz';

interface CreateQuizPageProps {
  user: User | null;
  onRequireAuth: () => void;
  onQuizCreated: (quiz: Quiz, aiNotice?: string) => void;
  onNavigate: (path: string) => void;
}

const EXAM_TYPES: ExamType[] = ['UPSC', 'SSC', 'JEE', 'NEET', 'Banking', 'GATE', 'Other'];
const QUESTION_COUNTS = [5, 10, 15, 20] as const;
const DIFFICULTIES: Difficulty[] = ['Easy', 'Medium', 'Hard', 'Mixed'];

const SAMPLE_UPSC_NOTES = `The Parliamentary System of Government in India is modeled largely on the British Westminster system. Under Article 74 of the Constitution, there shall be a Council of Ministers with the Prime Minister at the head to aid and advise the President, who shall act in accordance with such advice. The 42nd Constitutional Amendment Act of 1976 made the President bound by the advice of the Council of Ministers, while the 44th Amendment Act of 1978 empowered the President to require the Council of Ministers to reconsider such advice once. Under Article 75, the Council of Ministers is collectively responsible to the Lok Sabha (House of the People), meaning a vote of no-confidence passed in the Lok Sabha requires the entire ministry to resign. Individual responsibility under Article 75 means ministers hold office during the pleasure of the President. Unlike the British Parliament, the Indian Parliament is not a sovereign body because its legislative authority is limited by a written Constitution, a federal division of powers under the Seventh Schedule, Fundamental Rights in Part III, and the power of judicial review exercised by the Supreme Court and High Courts.`;

export const CreateQuizPage: React.FC<CreateQuizPageProps> = ({
  user,
  onRequireAuth,
  onQuizCreated,
  onNavigate,
}) => {
  const [topic, setTopic] = useState('');
  const [examType, setExamType] = useState<ExamType>('UPSC');
  const [notes, setNotes] = useState('');
  const [count, setCount] = useState<number>(5);
  const [difficulty, setDifficulty] = useState<Difficulty>('Mixed');
  const [timerMinutes, setTimerMinutes] = useState<string>('10');
  const [negativeMarking, setNegativeMarking] = useState<boolean>(true);

  const [topicError, setTopicError] = useState<string | null>(null);
  const [notesError, setNotesError] = useState<string | null>(null);
  const [submitBannerError, setSubmitBannerError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const trimmedNotes = notes.trim();
  const charCount = notes.length;

  const validateForm = (): boolean => {
    let valid = true;
    if (!topic.trim()) {
      setTopicError('Please enter a topic for your mock test.');
      valid = false;
    } else {
      setTopicError(null);
    }

    if (!trimmedNotes) {
      setNotesError('Please paste your notes to generate a quiz.');
      valid = false;
    } else if (trimmedNotes.length < 200) {
      setNotesError(`Notes must be at least 200 characters (currently ${trimmedNotes.length}).`);
      valid = false;
    } else if (trimmedNotes.length > 15000) {
      setNotesError(`Notes must not exceed 15,000 characters (currently ${trimmedNotes.length}).`);
      valid = false;
    } else {
      setNotesError(null);
    }

    return valid;
  };

  const runGeneration = async (forceMock = false) => {
    setSubmitBannerError(null);
    if (!validateForm()) return;

    if (!user) {
      onRequireAuth();
      return;
    }

    setLoading(true);
    try {
      const generated = await api.generateQuiz({
        topic: topic.trim(),
        notes: trimmedNotes,
        count,
        difficulty,
        exam_type: examType,
        force_mock: forceMock,
      });

      const parsedTimer =
        timerMinutes.trim() === '' ? null : Math.max(1, Math.min(180, Number(timerMinutes)));

      const { quiz } = await api.createQuizDraft({
        topic: topic.trim(),
        exam_type: examType,
        source_text: trimmedNotes,
        difficulty,
        time_limit_minutes: Number.isFinite(parsedTimer) ? parsedTimer : null,
        negative_marking: negativeMarking,
        questions: generated.questions.map((q) => ({
          stem: q.stem,
          options: q.options,
          correct_index: q.correct_index,
          explanation: q.explanation,
        })),
      });

      onQuizCreated(quiz, generated.isMock ? generated.warning : undefined);
    } catch (err) {
      setSubmitBannerError(
        err instanceof Error ? err.message : 'Quiz generation failed. Please try again.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runGeneration(false);
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <h1 className="text-2xl sm:text-3xl font-display font-bold text-slate-900 dark:text-white tracking-tight text-balance">
            Generate a Mock Test from Study Notes
          </h1>
          <p className="text-base text-slate-600 dark:text-slate-300 max-w-2xl">
            Paste your revision notes below to generate exam-aligned multiple-choice questions you can edit, time, and review.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('/quizzes')}
          className="text-sm font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          Browse My Quizzes
        </button>
      </div>

      {submitBannerError && (
        <div
          role="alert"
          className="rounded-2xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-3 text-sm text-red-800 dark:text-red-200">
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
            <span>{submitBannerError}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void runGeneration(false)}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-600 text-white text-xs font-medium hover:bg-red-700"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Retry
            </button>
            <button
              type="button"
              onClick={() => void runGeneration(true)}
              disabled={loading}
              className="px-3.5 py-2 rounded-lg border border-red-300 dark:border-red-800 text-xs font-medium text-red-800 dark:text-red-200 hover:bg-red-100 dark:hover:bg-red-900/40"
            >
              Use Demo Mode
            </button>
          </div>
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        noValidate
        className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 sm:p-8 space-y-6"
      >
        {/* Row 1: Topic + Exam Type */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <div className="md:col-span-2">
            <label htmlFor="quiz-topic" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
              Topic title
            </label>
            <input
              id="quiz-topic"
              type="text"
              value={topic}
              onChange={(e) => {
                setTopic(e.target.value);
                if (topicError && e.target.value.trim()) setTopicError(null);
              }}
              placeholder="e.g. Indian Polity: Parliamentary System & Articles 74–75"
              aria-invalid={Boolean(topicError)}
              aria-describedby={topicError ? 'topic-error' : undefined}
              className={`w-full px-4 py-3 rounded-xl border bg-white dark:bg-slate-950 text-slate-900 dark:text-white text-base focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                topicError
                  ? 'border-red-500 dark:border-red-500'
                  : 'border-slate-300 dark:border-slate-700'
              }`}
            />
            {topicError && (
              <p id="topic-error" role="alert" className="mt-1.5 text-sm text-red-600 dark:text-red-400">
                {topicError}
              </p>
            )}
          </div>

          <div>
            <label htmlFor="exam-type" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
              Exam type
            </label>
            <select
              id="exam-type"
              value={examType}
              onChange={(e) => setExamType(e.target.value as ExamType)}
              className="w-full px-4 py-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white text-base focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              {EXAM_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Row 2: Notes textarea + live character counter */}
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
            <label htmlFor="study-notes" className="block text-sm font-medium text-slate-800 dark:text-slate-200">
              Study notes (200 – 15,000 characters)
            </label>
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={() => {
                  if (!topic.trim()) setTopic('Parliamentary System of Government');
                  setExamType('UPSC');
                  setNotes(SAMPLE_UPSC_NOTES);
                  setTopicError(null);
                  setNotesError(null);
                }}
                className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
              >
                Load sample UPSC notes
              </button>
              <span
                className={`text-xs font-mono tabular-nums ${
                  charCount > 15000 || (charCount > 0 && trimmedNotes.length < 200)
                    ? 'text-red-600 dark:text-red-400 font-medium'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {charCount.toLocaleString()} / 15,000 chars
              </span>
            </div>
          </div>

          <textarea
            id="study-notes"
            rows={8}
            value={notes}
            onChange={(e) => {
              setNotes(e.target.value);
              if (notesError) {
                const t = e.target.value.trim();
                if (t.length >= 200 && t.length <= 15000) setNotesError(null);
              }
            }}
            placeholder="Paste textbook summaries, lecture notes, or NCERT highlights here. Questions will be generated strictly from this text..."
            aria-invalid={Boolean(notesError)}
            aria-describedby={notesError ? 'notes-error' : undefined}
            className={`w-full px-4 py-3.5 rounded-xl border bg-white dark:bg-slate-950 text-slate-900 dark:text-white text-base leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-600 ${
              notesError
                ? 'border-red-500 dark:border-red-500'
                : 'border-slate-300 dark:border-slate-700'
            }`}
          />
          {notesError && (
            <p id="notes-error" role="alert" className="mt-1.5 text-sm text-red-600 dark:text-red-400">
              {notesError}
            </p>
          )}
        </div>

        {/* Row 3: Count, Difficulty, Timer */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div>
            <span className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-2">
              Number of questions
            </span>
            <div className="grid grid-cols-4 gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
              {QUESTION_COUNTS.map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setCount(n)}
                  className={`py-2 text-sm font-medium rounded-lg tabular-nums transition-colors ${
                    count === n
                      ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-2">
              Difficulty level
            </span>
            <div className="grid grid-cols-4 gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
              {DIFFICULTIES.map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setDifficulty(lvl)}
                  className={`py-2 px-1 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                    difficulty === lvl
                      ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {lvl}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label htmlFor="quiz-timer" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-2">
              Timer (minutes, optional)
            </label>
            <input
              id="quiz-timer"
              type="number"
              min={1}
              max={180}
              value={timerMinutes}
              onChange={(e) => setTimerMinutes(e.target.value)}
              placeholder="Untimed if blank"
              className="w-full px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white text-base tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
        </div>

        {/* Row 4: Negative Marking Toggle & Submit */}
        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <label className="inline-flex items-center gap-3 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={negativeMarking}
              onChange={(e) => setNegativeMarking(e.target.checked)}
              className="w-5 h-5 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
            />
            <span className="text-sm text-slate-700 dark:text-slate-200">
              Enable negative marking (<span className="font-mono tabular-nums">+1</span> correct,{' '}
              <span className="font-mono tabular-nums">-0.25</span> wrong)
            </span>
          </label>

          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-medium text-base transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
          >
            {loading && <Loader2 className="w-4 h-4 animate-spin" />}
            {loading ? 'Generating Quiz...' : 'Generate Quiz'}
          </button>
        </div>
      </form>
    </div>
  );
};
