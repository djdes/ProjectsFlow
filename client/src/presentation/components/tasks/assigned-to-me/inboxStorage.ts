import { type AssigneeDirection } from '../assignedGrouping';
import { type InboxSection } from '../inbox/InboxChrome';

// Тип вкладки блока ответственных: «Для меня» / «Другим».
export type AssigneeTab = AssigneeDirection;

// Активная вкладка «Для меня»/«Другим» персистится за браузером (localStorage) — при
// перезагрузке открывается та же (просьба юзера). Grouping персистится серверно (ui_prefs),
// вкладку держим локально, чтобы не слать серверный запрос на каждый клик по вкладке.
export const TAB_STORAGE_KEY = 'pf.inbox.assignedTab';
export function readStoredTab(storageKey = TAB_STORAGE_KEY): AssigneeTab | null {
  try {
    const v = localStorage.getItem(storageKey);
    return v === 'toMe' || v === 'byMe' ? v : null;
  } catch {
    return null;
  }
}

// Свёрнутая колонка «В работе» и свёрнутые колонки очереди (дизайн C4) — запоминаем за
// браузером: это раскладка рабочего места, серверу она не нужна.
export const NOW_COLLAPSED_KEY = 'pf.inbox.nowCollapsed';
export const MOBILE_SECTION_KEY = 'pf.inbox.mobileSection';

export function readStoredSection(): InboxSection | null {
  try {
    const v = localStorage.getItem(MOBILE_SECTION_KEY);
    return v === 'now' || v === 'queue' ? v : null;
  } catch {
    return null;
  }
}
export const COLLAPSED_COLUMNS_KEY = 'pf.inbox.collapsedColumns';
// Свёрнутая полка «На утверждении»: остаётся только шапка со счётчиком.
export const APPROVAL_COLLAPSED_KEY = 'pf.inbox.approvalCollapsed';
export function readStoredFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}
export function readStoredSet(key: string): ReadonlySet<string> {
  try {
    const raw = localStorage.getItem(key);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : []);
  } catch {
    return new Set();
  }
}

// «Скрыть личные» на вкладке «Другим»: личные доски коллег могут занимать много колонок,
// поэтому выбор запоминаем между сессиями. По умолчанию — показывать.
export const HIDE_PERSONAL_STORAGE_KEY = 'pf.inbox.hidePersonal';
export function readStoredHidePersonal(): boolean {
  try {
    return localStorage.getItem(HIDE_PERSONAL_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}
