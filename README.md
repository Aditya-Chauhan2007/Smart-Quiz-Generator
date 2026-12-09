# Smart Quiz Generator

An exam-preparation and mock-test web application built for students preparing for competitive exams (**UPSC, SSC, JEE, NEET, Banking, GATE**) and peer tutors who create practice quizzes from study notes.

## Features
- **Create Quiz**: Paste study notes (200–15,000 characters), configure exam type, question count (`5 / 10 / 15 / 20`), difficulty, optional countdown timer, and negative marking (`+1 / -0.25`).
- **Question Review**: Edit question stems, options A–D, correct answers, and explanations; regenerate individual questions; add manual questions; save drafts; or publish & share via link.
- **Mock Test Mode**: Sticky header with countdown timer and progress bar, keyboard shortcuts (`1–4`, `N`, `P`, `M`), question palette sidebar, mark-for-review, bookmarking, confirmation modal, and auto-submit on timeout.
- **Results & Mistake Tutor**: Persisted score card, donut breakdown chart, expandable `"Why you got this wrong"` AI analysis with a one-line memory tip, retry-wrong-only mode, and 1-click PDF report export.
- **History & Revision List**: Accuracy trend line chart, study streak counter, weak-topics breakdown, attempt filters, and a dedicated Revision List for bookmarked questions.

## Setup & Running Locally

### 1. Install Dependencies
```bash
npm install
```

### 2. Environment Variables
Copy `.env.example` or configure the following variables in your environment / Secrets panel:
- `GEMINI_API_KEY`: Google Gemini API key used strictly on the Node.js server (`server/ai.ts`) to generate quizzes and mistake explanations.
- `PORT`: Server port (defaults to `3000`).
- `DATABASE_PATH` *(optional)*: SQLite file path (defaults to `./data/smart_quiz.db`).
- `SESSION_SECRET` *(optional)*: HMAC secret for signing session tokens (defaults to a process-generated 32-byte random secret if unset).

### 3. Seed Sample Data
Populate 2 sample published quizzes (5 questions each), 1 completed attempt, 1 bookmarked question, and 2 demo accounts:
```bash
npm run seed
```
Demo accounts created by the seed script:
- **Student**: `student@smartquiz.edu` / `StudentPrep2026!`
- **Peer Tutor**: `tutor@smartquiz.edu` / `TutorPrep2026!`

### 4. Start Development or Production Server
```bash
# Development (Express + Vite middleware on port 3000)
npm run dev

# Production build & start
npm run build
npm start
```

### 5. Run Automated Tests
```bash
npm test
```

## Database Schema & Storage
All quizzes, questions, attempts, answers, and bookmarks are stored in **SQLite** (`better-sqlite3`, WAL mode, foreign keys enforced):
- `users(id, name, email, password_hash, role, created_at)`
- `quizzes(id, owner_id, topic, exam_type, source_text, difficulty, time_limit_minutes, negative_marking, status, created_at, updated_at)`
- `questions(id, quiz_id, position, stem, options_json, correct_index, explanation)`
- `attempts(id, quiz_id, user_id, score, max_score, correct_count, wrong_count, skipped_count, negative_marking, total, time_taken_seconds, question_ids_json, started_at, submitted_at)`
- `answers(id, attempt_id, question_id, selected_index)`
- `bookmarks(user_id, question_id, created_at)`

## Permissions & Security Model
- **Authentication**: Passwords are salted and hashed with `crypto.scryptSync`. Authenticated sessions use HMAC-SHA256 tokens stored in `HttpOnly` cookies (or `Authorization: Bearer` headers).
- **Quizzes**: Only the `owner_id` can read private `draft` quizzes, edit (`PUT`), publish (`POST /publish`), or delete (`DELETE`) any quiz. Signed-in users with a share link (`/quiz/:id`) can read and take `published` quizzes, but answer keys (`correct_index`, `explanation`) and `source_text` are withheld until after attempt submission.
- **Server-Side Scoring**: `POST /api/attempts/:id/submit` ignores any client-provided score and computes `score`, `correct_count`, `wrong_count`, and `skipped_count` directly from the database.
- **Prompt-Injection Defense & Rate Limiting**: User notes are delimited inside `<source_notes>` tags and treated strictly as data; AI generation is rate-limited to 10 requests per user per hour.

## AI Mode (Real Gemini API vs. Mock Fallback)
- **Real AI**: When `GEMINI_API_KEY` is configured, `POST /api/generate-quiz`, `POST /api/regenerate-question`, and `POST /api/explain-mistake` make real server-side calls to **`gemini-4-hydrogen`** via `@google/genai` with strict JSON schema validation and automatic 1-time retry on invalid JSON output.
- **Mock AI Fallback**: If `GEMINI_API_KEY` is missing or unset (or if the user selects Demo Mode after an API error), the app transparently switches to deterministic note-grounded mock generation and displays the banner: **"Demo mode: sample questions (mock AI)"**.
