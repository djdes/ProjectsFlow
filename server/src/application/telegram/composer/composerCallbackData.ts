import { type InlineKeyboardMarkup } from '../TelegramClient.js';
import { type TelegramDraftOffered } from '../TelegramTaskDraftRepository.js';
import { type RunMode } from '../../../domain/task/Task.js';
import { type VisibleKanbanStatus } from '../../../domain/kanban/KanbanSettings.js';
import { CODE_TO_STATUS } from './composerConstants.js';

// --- callback_data ---------------------------------------------------------
// tp:<d>:<idx|i|?|pN>  td:<d>:<idx|n|pN>  tc:<d>  tx:<d>. Легаси da:/dd: (принять/
// отказать) удалены — parseCallback вернёт null, старые кнопки гаснут молча.
export type ProjectSel =
  | { readonly type: 'idx'; readonly idx: number }
  | { readonly type: 'inbox' }
  | { readonly type: 'choose' }
  | { readonly type: 'page'; readonly page: number };

export type AssigneeSel =
  | { readonly type: 'idx'; readonly idx: number }
  | { readonly type: 'none' }
  | { readonly type: 'page'; readonly page: number };

// AI-сегментные селекторы (с '?' = открыть пикер). Отдельны от ручных, чтобы не ломать
// существующие tp:/td: коллбэки ручного флоу.
export type AiProjSel =
  | { readonly type: 'idx'; readonly idx: number }
  | { readonly type: 'inbox' }
  | { readonly type: 'open' }
  | { readonly type: 'page'; readonly page: number };

export type AiAssigneeSel =
  | { readonly type: 'idx'; readonly idx: number }
  | { readonly type: 'none' }
  | { readonly type: 'open' }
  | { readonly type: 'page'; readonly page: number };

export type DeadlinePreset = 'today' | 'tomorrow' | 'none';

// Селектор колонки: '?' = открыть пикер, pick = выбран статус. Manual ещё имеет back (→ confirm).
export type AiStatusSel = { readonly type: 'open' } | { readonly type: 'pick'; readonly status: VisibleKanbanStatus };

export type ManStatusSel =
  | { readonly type: 'open' }
  | { readonly type: 'pick'; readonly status: VisibleKanbanStatus }
  | { readonly type: 'back' };

// ws:<d>:? — пикер пространств, ws:<d>:b — назад к карточке, ws:<d>:<uuid> — выбор. UUID
// пространства целиком (12 + 36 + 4 = 52 байта < 64): индекс в списке ненадёжен — список
// пространств может поменяться между показом кнопки и нажатием.
export type WorkspaceSel =
  | { readonly type: 'open' }
  | { readonly type: 'back' }
  | { readonly type: 'pick'; readonly workspaceId: string };

export type ParsedCallback =
  | { readonly kind: 'project'; readonly draftId: string; readonly sel: ProjectSel }
  | { readonly kind: 'assignee'; readonly draftId: string; readonly sel: AssigneeSel }
  | { readonly kind: 'confirm'; readonly draftId: string }
  | { readonly kind: 'cancel'; readonly draftId: string }
  // --- AI-сегменты (compose) ---
  | { readonly kind: 'seg-create'; readonly draftId: string }
  | { readonly kind: 'seg-edit'; readonly draftId: string; readonly seg: number }
  | { readonly kind: 'seg-text'; readonly draftId: string; readonly seg: number }
  | { readonly kind: 'seg-back'; readonly draftId: string }
  | { readonly kind: 'seg-toggle'; readonly draftId: string; readonly seg: number }
  | {
      readonly kind: 'seg-deadline';
      readonly draftId: string;
      readonly seg: number;
      readonly preset: DeadlinePreset;
    }
  | { readonly kind: 'seg-project'; readonly draftId: string; readonly seg: number; readonly sel: AiProjSel }
  | { readonly kind: 'seg-assignee'; readonly draftId: string; readonly seg: number; readonly sel: AiAssigneeSel }
  | { readonly kind: 'seg-status'; readonly draftId: string; readonly seg: number; readonly sel: AiStatusSel }
  | { readonly kind: 'man-status'; readonly draftId: string; readonly sel: ManStatusSel }
  | { readonly kind: 'workspace'; readonly draftId: string; readonly sel: WorkspaceSel }
  | { readonly kind: 'file-open'; readonly draftId: string; readonly file: number; readonly page: number }
  | {
      readonly kind: 'file-toggle';
      readonly draftId: string;
      readonly file: number;
      readonly seg: number;
      readonly page: number;
    }
  | {
      readonly kind: 'file-group';
      readonly draftId: string;
      readonly file: number;
      readonly selectAll: boolean;
      readonly page: number;
    }
  | { readonly kind: 'file-done'; readonly draftId: string }
  | null;

export function parseCallback(data: string | undefined): ParsedCallback {
  if (!data) return null;
  const colon = data.indexOf(':');
  if (colon < 0) return null;
  const prefix = data.slice(0, colon);
  const rest = data.slice(colon + 1);
  switch (prefix) {
    case 'tp': {
      const [draftId, sel] = splitOnce(rest);
      if (!draftId || sel === null) return null;
      return { kind: 'project', draftId, sel: parseProjectSel(sel) };
    }
    case 'td': {
      const [draftId, sel] = splitOnce(rest);
      if (!draftId || sel === null) return null;
      return { kind: 'assignee', draftId, sel: parseAssigneeSel(sel) };
    }
    case 'tc':
      return { kind: 'confirm', draftId: rest };
    case 'tx':
      return { kind: 'cancel', draftId: rest };
    // --- AI-сегменты ---
    case 'ac':
      return rest ? { kind: 'seg-create', draftId: rest } : null;
    case 'ab':
      return rest ? { kind: 'seg-back', draftId: rest } : null;
    case 'ae': {
      const [draftId, segStr] = rest.split(':');
      if (!draftId || segStr === undefined) return null;
      return { kind: 'seg-edit', draftId, seg: toIdx(segStr) };
    }
    case 'at': {
      const [draftId, segStr] = rest.split(':');
      if (!draftId || segStr === undefined) return null;
      return { kind: 'seg-toggle', draftId, seg: toIdx(segStr) };
    }
    case 'aw': {
      const [draftId, segStr] = rest.split(':');
      if (!draftId || segStr === undefined) return null;
      return { kind: 'seg-text', draftId, seg: toIdx(segStr) };
    }
    case 'al': {
      const [draftId, segStr, preset] = rest.split(':');
      if (!draftId || segStr === undefined || preset === undefined) return null;
      const p: DeadlinePreset | null =
        preset === 'today' ? 'today' : preset === 'tom' ? 'tomorrow' : preset === 'none' ? 'none' : null;
      if (!p) return null;
      return { kind: 'seg-deadline', draftId, seg: toIdx(segStr), preset: p };
    }
    case 'ap': {
      const [draftId, segStr, sel] = rest.split(':');
      if (!draftId || segStr === undefined || sel === undefined) return null;
      return { kind: 'seg-project', draftId, seg: toIdx(segStr), sel: parseAiProjSel(sel) };
    }
    case 'ad': {
      const [draftId, segStr, sel] = rest.split(':');
      if (!draftId || segStr === undefined || sel === undefined) return null;
      return { kind: 'seg-assignee', draftId, seg: toIdx(segStr), sel: parseAiAssigneeSel(sel) };
    }
    case 'as': {
      const [draftId, segStr, sel] = rest.split(':');
      if (!draftId || segStr === undefined || sel === undefined) return null;
      return { kind: 'seg-status', draftId, seg: toIdx(segStr), sel: parseAiStatusSel(sel) };
    }
    case 'ts': {
      const [draftId, sel] = rest.split(':');
      if (!draftId || sel === undefined) return null;
      return { kind: 'man-status', draftId, sel: parseManStatusSel(sel) };
    }
    case 'ws': {
      const [draftId, sel] = rest.split(':');
      if (!draftId || !sel) return null;
      const parsed: WorkspaceSel =
        sel === '?' ? { type: 'open' } : sel === 'b' ? { type: 'back' } : { type: 'pick', workspaceId: sel };
      return { kind: 'workspace', draftId, sel: parsed };
    }
    case 'fs': {
      const [draftId, fileStr, pageStr] = rest.split(':');
      if (!draftId || fileStr === undefined) return null;
      return {
        kind: 'file-open',
        draftId,
        file: toIdx(fileStr),
        page: parsePage(pageStr),
      };
    }
    case 'fx': {
      const [draftId, fileStr, segStr, pageStr] = rest.split(':');
      if (!draftId || fileStr === undefined || segStr === undefined) return null;
      return {
        kind: 'file-toggle',
        draftId,
        file: toIdx(fileStr),
        seg: toIdx(segStr),
        page: parsePage(pageStr),
      };
    }
    case 'fg': {
      const [draftId, fileStr, mode, pageStr] = rest.split(':');
      if (!draftId || fileStr === undefined || (mode !== 'a' && mode !== 'n')) return null;
      return {
        kind: 'file-group',
        draftId,
        file: toIdx(fileStr),
        selectAll: mode === 'a',
        page: parsePage(pageStr),
      };
    }
    case 'fd':
      return rest ? { kind: 'file-done', draftId: rest } : null;
    default:
      return null;
  }
}

// --- режим запуска воркера (spec 2026-11-17 §5) -----------------------------
// rm:<taskUuid>:<q|f> = 3 + 36 + 2 = 41 байт < 64.
export function parseRunModeCallback(
  data: string | undefined,
): { readonly taskId: string; readonly runMode: RunMode } | null {
  if (!data?.startsWith('rm:')) return null;
  const [taskId, code] = data.slice(3).split(':');
  if (!taskId || !/^[0-9a-f-]{36}$/iu.test(taskId)) return null;
  if (code === 'q') return { taskId, runMode: 'quick' };
  if (code === 'f') return { taskId, runMode: 'full' };
  return null;
}

export function runModeKeyboard(taskId: string): InlineKeyboardMarkup {
  return {
    inline_keyboard: [[
      { text: '⚡ Обычное изменение', callback_data: `rm:${taskId}:q` },
      { text: '🧪 Полный прогон', callback_data: `rm:${taskId}:f` },
    ]],
  };
}

export function parsePage(value: string | undefined): number {
  if (!value) return 0;
  const normalized = value.startsWith('p') ? value.slice(1) : value;
  return Math.max(0, Number(normalized) || 0);
}

export function parseAiStatusSel(sel: string): AiStatusSel {
  if (sel === '?') return { type: 'open' };
  const st = CODE_TO_STATUS[sel];
  return st ? { type: 'pick', status: st } : { type: 'open' };
}

export function parseManStatusSel(sel: string): ManStatusSel {
  if (sel === '?') return { type: 'open' };
  if (sel === 'x') return { type: 'back' };
  const st = CODE_TO_STATUS[sel];
  return st ? { type: 'pick', status: st } : { type: 'back' };
}

export function toIdx(s: string): number {
  return Math.max(0, Number(s) || 0);
}

export function parseAiProjSel(sel: string): AiProjSel {
  if (sel === 'i') return { type: 'inbox' };
  if (sel === '?') return { type: 'open' };
  if (sel.startsWith('p')) return { type: 'page', page: Math.max(0, Number(sel.slice(1)) || 0) };
  return { type: 'idx', idx: Math.max(0, Number(sel) || 0) };
}

export function parseAiAssigneeSel(sel: string): AiAssigneeSel {
  if (sel === 'n') return { type: 'none' };
  if (sel === '?') return { type: 'open' };
  if (sel.startsWith('p')) return { type: 'page', page: Math.max(0, Number(sel.slice(1)) || 0) };
  return { type: 'idx', idx: Math.max(0, Number(sel) || 0) };
}

export function splitOnce(s: string): [string, string | null] {
  const i = s.indexOf(':');
  if (i < 0) return [s, null];
  return [s.slice(0, i), s.slice(i + 1)];
}

export function parseProjectSel(sel: string): ProjectSel {
  if (sel === 'i') return { type: 'inbox' };
  if (sel === '?') return { type: 'choose' };
  if (sel.startsWith('p')) return { type: 'page', page: Math.max(0, Number(sel.slice(1)) || 0) };
  return { type: 'idx', idx: Math.max(0, Number(sel) || 0) };
}

export function parseAssigneeSel(sel: string): AssigneeSel {
  if (sel === 'n') return { type: 'none' };
  if (sel.startsWith('p')) return { type: 'page', page: Math.max(0, Number(sel.slice(1)) || 0) };
  return { type: 'idx', idx: Math.max(0, Number(sel) || 0) };
}

// Очистка предложенных проектов/участников из offered (после выбора). null если пусто.
export function clearProjects(o: TelegramDraftOffered | null): TelegramDraftOffered | null {
  if (!o?.members?.length) return null;
  return { members: o.members };
}

export function clearMembers(o: TelegramDraftOffered | null): TelegramDraftOffered | null {
  if (!o?.projects?.length) return null;
  return { projects: o.projects };
}
