import type {
  AnalyticsData,
  AttemptDetail,
  AttemptSummary,
  BookmarkItem,
  Difficulty,
  ExamType,
  MistakeExplanation,
  PublicQuestion,
  Question,
  Quiz,
  User,
  UserRole,
} from '../types/quiz';

let memoryToken: string | null = null;

export function setMemoryAuthToken(token: string | null): void {
  memoryToken = token;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'SmartQuizGenerator',
    ...(init.headers as Record<string, string> | undefined),
  };

  if (init.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (memoryToken) {
    headers['Authorization'] = `Bearer ${memoryToken}`;
  }

  const res = await fetch(path, {
    ...init,
    credentials: 'include',
    headers,
  });

  const text = await res.text();
  let data: Record<string, unknown> = {};
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      data = { error: text };
    }
  }

  if (!res.ok) {
    const msg = typeof data.error === 'string' ? data.error : `Request failed (${res.status})`;
    throw new ApiError(msg, res.status);
  }

  return data as T;
}

export const api = {
  // Auth
  getMe: () => apiFetch<{ user: User | null }>('/api/auth/me'),

  login: async (email: string, password: string) => {
    const data = await apiFetch<{ user: User; token: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setMemoryAuthToken(data.token);
    return data;
  },

  register: async (name: string, email: string, password: string, role: UserRole) => {
    const data = await apiFetch<{ user: User; token: string }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name, email, password, role }),
    });
    setMemoryAuthToken(data.token);
    return data;
  },

  demoLogin: async (role: UserRole) => {
    const data = await apiFetch<{ user: User; token: string }>('/api/auth/demo', {
      method: 'POST',
      body: JSON.stringify({ role }),
    });
    setMemoryAuthToken(data.token);
    return data;
  },

  logout: async () => {
    await apiFetch<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
    setMemoryAuthToken(null);
  },

  // AI
  generateQuiz: (payload: {
    topic: string;
    notes: string;
    count: number;
    difficulty: Difficulty;
    exam_type: ExamType;
    force_mock?: boolean;
  }) =>
    apiFetch<{
      questions: Array<Omit<Question, 'id' | 'position'>>;
      isMock: boolean;
      warning?: string;
    }>('/api/generate-quiz', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  regenerateQuestion: (payload: {
    topic: string;
    notes: string;
    difficulty: Difficulty;
    exam_type: ExamType;
    existingStem?: string;
  }) =>
    apiFetch<{
      question: Omit<Question, 'id' | 'position'>;
      isMock: boolean;
      warning?: string;
    }>('/api/regenerate-question', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  explainMistake: (payload: {
    question_id?: string;
    question?: string;
    options?: string[];
    selected_index: number | null;
    correct_index?: number;
    notes?: string;
  }) =>
    apiFetch<MistakeExplanation>('/api/explain-mistake', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Quizzes
  listQuizzes: (status?: 'draft' | 'published') =>
    apiFetch<{ quizzes: Quiz[] }>(`/api/quizzes${status ? `?status=${status}` : ''}`),

  getQuiz: (id: string) => apiFetch<{ quiz: Quiz }>(`/api/quizzes/${encodeURIComponent(id)}`),

  createQuizDraft: (payload: {
    topic: string;
    exam_type: ExamType;
    source_text: string;
    difficulty: Difficulty;
    time_limit_minutes: number | null;
    negative_marking: boolean;
    questions: Array<{
      stem: string;
      options: [string, string, string, string];
      correct_index: number;
      explanation: string;
    }>;
  }) =>
    apiFetch<{ quiz: Quiz }>('/api/quizzes', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateQuiz: (
    id: string,
    payload: {
      topic?: string;
      exam_type?: ExamType;
      difficulty?: Difficulty;
      time_limit_minutes?: number | null;
      negative_marking?: boolean;
      questions?: Array<{
        id?: string;
        stem: string;
        options: [string, string, string, string];
        correct_index: number;
        explanation: string;
      }>;
    }
  ) =>
    apiFetch<{ quiz: Quiz }>(`/api/quizzes/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  publishQuiz: (id: string) =>
    apiFetch<{ ok: boolean; status: 'published' }>(`/api/quizzes/${encodeURIComponent(id)}/publish`, {
      method: 'POST',
    }),

  deleteQuiz: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/quizzes/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Attempts
  startAttempt: (payload: { quiz_id: string; question_ids?: string[]; negative_marking?: boolean }) =>
    apiFetch<{
      attempt: {
        id: string;
        quiz_id: string;
        topic: string;
        exam_type: ExamType;
        difficulty: Difficulty;
        time_limit_minutes: number | null;
        negative_marking: boolean;
        total: number;
        started_at: string;
      };
      questions: PublicQuestion[];
    }>('/api/attempts', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  submitAttempt: (
    attemptId: string,
    payload: {
      answers: Array<{ question_id: string; selected_index: number | null }>;
      time_taken_seconds: number;
      negative_marking?: boolean;
    }
  ) =>
    apiFetch<{ attempt: AttemptDetail }>(`/api/attempts/${encodeURIComponent(attemptId)}/submit`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  listAttempts: () => apiFetch<{ attempts: AttemptSummary[] }>('/api/attempts'),

  getAttemptDetail: (id: string) =>
    apiFetch<{ attempt: AttemptDetail }>(`/api/attempts/${encodeURIComponent(id)}`),

  // Analytics
  getAnalytics: () => apiFetch<AnalyticsData>('/api/analytics'),

  // Bookmarks
  listBookmarks: () => apiFetch<{ bookmarks: BookmarkItem[] }>('/api/bookmarks'),

  addBookmark: (question_id: string) =>
    apiFetch<{ ok: boolean }>('/api/bookmarks', {
      method: 'POST',
      body: JSON.stringify({ question_id }),
    }),

  removeBookmark: (questionId: string) =>
    apiFetch<{ ok: boolean }>(`/api/bookmarks/${encodeURIComponent(questionId)}`, {
      method: 'DELETE',
    }),
};
