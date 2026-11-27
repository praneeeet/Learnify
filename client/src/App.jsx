import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import AppLayout from './components/layout/AppLayout';
import ProtectedRoute, { FullScreenLoader } from './components/ProtectedRoute';
import ErrorBoundary from './components/ErrorBoundary';

const LoginPage = lazy(() => import('./pages/LoginPage'));
const OnboardingPage = lazy(() => import('./pages/OnboardingPage'));
const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const PlannerPage = lazy(() => import('./pages/PlannerPage'));
const MaterialsPage = lazy(() => import('./pages/MaterialsPage'));
const ReaderPage = lazy(() => import('./pages/ReaderPage'));
const NotesPage = lazy(() => import('./pages/NotesPage'));
const ChatPage = lazy(() => import('./pages/ChatPage'));
const PracticePage = lazy(() => import('./pages/PracticePage'));
const GapsPage = lazy(() => import('./pages/GapsPage'));
const GraphPage = lazy(() => import('./pages/GraphPage'));
const PastPapersPage = lazy(() => import('./pages/PastPapersPage'));
const AnalyticsPage = lazy(() => import('./pages/AnalyticsPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'));

export default function App() {
  return (
    <BrowserRouter>
      <ErrorBoundary fullScreen>
        <Suspense fallback={<FullScreenLoader />}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />

            <Route element={<ProtectedRoute />}>
              <Route path="/onboarding" element={<OnboardingPage />} />

              {/* AppLayout renders the sidebar/topbar and an <Outlet> wrapped in its own ErrorBoundary + Suspense */}
              <Route element={<AppLayout />}>
                <Route path="/" element={<Navigate to="/dashboard" replace />} />
                <Route path="/dashboard" element={<DashboardPage />} />
                <Route path="/planner" element={<PlannerPage />} />
                <Route path="/materials" element={<MaterialsPage />} />
                <Route path="/materials/:id" element={<ReaderPage />} />
                <Route path="/notes" element={<NotesPage />} />
                <Route path="/chat" element={<ChatPage />} />
                <Route path="/practice" element={<PracticePage />} />
                <Route path="/gaps" element={<GapsPage />} />
                <Route path="/graph" element={<GraphPage />} />
                <Route path="/past-papers" element={<PastPapersPage />} />
                <Route path="/analytics" element={<AnalyticsPage />} />
                <Route path="/settings" element={<SettingsPage />} />
                <Route path="*" element={<NotFoundPage />} />
              </Route>
            </Route>
          </Routes>
        </Suspense>
      </ErrorBoundary>
    </BrowserRouter>
  );
}
