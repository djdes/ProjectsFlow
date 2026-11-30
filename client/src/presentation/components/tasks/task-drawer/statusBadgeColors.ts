import type { TaskStatus } from '@/domain/task/Task';

// Цвета статус-пилюли — смыслы статусов дизайна C4 (тона .pf-tone-* в globals.css):
// черновики серые, вручную янтарные, очередь воркера синяя (акцент), у воркера в работе —
// синий Notion, на уточнении жёлтые, на утверждении фиолетовые, готово зелёное.
const TONE_BADGE = 'bg-tone-bg text-tone-fg dark:text-tone';
const CUSTOM_STATUS_BADGE_COLOR = `pf-tone-gray ${TONE_BADGE}`;
export const STATUS_BADGE_COLOR: Record<TaskStatus, string> = {
  backlog: `pf-tone-gray ${TONE_BADGE}`,
  manual: `pf-tone-manual ${TONE_BADGE}`,
  todo: `pf-tone-queue ${TONE_BADGE}`,
  in_progress: `pf-tone-blue ${TONE_BADGE}`,
  awaiting_clarification: `pf-tone-yellow ${TONE_BADGE}`,
  pending_approval: `pf-tone-approval ${TONE_BADGE}`,
  done: `pf-tone-done ${TONE_BADGE}`,
  // Кастомные колонки (db/154): цвет колонки настраивается на доске, но пилюля статуса
  // общая для всех проектов — берём нейтральный серый, чтобы не спорить с встроенными.
  custom_1: CUSTOM_STATUS_BADGE_COLOR,
  custom_2: CUSTOM_STATUS_BADGE_COLOR,
  custom_3: CUSTOM_STATUS_BADGE_COLOR,
  custom_4: CUSTOM_STATUS_BADGE_COLOR,
  custom_5: CUSTOM_STATUS_BADGE_COLOR,
};
