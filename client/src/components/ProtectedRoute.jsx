import React from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Loader2 } from 'lucide-react';

// Pages a signed-in user may open before finishing onboarding
const ONBOARDING_EXEMPT = ['/onboarding', '/settings'];

export function FullScreenLoader({ label = 'Loading Learnify…' }) {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-[#F4F6FB] dark:bg-slate-950" role="status">
      <div className="w-12 h-12 rounded-2xl bg-[#3555F5] flex items-center justify-center text-white font-extrabold text-2xl shadow-md" aria-hidden>
        L
      </div>
      <div className="flex items-center gap-2 text-sm font-medium text-slate-500 dark:text-slate-400">
        <Loader2 className="w-4 h-4 animate-spin text-[#3555F5]" aria-hidden />
        {label}
      </div>
    </div>
  );
}

/**
 * Guards the authenticated part of the app.
 * Waits for the session check, sends signed-out visitors to /login (remembering where they were going in `state.from`)
 * and users who have not finished onboarding to /onboarding.
 */
export default function ProtectedRoute({ children }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) return <FullScreenLoader />;
  if (!user) return <Navigate to="/login" replace state={{ from: location }} />;

  const exempt = ONBOARDING_EXEMPT.some(p => location.pathname === p || location.pathname.startsWith(`${p}/`));
  if (!user.onboarded && !exempt) return <Navigate to="/onboarding" replace />;

  return children ?? <Outlet />;
}
