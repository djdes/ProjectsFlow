import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { notificationTaskTarget } from '@/lib/notificationTaskTarget';
import { toast } from '@/components/ui/sonner';
import { HttpError } from '@/lib/HttpError';
import { actionErrorMessage } from '@/lib/actionFeedback';
import type { Notification } from '@/domain/notifications/Notification';
import { useContainer } from '@/infrastructure/di/container';
import { useUnreadNotificationsCount } from '@/presentation/hooks/useUnreadNotificationsCount';
import { NOTIFICATIONS_CHANGED_EVENT } from '@/presentation/hooks/useNotificationStream';
import { OPEN_CHAT_EVENT } from '@/presentation/chat/openChatEvent';

// expired — отвечать не на что: запрос, приглашение или проект уже удалены.
export type NotificationActionUiState = 'busy' | 'accepted' | 'declined' | 'resolved' | 'expired';

// Ответ сервера «этого больше нет / уже решено» — не ошибка пользователя, а устаревшая кнопка.
function isSettledError(e: unknown): e is HttpError {
  return e instanceof HttpError && (e.status === 404 || e.status === 409 || e.status === 410);
}

export type NotificationActions = {
  readonly actionUi: Record<string, NotificationActionUiState>;
  readonly markRead: (n: Notification) => Promise<void>;
  readonly handleClick: (n: Notification) => void;
  readonly handleResolveJoin: (n: Notification, accept: boolean) => void;
};

// Действия над уведомлением (отметить прочитанным, принять/отклонить join-request, навигация
// по клику; приглашения принимаются только по ссылке из письма). Извлечено из NotificationsPage для
// переиспользования в ленте «Все»/«Требуется действие». opts.patchItem — оптимистичный
// апдейт строки в списке вызывающего; opts.onChanged — сигнал «список изменился» (для
// рефетча ленты).
export function useNotificationActions(opts?: {
  patchItem?: (id: string, patch: Partial<Notification>) => void;
  onChanged?: () => void;
}): NotificationActions {
  const { notificationRepository, projectRepository } = useContainer();
  const navigate = useNavigate();
  const { refresh: refreshBadge } = useUnreadNotificationsCount();
  const [actionUi, setActionUi] = useState<Record<string, NotificationActionUiState>>({});

  const markRead = async (n: Notification): Promise<void> => {
    if (n.readAt !== null) return;
    try {
      await notificationRepository.markRead(n.id);
      opts?.patchItem?.(n.id, { readAt: new Date() });
      window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED_EVENT));
      refreshBadge();
      opts?.onChanged?.();
    } catch (e) {
      toast.error(actionErrorMessage(e, 'Не удалось отметить уведомление прочитанным'));
    }
  };

  const handleClick = (n: Notification): void => {
    void (async () => {
      await markRead(n);
      // Задача уехала в корзину — переход вёл бы в 404. Уведомление остаётся в списке как
      // лог-запись, просто гасим его и объясняем почему нет перехода.
      if (n.taskDeleted) {
        toast.info('Задача удалена — открывать нечего');
        return;
      }
      const p = n.payload;
      // Дип-линк к задаче + конкретному комментарию (KanbanBoard ловит ?task=, TaskDrawer — #comment-).
      if (p.type === 'task_changed') {
        const target = notificationTaskTarget(p);
        if (target) navigate(target);
        else toast.info(p.action === 'deleted' ? 'Задача удалена' : 'Доступ к задаче изменился');
      }
      else if (p.type === 'task_approval_requested') navigate(`/projects/${p.projectId}/tasks/${p.taskId}`);
      else if (p.type === 'comment_mention') {
        const target = notificationTaskTarget(p);
        if (target) navigate(target);
      }
      else if (p.type === 'join_request') navigate(`/projects/${p.projectId}`);
      else if (p.type === 'task_assignee_changed')
        navigate(p.isInbox ? '/inbox' : `/projects/${p.projectId}`);
      else if (p.type === 'task_delegation' || p.type === 'task_delegation_resolved') navigate('/inbox');
      else if (p.type === 'task_assigned_to_project') navigate(`/projects/${p.projectId}`);
      else if (p.type === 'server_alert') navigate(`/projects/${p.projectId}/monitoring`);
      else if (p.type === 'daily_digest') navigate(`/projects/${p.projectId}`);
      else if (p.type === 'support_ticket') navigate('/admin?tab=support');
      else if (p.type === 'telegram_group_member_added') navigate(`/workspaces/${p.workspaceId}/settings`);
      else if (p.type === 'chat_mention') {
        // Переключаем сайдбар на чат (rail + вкладка панели); localStorage — чтобы выбор пережил
        // remount, событие — чтобы сработало на уже смонтированных Sidebar/CommunicationPanel.
        try {
          localStorage.setItem('pf_sidebar_rail', 'chat');
          localStorage.setItem('pf_comm_tab', 'chat');
        } catch {
          /* ignore */
        }
        window.dispatchEvent(new Event(OPEN_CHAT_EVENT));
      }
      // project_invite / workspace_invite: accepted only through the emailed link.
    })();
  };

  const handleResolveJoin = (n: Notification, accept: boolean): void => {
    if (n.payload.type !== 'join_request' || actionUi[n.id]) return;
    const { joinRequestId } = n.payload;
    setActionUi((s) => ({ ...s, [n.id]: 'busy' }));
    void (async () => {
      try {
        await projectRepository.resolveJoinRequest(joinRequestId, accept);
        setActionUi((s) => ({ ...s, [n.id]: accept ? 'accepted' : 'declined' }));
        await markRead(n);
        toast.success(accept ? 'Доступ предоставлен' : 'Запрос отклонён');
      } catch (e) {
        if (isSettledError(e)) {
          setActionUi((s) => ({ ...s, [n.id]: 'expired' }));
          await markRead(n);
          toast.info('Запрос больше не актуален: проект или сам запрос уже удалены');
          return;
        }
        setActionUi((s) => {
          const next = { ...s };
          delete next[n.id];
          return next;
        });
        toast.error(actionErrorMessage(e, 'Не удалось ответить на запрос доступа'));
      }
    })();
  };

  return {
    actionUi,
    markRead,
    handleClick,
    handleResolveJoin,
  };
}
