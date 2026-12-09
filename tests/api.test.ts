import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { createDatabase, seedDatabase } from '../server/db.ts';
import { createApp } from '../server/app.ts';
import { resetRateLimitForTest } from '../server/ai.ts';

const VALID_NOTES =
  'The Reserve Bank of India (RBI) was established on April 1, 1935 in accordance with the provisions of the Reserve Bank of India Act, 1934. Originally privately owned, the RBI was nationalized on January 1, 1949. The Monetary Policy Committee (MPC) consists of six members and is tasked with maintaining price stability while keeping in mind the objective of growth. Repo rate is the rate at which the central bank lends short-term money to commercial banks against government securities.';

async function startTestServer(rawModelCall?: (prompt: string, sys: string) => Promise<string>) {
  const db = createDatabase(':memory:');
  seedDatabase(db);
  resetRateLimitForTest();
  const app = createApp(db, { rawModelCall, bypassRateLimit: true });
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;
  return {
    baseUrl,
    db,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => {
          db.close();
          if (err) reject(err);
          else resolve();
        });
      }),
  };
}

async function loginDemo(baseUrl: string, role: 'student' | 'tutor'): Promise<string> {
  const res = await fetch(`${baseUrl}/api/auth/demo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role }),
  });
  assert.equal(res.status, 200);
  const data = (await res.json()) as { token: string };
  return data.token;
}

test('1. Empty notes are rejected with HTTP 400', async () => {
  const srv = await startTestServer();
  try {
    const token = await loginDemo(srv.baseUrl, 'student');
    const res = await fetch(`${srv.baseUrl}/api/generate-quiz`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        topic: 'Monetary Policy',
        notes: '    ',
        count: 5,
        difficulty: 'Medium',
        exam_type: 'Banking',
      }),
    });
    assert.equal(res.status, 400);
    const body = (await res.json()) as { error: string };
    assert.match(body.error, /paste your notes/i);
  } finally {
    await srv.close();
  }
});

test('2. Notes under 200 characters are rejected with HTTP 400', async () => {
  const srv = await startTestServer();
  try {
    const token = await loginDemo(srv.baseUrl, 'student');
    const shortNotes = 'RBI was established in 1935 under the RBI Act, 1934.';
    assert.ok(shortNotes.length < 200);

    const res = await fetch(`${srv.baseUrl}/api/generate-quiz`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        topic: 'RBI Basics',
        notes: shortNotes,
        count: 5,
        difficulty: 'Easy',
        exam_type: 'Banking',
      }),
    });
    assert.equal(res.status, 400);
    const body = (await res.json()) as { error: string };
    assert.match(body.error, /at least 200 characters/i);
  } finally {
    await srv.close();
  }
});

test('3. Valid notes generate the exact requested number of questions', async () => {
  const mockValidQuestions = JSON.stringify([
    {
      stem: 'When was the Reserve Bank of India established?',
      options: ['April 1, 1935', 'January 1, 1949', 'August 15, 1947', 'April 1, 1950'],
      correct_index: 0,
      explanation: 'The RBI was established on April 1, 1935 under the RBI Act, 1934.',
    },
    {
      stem: 'In which year was the Reserve Bank of India nationalized?',
      options: ['1935', '1947', '1949', '1955'],
      correct_index: 2,
      explanation: 'The RBI was nationalized on January 1, 1949.',
    },
    {
      stem: 'How many members are in the Monetary Policy Committee (MPC)?',
      options: ['Four', 'Five', 'Six', 'Eight'],
      correct_index: 2,
      explanation: 'The Monetary Policy Committee consists of six members.',
    },
    {
      stem: 'What is the primary mandate of the Monetary Policy Committee?',
      options: [
        'Printing currency notes only',
        'Maintaining price stability while keeping growth in mind',
        'Regulating stock exchanges',
        'Collecting direct taxes',
      ],
      correct_index: 1,
      explanation: 'The MPC is tasked with maintaining price stability while keeping growth in mind.',
    },
    {
      stem: 'What does the Repo rate represent?',
      options: [
        'Rate at which RBI lends short-term funds to commercial banks',
        'Rate of income tax',
        'Foreign exchange reserve ratio',
        'Long-term agricultural subsidy rate',
      ],
      correct_index: 0,
      explanation: 'Repo rate is the rate at which the central bank lends short-term money to commercial banks.',
    },
  ]);

  const srv = await startTestServer(async () => mockValidQuestions);
  try {
    const token = await loginDemo(srv.baseUrl, 'student');
    const res = await fetch(`${srv.baseUrl}/api/generate-quiz`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        topic: 'RBI & Monetary Policy',
        notes: VALID_NOTES,
        count: 5,
        difficulty: 'Medium',
        exam_type: 'Banking',
      }),
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { questions: Array<{ options: string[]; correct_index: number }> };
    assert.equal(body.questions.length, 5);
    for (const q of body.questions) {
      assert.equal(q.options.length, 4);
      assert.ok(q.correct_index >= 0 && q.correct_index <= 3);
    }
  } finally {
    await srv.close();
  }
});

test('4. Invalid AI JSON triggers one retry then returns a clean HTTP 502 error', async () => {
  let callCount = 0;
  const srv = await startTestServer(async () => {
    callCount++;
    return '{ not valid json at all ]]]';
  });

  try {
    const token = await loginDemo(srv.baseUrl, 'student');
    const res = await fetch(`${srv.baseUrl}/api/generate-quiz`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        topic: 'RBI & Monetary Policy',
        notes: VALID_NOTES,
        count: 5,
        difficulty: 'Medium',
        exam_type: 'Banking',
      }),
    });

    assert.equal(callCount, 2, 'Expected AI generator to attempt initial call + 1 retry');
    assert.equal(res.status, 502);
    const body = (await res.json()) as { error: string };
    assert.match(body.error, /invalid question format after retry/i);
  } finally {
    await srv.close();
  }
});

test('5. Submitting an attempt computes authoritative score on server and persists answers', async () => {
  const srv = await startTestServer();
  try {
    const token = await loginDemo(srv.baseUrl, 'student');

    // Start attempt on seeded quiz_upsc_polity_01 (5 questions; correct indices: 1, 2, 1, 3, 0)
    const startRes = await fetch(`${srv.baseUrl}/api/attempts`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ quiz_id: 'quiz_upsc_polity_01', negative_marking: true }),
    });
    assert.equal(startRes.status, 201);
    const startData = (await startRes.json()) as {
      attempt: { id: string };
      questions: Array<{ id: string }>;
    };

    // Submit 3 correct, 1 wrong, 1 skipped => expected score = 3 - 0.25 = 2.75
    // Also pass a spoofed client score=999 to verify server ignores it.
    const submitRes = await fetch(`${srv.baseUrl}/api/attempts/${startData.attempt.id}/submit`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        score: 999,
        time_taken_seconds: 120,
        negative_marking: true,
        answers: [
          { question_id: 'q_upsc_1', selected_index: 1 }, // correct
          { question_id: 'q_upsc_2', selected_index: 2 }, // correct
          { question_id: 'q_upsc_3', selected_index: 0 }, // wrong (correct is 1)
          { question_id: 'q_upsc_4', selected_index: 3 }, // correct
          { question_id: 'q_upsc_5', selected_index: null }, // skipped
        ],
      }),
    });

    assert.equal(submitRes.status, 200);
    const submitData = (await submitRes.json()) as {
      attempt: {
        id: string;
        score: number;
        correct_count: number;
        wrong_count: number;
        skipped_count: number;
        items: Array<{ question_id: string; selected_index: number | null; is_correct: boolean }>;
      };
    };

    assert.equal(submitData.attempt.score, 2.75);
    assert.equal(submitData.attempt.correct_count, 3);
    assert.equal(submitData.attempt.wrong_count, 1);
    assert.equal(submitData.attempt.skipped_count, 1);
    assert.equal(submitData.attempt.items.length, 5);

    // Reload attempt via GET to verify persistence
    const getRes = await fetch(`${srv.baseUrl}/api/attempts/${startData.attempt.id}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(getRes.status, 200);
    const reloaded = (await getRes.json()) as { attempt: { score: number } };
    assert.equal(reloaded.attempt.score, 2.75);
  } finally {
    await srv.close();
  }
});

test('6. A user cannot read or edit another user private draft quiz', async () => {
  const srv = await startTestServer();
  try {
    const studentToken = await loginDemo(srv.baseUrl, 'student');
    const tutorToken = await loginDemo(srv.baseUrl, 'tutor');

    // Student creates a private draft quiz
    const createRes = await fetch(`${srv.baseUrl}/api/quizzes`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${studentToken}`,
      },
      body: JSON.stringify({
        topic: 'Private Student Notes Quiz',
        exam_type: 'UPSC',
        source_text: VALID_NOTES,
        difficulty: 'Hard',
        time_limit_minutes: 10,
        negative_marking: false,
        questions: [
          {
            stem: 'Sample private question?',
            options: ['A', 'B', 'C', 'D'],
            correct_index: 0,
            explanation: 'Explanation A.',
          },
        ],
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as { quiz: { id: string } };
    const privateQuizId = created.quiz.id;

    // Tutor attempts to read the private draft quiz -> 403
    const readRes = await fetch(`${srv.baseUrl}/api/quizzes/${privateQuizId}`, {
      headers: { Authorization: `Bearer ${tutorToken}` },
    });
    assert.equal(readRes.status, 403);

    // Tutor attempts to edit the private quiz -> 403
    const editRes = await fetch(`${srv.baseUrl}/api/quizzes/${privateQuizId}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tutorToken}`,
      },
      body: JSON.stringify({ topic: 'Tampered Topic' }),
    });
    assert.equal(editRes.status, 403);

    // Tutor attempts to delete the private quiz -> 403
    const delRes = await fetch(`${srv.baseUrl}/api/quizzes/${privateQuizId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tutorToken}` },
    });
    assert.equal(delRes.status, 403);
  } finally {
    await srv.close();
  }
});
