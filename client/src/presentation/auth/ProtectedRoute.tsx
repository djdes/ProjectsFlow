import { useEffect } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from './AuthProvider';
import { AppShellSkeleton, RouteSkeleton } from '@/presentation/components/loading/LoadingLayouts';
import { Button } from '@/components/ui/button';
import { useOnlineStatus } from '@/presentation/hooks/useOnlineStatus';
import { readOfflineOwner } from '@/lib/offlineHint';
import { preloadShellAndRoute } from '@/presentation/app/pageModules';

type Props = {
  children: React.ReactNode;
};

export function ProtectedRoute({ children }: Props): React.ReactElement | null {
  const { status, retrySession } = useAuth();
  const location = useLocation();
  const online = useOnlineStatus();

  // Returning user with a remembered account hint: start fetching AppShell + target route chunk
  // in parallel with GET /api/auth/me instead of waiting for auth to resolve first.
  useEffect(() => {
    if (status === 'loading' && readOfflineOwner()) {
      preloadShellAndRoute(location.pathname);
    }
  }, [status, location.pathname]);

  if (status === 'loading') {
    return location.pathname === '/device' ? <RouteSkeleton /> : <AppShellSkeleton />;
  }

  if (status === 'anonymous') {
    // Сохраняем полный адрес (путь + query + hash), чтобы дип-линк вида
    // /admin?tab=support вернулся целиком после логина.
    const from = location.pathname + location.search + location.hash;
    return <Navigate to="/login" replace state={{ from }} />;
  }

  if (status === 'unavailable') {
    return (
      <div className="grid min-h-dvh place-items-center bg-background px-6">
        <div role="alert" className="max-w-sm text-center">
          <h1 className="font-serif text-h1 font-semibold leading-tight">
            {online ? 'Не удалось проверить соединение' : 'Нет сети'}
          </h1>
          <p className="mbs-2 text-sm text-muted-foreground">
            {online
              ? 'Проверьте интернет и попробуйте ещё раз. После восстановления сети проверим доступ снова.'
              : 'Приложение открылось из сохранённой версии, но задачи без сети не загрузить. Как только связь появится, проверим доступ снова.'}
          </p>
          <Button size="lg" className="mbs-5" onClick={() => { void retrySession(); }}>Повторить</Button>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
