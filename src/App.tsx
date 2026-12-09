import React, { useCallback, useEffect, useState } from 'react';
import { api } from './lib/api';
import { Navbar, type AppRoute } from './components/Navbar';
import { AuthModal } from './components/AuthModal';
import { CreateQuizPage } from './pages/CreateQuizPage';
import { QuestionReviewPage } from './pages/QuestionReviewPage';
import { TakeQuizPage } from './pages/TakeQuizPage';
import { ResultsPage } from './pages/ResultsPage';
import { HistoryPage } from './pages/HistoryPage';
import { MyQuizzesPage } from './pages/MyQuizzesPage';
import { RevisionListPage } from './pages/RevisionListPage';
import type { Quiz, User } from './types/quiz';

interface ParsedRoute {
  route: AppRoute;
  param?: string;
}

function parsePath(pathname: string): ParsedRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/' || clean === '/create') return { route: 'create' };
  if (clean === '/quizzes') return { route: 'quizzes' };
  if (clean === '/history') return { route: 'history' };
  if (clean === '/revision') return { route: 'revision' };
  if (clean.startsWith('/review/')) return { route: 'review', param: decodeURIComponent(clean.slice(8)) };
  if (clean.startsWith('/quiz/')) return { route: 'take', param: decodeURIComponent(clean.slice(6)) };
  if (clean.startsWith('/results/')) return { route: 'results', param: decodeURIComponent(clean.slice(9)) };
  return { route: 'create' };
}

export default function App() {
  const [pathname, setPathname] = useState<string>(() => window.location.pathname);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('sqg_theme') === 'dark';
    } catch {
      return false;
    }
  });

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const [draftContext, setDraftContext] = useState<{ quiz: Quiz; aiNotice?: string } | null>(null);
  const [retryConfig, setRetryConfig] = useState<{ quizId: string; wrongIds: string[] } | null>(null);

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem('sqg_theme', darkMode ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [darkMode]);

  // Browser back/forward navigation
  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Load current session user on mount
  useEffect(() => {
    let active = true;
    api
      .getMe()
      .then((res) => {
        if (active) setUser(res.user);
      })
      .catch(() => {
        if (active) setUser(null);
      })
      .finally(() => {
        if (active) setAuthReady(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const navigate = useCallback((path: string) => {
    if (path !== window.location.pathname) {
      window.history.pushState({}, '', path);
      setPathname(path);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleLogout = async () => {
    await api.logout();
    setUser(null);
    navigate('/create');
  };

  const parsed = parsePath(pathname);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      <Navbar
        currentRoute={parsed.route}
        onNavigate={navigate}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((d) => !d)}
        user={user}
        onOpenAuth={() => setAuthModalOpen(true)}
        onLogout={() => void handleLogout()}
      />

      {/* Subtle sign-in banner when browsing signed out */}
      {authReady && !user && parsed.route === 'create' && (
        <div className="border-b border-blue-200 dark:border-blue-900/60 bg-blue-50/80 dark:bg-blue-950/30">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 text-sm">
            <span className="text-blue-900 dark:text-blue-200">
              Sign in or try a demo Student / Peer Tutor account to save quizzes, track scores, and view analytics.
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  const res = await api.demoLogin('student');
                  setUser(res.user);
                }}
                className="px-3 py-1 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700"
              >
                Quick Demo Student
              </button>
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="px-3 py-1 rounded-lg border border-blue-300 dark:border-blue-800 text-blue-800 dark:text-blue-200 text-xs font-medium"
              >
                Sign in / Register
              </button>
            </div>
          </div>
        </div>
      )}

      <main className="flex-1">
        {!authReady ? (
          <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12 space-y-4">
            <div className="h-10 w-64 bg-slate-200 dark:bg-slate-800 rounded-xl animate-pulse" />
            <div className="h-80 bg-slate-200 dark:bg-slate-800 rounded-2xl animate-pulse" />
          </div>
        ) : (
          <>
            {parsed.route === 'create' && (
              <CreateQuizPage
                user={user}
                onRequireAuth={() => setAuthModalOpen(true)}
                onQuizCreated={(quiz, aiNotice) => {
                  setDraftContext({ quiz, aiNotice });
                  navigate(`/review/${quiz.id}`);
                }}
                onNavigate={navigate}
              />
            )}

            {parsed.route === 'review' && parsed.param && (
              <QuestionReviewPage
                quizId={parsed.param}
                initialQuiz={draftContext?.quiz}
                aiNotice={draftContext?.aiNotice}
                onNavigate={(path) => {
                  setRetryConfig(null);
                  navigate(path);
                }}
              />
            )}

            {parsed.route === 'take' && parsed.param && (
              <TakeQuizPage
                quizId={parsed.param}
                retryQuestionIds={
                  retryConfig?.quizId === parsed.param ? retryConfig.wrongIds : undefined
                }
                user={user}
                onRequireAuth={() => setAuthModalOpen(true)}
                onSubmitted={(attemptId) => {
                  setRetryConfig(null);
                  navigate(`/results/${attemptId}`);
                }}
                onNavigate={navigate}
              />
            )}

            {parsed.route === 'results' && parsed.param && (
              <ResultsPage
                attemptId={parsed.param}
                onRetakeQuiz={(quizId) => {
                  setRetryConfig(null);
                  navigate(`/quiz/${quizId}`);
                }}
                onRetryWrong={(quizId, wrongIds) => {
                  setRetryConfig({ quizId, wrongIds });
                  navigate(`/quiz/${quizId}`);
                }}
                onNavigate={navigate}
              />
            )}

            {parsed.route === 'quizzes' && (
              <MyQuizzesPage
                user={user}
                onRequireAuth={() => setAuthModalOpen(true)}
                onNavigate={(path) => {
                  setRetryConfig(null);
                  navigate(path);
                }}
              />
            )}

            {parsed.route === 'history' && (
              <HistoryPage
                user={user}
                onRequireAuth={() => setAuthModalOpen(true)}
                onNavigate={navigate}
              />
            )}

            {parsed.route === 'revision' && (
              <RevisionListPage
                user={user}
                onRequireAuth={() => setAuthModalOpen(true)}
                onNavigate={navigate}
              />
            )}
          </>
        )}
      </main>

      <AuthModal
        open={authModalOpen}
        user={user}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={(authedUser) => setUser(authedUser)}
      />
    </div>
  );
}
