import React from 'react';
import ReactDOM from 'react-dom/client';
import { RouterProvider } from 'react-router-dom';

import '@/styles/fonts.css';
import '@/styles/globals.css';
import '@/styles/motion.css';
import '@/styles/mobile-sheets.css';

import { ContainerProvider, warmSavedWorkspace } from '@/infrastructure/di/container';
import { ThemeProvider } from '@/presentation/components/theme/ThemeProvider';
import { MotionProvider } from '@/presentation/components/motion/MotionProvider';
import { AuthProvider } from '@/presentation/auth/AuthProvider';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ConfirmProvider } from '@/components/ui/confirm-dialog';
import { ErrorBoundary } from '@/presentation/components/ErrorBoundary';
import { router } from '@/presentation/app/routes';
import { trackInputModality } from '@/lib/inputModality';
import { warmSheetViewport } from '@/components/ui/mobile-sheet';
import { registerServiceWorker } from '@/lib/serviceWorker';
import { OfflineBanner } from '@/presentation/components/pwa/OfflineBanner';
import { HumanCheckDialog } from '@/presentation/components/security/HumanCheckDialog';

// Маркер версии в консоль: `ProjectsFlow build <sha>` — быстрый способ проверить,
// какую сборку реально выполняет вкладка (диагностика «у меня старое поведение»).
console.info(`ProjectsFlow build ${__PF_BUILD__}`);

// Hydrate cached device reads before React mounts WorkspaceShell, eliminating the cold-start peek() race.
warmSavedWorkspace();

// Указатель/клавиатура — от этого зависит, показывать ли фокус-кольцо (см. globals.css).
trackInputModality();

// Размер видимой области для нижних листов — заранее, в простое: даже первое открытие листа
// (задачи на телефоне) обходится без принудительной раскладки всей страницы.
warmSheetViewport();

// Service worker (public/sw.js): push notifications and offline start. Production builds only:
// in development it would get in the way of Vite serving fresh modules.
if (import.meta.env.PROD) registerServiceWorker();

const root = document.getElementById('root');
if (!root) throw new Error('#root element not found in index.html');

function BootReady(): null {
  React.useEffect(() => {
    window.dispatchEvent(new Event('pf:app-ready'));
  }, []);
  return null;
}

ReactDOM.createRoot(root).render(
  <React.StrictMode>
    <ErrorBoundary>
      <ContainerProvider>
        <ThemeProvider defaultTheme="system" storageKey="pf-theme">
          <MotionProvider storageKey="pf-motion">
            <AuthProvider>
              {/* Глобальный TooltipProvider: Radix-Tooltip требует провайдер-предка. Раньше он
                  был раскидан по компонентам (AppShell/Sidebar/страницы), и любой <Tooltip> вне
                  них падал «Tooltip must be used within TooltipProvider» (напр. в lazy-чанках/
                  диалогах). Один провайдер на корень покрывает всё; локальные вложенные — их
                  настройки перекрывают этот дефолт для своих поддеревьев. */}
              <TooltipProvider delayDuration={550} skipDelayDuration={120}>
                <ConfirmProvider>
                  <RouterProvider router={router} />
                </ConfirmProvider>
                <OfflineBanner />
                <HumanCheckDialog />
                <Toaster />
                <BootReady />
              </TooltipProvider>
            </AuthProvider>
          </MotionProvider>
        </ThemeProvider>
      </ContainerProvider>
    </ErrorBoundary>
  </React.StrictMode>,
);
