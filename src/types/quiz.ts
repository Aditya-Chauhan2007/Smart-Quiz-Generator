export type UserRole = 'student' | 'tutor';

export type ExamType = 'UPSC' | 'SSC' | 'JEE' | 'NEET' | 'Banking' | 'GATE' | 'Other';

export type Difficulty = 'Easy' | 'Medium' | 'Hard' | 'Mixed';

export type QuizStatus = 'draft' | 'published';

export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  created_at: string;
}

export interface Question {
  id: string;
  quiz_id?: string;
  position: number;
  stem: string;
  options: [string, string, string, string];
  correct_index: number;
  explanation: string;
  bookmarked?: boolean;
}

export interface PublicQuestion {
  id: string;
  quiz_id: string;
  position: number;
  stem: string;
  options: [string, string, string, string];
  bookmarked?: boolean;
}

export interface Quiz {
  id: string;
  owner_id: string;
  owner_name?: string;
  topic: string;
  exam_type: ExamType;
  source_text?: string;
  difficulty: Difficulty;
  time_limit_minutes: number | null;
  negative_marking: boolean;
  status: QuizStatus;
  created_at: string;
  updated_at: string;
  question_count?: number;
  questions?: Question[];
}

export interface AttemptSummary {
  id: string;
  quiz_id: string;
  quiz_topic: string;
  exam_type: ExamType;
  difficulty: Difficulty;
  user_id: string;
  score: number;
  max_score: number;
  correct_count: number;
  wrong_count: number;
  skipped_count: number;
  negative_marking: boolean;
  total: number;
  percentage: number;
  time_taken_seconds: number;
  started_at: string;
  submitted_at: string;
}

export interface AttemptResultItem {
  question_id: string;
  position: number;
  stem: string;
  options: [string, string, string, string];
  selected_index: number | null;
  correct_index: number;
  explanation: string;
  is_correct: boolean;
  is_skipped: boolean;
  bookmarked: boolean;
}

export interface AttemptDetail extends AttemptSummary {
  source_text?: string;
  items: AttemptResultItem[];
}

export interface MistakeExplanation {
  why_wrong: string;
  why_right: string;
  memory_tip: string;
  isMock: boolean;
}

export interface AnalyticsData {
  total_attempts: number;
  average_accuracy: number;
  streak_days: number;
  best_score_pct: number;
  trend: Array<{
    attempt_id: string;
    date: string;
    topic: string;
    percentage: number;
  }>;
  weak_topics: Array<{
    topic: string;
    exam_type: ExamType;
    attempts: number;
    average_accuracy: number;
  }>;
}

export interface BookmarkItem {
  question_id: string;
  quiz_id: string;
  quiz_topic: string;
  exam_type: ExamType;
  stem: string;
  options: [string, string, string, string];
  correct_index: number;
  explanation: string;
  created_at: string;
}
