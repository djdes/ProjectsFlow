import { ListSkeleton } from '@/presentation/components/loading/LoadingLayouts';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowUpRight,
  BookOpen,
  GitCommitHorizontal,
  Inbox,
  MessageSquare,
  Moon,
  Monitor,
  Plus,
  Search,
  Sparkles,
  Sun,
  User,
} from 'lucide-react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { SegmentedControl, type SegmentOption } from '@/components/ui/SegmentedControl';
import { useContainer } from '@/infrastructure/di/container';
import { cn } from '@/lib/utils';
import { plural } from '@/lib/i18n/runtime';
import type { TaskSearchResult } from '@/domain/task/TaskSearchResult';
import {
  semanticTargetUrl,
  type SemanticAskResult,
  type SemanticEntityKind,
  type SemanticSearchHit,
} from '@/domain/semantic-search/SemanticSearch';
import { useProjects } from '@/presentation/hooks/useProjects';
import { useAddTaskDialog } from '@/presentation/components/forms/AddTaskDialogProvider';
import { useTheme } from '@/presentation/components/theme/ThemeProvider';
import { STATUS_LABEL } from '@/presentation/components/tasks/statusLabels';
import { defaultProjectIcon as FolderIcon } from '@/presentation/layout/projectIcons';
import { ProjectIconView } from '@/presentation/components/project/projectIconView';
import { matchesKeyboardLayoutQuery } from '@/lib/keyboardLayoutSearch';
import { Highlight } from '@/presentation/components/search/Highlight';
import { Markdown } from '@/presentation/components/markdown/Markdown';

const DEBOUNCE_MS = 250;

type DialogMode = 'search' | 'rag';

const MODE_OPTIONS: ReadonlyArray<SegmentOption<DialogMode>> = [
  { value: 'search', label: 'Поиск', icon: <Search className="size-3.5" aria-hidden /> },
  { value: 'rag', label: 'Спросить ИИ (RAG)', icon: <Sparkles className="size-3.5" aria-hidden /> },
];

const ENTITY_KIND_LABEL: Record<SemanticEntityKind, string> = {
  task: 'Задача',
  comment: 'Комментарий',
  kb: 'База знаний',
  commit: 'Коммит',
};

function entityKindIcon(kind: SemanticEntityKind): React.ReactNode {
  if (kind === 'comment') return <MessageSquare className="size-4 text-muted-foreground" />;
  if (kind === 'kb') return <BookOpen className="size-4 text-muted-foreground" />;
  if (kind === 'commit') return <GitCommitHorizontal className="size-4 text-muted-foreground" />;
  return <Sparkles className="size-4 text-muted-foreground" />;
}

// Единый элемент палитры: проект / действие / результат поиска по задачам / семантические совпадения.
type PaletteItem = {
  readonly key: string;
  readonly section: 'projects' | 'actions' | 'tasks' | 'semantic';
  // Простой текст строки — он же основа фильтрации и доступного имени кнопки.
  readonly label: string;
  readonly sub?: string;
  // Размеченные версии label/sub с подсветкой совпадения. Не заданы — рисуем простой текст.
  readonly labelNode?: React.ReactNode;
  readonly subNode?: React.ReactNode;
  readonly icon: React.ReactNode;
  readonly run: () => void;
};

const SECTION_TITLE: Record<PaletteItem['section'], string> = {
  projects: 'Проекты',
  actions: 'Действия',
  tasks: 'Задачи',
  semantic: 'Семантический поиск',
};

// ⌘K — командная палитра: переключение проектов, быстрые действия (создать задачу,
// навигация, тема), гибридный поиск по задачам/комментариям/БЗ/коммитам и режим RAG Q&A.
export function TaskSearchDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}): React.ReactElement {
  const { searchTasks, semanticSearchRepository } = useContainer();
  const navigate = useNavigate();
  const { data: projects } = useProjects();
  const { open: openAddTask } = useAddTaskDialog();
  const { setTheme } = useTheme();
  const [mode, setMode] = useState<DialogMode>('search');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<TaskSearchResult[]>([]);
  const [semanticHits, setSemanticHits] = useState<SemanticSearchHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [ragResult, setRagResult] = useState<SemanticAskResult | null>(null);
  const [ragLoading, setRagLoading] = useState(false);
  const [ragError, setRagError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const askRequestSeq = useRef(0);

  // Сброс состояния при каждом открытии — палитра всегда стартует чистой.
  useEffect(() => {
    if (open) {
      askRequestSeq.current += 1;
      setMode('search');
      setQuery('');
      setResults([]);
      setSemanticHits([]);
      setActiveIndex(0);
      setRagResult(null);
      setRagLoading(false);
      setRagError(null);
      // Radix фокусит контент; даём ему кадр, затем фокусим input.
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  // Фокус на поле ввода при переключении режима «Поиск» / «Спросить ИИ (RAG)».
  const handleModeChange = (nextMode: DialogMode): void => {
    setMode(nextMode);
    setRagError(null);
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  // Debounced-поиск задач + семантический индекс в режиме «Поиск». Гонки гасим флагом cancelled.
  useEffect(() => {
    if (mode !== 'search') return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setSemanticHits([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    let cancelled = false;
    const timer = setTimeout(() => {
      void Promise.allSettled([
        searchTasks.execute(trimmed),
        semanticSearchRepository.search(trimmed, { limit: 10 }),
      ])
        .then(([tasksOutcome, semanticOutcome]) => {
          if (cancelled) return;
          const taskList =
            tasksOutcome.status === 'fulfilled' && Array.isArray(tasksOutcome.value)
              ? tasksOutcome.value
              : [];
          const hitList =
            semanticOutcome.status === 'fulfilled' && Array.isArray(semanticOutcome.value)
              ? semanticOutcome.value
              : [];
          setResults(taskList);
          setSemanticHits(hitList);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [mode, query, searchTasks, semanticSearchRepository]);

  const close = (): void => onOpenChange(false);

  const runRagAsk = (): void => {
    const trimmedQuestion = query.trim();
    if (trimmedQuestion.length < 2 || ragLoading) return;
    const reqId = ++askRequestSeq.current;
    setRagLoading(true);
    setRagError(null);
    void semanticSearchRepository
      .ask(trimmedQuestion)
      .then((res) => {
        if (askRequestSeq.current !== reqId) return;
        setRagResult(res);
      })
      .catch((err: unknown) => {
        if (askRequestSeq.current !== reqId) return;
        const msg = err instanceof Error && err.message ? err.message : 'Не удалось получить ответ.';
        setRagError(msg);
      })
      .finally(() => {
        if (askRequestSeq.current === reqId) setRagLoading(false);
      });
  };

  // Собираем единый список: проекты → действия → результаты поиска по задачам → семантические совпадения.
  const items = useMemo<PaletteItem[]>(() => {
    if (mode !== 'search') return [];
    const q = query.trim();
    const matches = (s: string): boolean => q.length === 0 || matchesKeyboardLayoutQuery(s, q);

    const projectItems: PaletteItem[] = (projects ?? [])
      .filter((p) => !p.isInbox && matches(p.name))
      .slice(0, q.length === 0 ? 6 : 12)
      .map((p) => ({
        key: `project-${p.id}`,
        section: 'projects',
        label: p.name,
        labelNode: <Highlight text={p.name} query={q} />,
        icon: p.icon ? (
          <span className="grid size-5 shrink-0 place-items-center overflow-hidden text-sm leading-none" aria-hidden>
            <ProjectIconView icon={p.icon} pixelSize={16} />
          </span>
        ) : (
          <FolderIcon className="size-4 text-muted-foreground" />
        ),
        run: () => {
          close();
          navigate(`/projects/${p.id}`);
        },
      }));

    const actionDefs: Array<Omit<PaletteItem, 'section' | 'key'> & { key: string }> = [
      {
        key: 'add-task',
        label: 'Создать задачу',
        icon: <Plus className="size-4 text-success" />,
        run: () => {
          close();
          openAddTask();
        },
      },
      {
        key: 'inbox',
        label: 'Входящие',
        icon: <Inbox className="size-4 text-muted-foreground" />,
        run: () => {
          close();
          navigate('/');
        },
      },
      {
        key: 'monitoring',
        label: 'Мониторинг — все проекты',
        icon: <Activity className="size-4 text-muted-foreground" />,
        run: () => {
          close();
          navigate('/monitoring');
        },
      },
      {
        key: 'profile',
        label: 'Профиль',
        icon: <User className="size-4 text-muted-foreground" />,
        run: () => {
          close();
          navigate('/profile');
        },
      },
      {
        key: 'theme-light',
        label: 'Тема: светлая',
        icon: <Sun className="size-4 text-muted-foreground" />,
        run: () => {
          setTheme('light');
          close();
        },
      },
      {
        key: 'theme-dark',
        label: 'Тема: тёмная',
        icon: <Moon className="size-4 text-muted-foreground" />,
        run: () => {
          setTheme('dark');
          close();
        },
      },
      {
        key: 'theme-system',
        label: 'Тема: системная',
        icon: <Monitor className="size-4 text-muted-foreground" />,
        run: () => {
          setTheme('system');
          close();
        },
      },
    ];
    const actionItems: PaletteItem[] = actionDefs
      .filter((a) => matches(a.label))
      .map((a) => ({ ...a, section: 'actions' as const }));

    // Задачи: подсвечиваем именно то, что совпало. Совпало в описании — подсветка в первой
    // строке; в комментарии — вместо «проект · статус» показываем отрывок комментария, а
    // переход ведёт прямо на него (?task=X#comment-Y).
    const seenTaskIds = new Set<string>();
    const taskItems: PaletteItem[] = results.map((r) => {
      seenTaskIds.add(r.taskId);
      const inComment = r.match === 'comment';
      const label = r.excerpt || '—';
      const sub = inComment
        ? `в комментарии: ${r.commentExcerpt ?? ''}`
        : `${r.projectName} · ${STATUS_LABEL[r.status]}`;
      const to =
        inComment && r.commentId
          ? `/projects/${r.projectId}?task=${r.taskId}#comment-${r.commentId}`
          : `/projects/${r.projectId}?task=${r.taskId}`;
      return {
        key: `task-${r.taskId}`,
        section: 'tasks',
        label,
        sub,
        labelNode: inComment ? label : <Highlight text={label} query={q} />,
        subNode: inComment ? (
          <>
            <span className="me-1 opacity-70">в комментарии:</span>
            <Highlight text={r.commentExcerpt ?? ''} query={q} />
          </>
        ) : undefined,
        icon: inComment ? (
          <MessageSquare className="size-4 text-muted-foreground" />
        ) : (
          <Search className="size-4 text-muted-foreground" />
        ),
        run: () => {
          close();
          navigate(to);
        },
      };
    });

    // Гибридный/семантический индекс: добавляем документы БЗ, коммиты, комментарии и
    // семантические совпадения задач, не вошедшие в точный текстовый поиск.
    const semanticItems: PaletteItem[] = semanticHits
      .filter((hit) => !(hit.entityKind === 'task' && seenTaskIds.has(hit.entityId)))
      .slice(0, 8)
      .map((hit) => {
        const to = semanticTargetUrl(hit);
        const kindLabel = ENTITY_KIND_LABEL[hit.entityKind];
        const sub = `${kindLabel} · ${hit.projectName}${hit.snippet ? ` — ${hit.snippet}` : ''}`;
        return {
          key: `sem-${hit.entityKind}-${hit.projectId}-${hit.entityId}`,
          section: 'semantic',
          label: hit.title,
          sub,
          labelNode: <Highlight text={hit.title} query={q} />,
          subNode: (
            <>
              <span className="me-1 opacity-75">
                {kindLabel} · {hit.projectName}
              </span>
              {hit.snippet ? (
                <>
                  <span className="me-1 opacity-50">—</span>
                  <Highlight text={hit.snippet} query={q} />
                </>
              ) : null}
            </>
          ),
          icon: entityKindIcon(hit.entityKind),
          run: () => {
            close();
            navigate(to);
          },
        };
      });

    return [...projectItems, ...actionItems, ...taskItems, ...semanticItems];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, projects, query, results, semanticHits]);

  // Активный индекс не должен выпадать за пределы при изменении списка.
  useEffect(() => {
    setActiveIndex((i) => Math.min(i, Math.max(0, items.length - 1)));
  }, [items.length]);

  function onKeyDown(e: React.KeyboardEvent): void {
    if (mode === 'rag') {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        runRagAsk();
      }
      return;
    }
    if (items.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => (i + 1) % items.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => (i - 1 + items.length) % items.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      items[activeIndex]?.run();
    }
  }

  const trimmed = query.trim();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* pf-instant: палитра открывается и закрывается без анимации, подсветка строки и выдача
          тоже без движения — ею пользуются десятки раз в день, движение тут только тормозит. */}
      <DialogContent className="pf-instant inset-bs-[12%] max-w-xl translate-y-0 gap-0 overflow-hidden p-0">
        <DialogTitle className="sr-only">Поиск и команды</DialogTitle>
        <div className="flex items-center justify-between gap-2 border-be border-border px-4 py-2">
          <SegmentedControl
            size="sm"
            options={MODE_OPTIONS}
            value={mode}
            onChange={handleModeChange}
          />
        </div>
        <div className="flex items-center gap-2 border-be border-border px-4">
          {mode === 'rag' ? (
            <Sparkles className="size-4 shrink-0 text-primary-ink" aria-hidden />
          ) : (
            <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          )}
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={onKeyDown}
            placeholder={
              mode === 'rag'
                ? 'Задайте вопрос по проектам, задачам, комментариям и базе знаний…'
                : 'Проект, команда или поиск по задачам…'
            }
            className="h-12 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
          {mode === 'rag' && (
            <Button
              type="button"
              size="sm"
              className="h-7 shrink-0 px-2.5 text-xs"
              disabled={trimmed.length < 2 || ragLoading}
              loading={ragLoading}
              onClick={runRagAsk}
            >
              Спросить
            </Button>
          )}
        </div>

        {mode === 'search' ? (
          <ul className="max-h-96 overflow-y-auto py-1">
            {items.map((item, i) => {
              const sectionStart = i === 0 || items[i - 1]?.section !== item.section;
              return (
                <li key={item.key}>
                  {sectionStart && (
                    <p className="px-4 pbe-1 pbs-2 text-xs font-medium text-muted-foreground/70">
                      {SECTION_TITLE[item.section]}
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={item.run}
                    onMouseEnter={() => setActiveIndex(i)}
                    className={cn(
                      'flex w-full items-center gap-2.5 px-4 py-2 text-start',
                      i === activeIndex ? 'bg-hover text-foreground' : 'hover:bg-hover',
                    )}
                  >
                    <span className="grid size-5 shrink-0 place-items-center">{item.icon}</span>
                    <span className="block min-w-0 flex-1">
                      {/* truncate (а не line-clamp): обрезает и одно длинное слово без пробелов
                          с многоточием — иначе имя «выезжает за блок» поиска. */}
                      <span className="block truncate text-sm">{item.labelNode ?? item.label}</span>
                      {item.sub && (
                        <span className="block truncate text-xs text-muted-foreground">
                          {item.subNode ?? item.sub}
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
            {loading && <li className="px-3 py-2"><ListSkeleton rows={3} /></li>}
            {!loading && trimmed.length >= 2 && items.length === 0 && (
              <li className="px-4 py-3 text-sm text-muted-foreground">Ничего не найдено.</li>
            )}
          </ul>
        ) : (
          <div className="max-h-[28rem] overflow-y-auto px-4 py-3">
            {ragLoading && <ListSkeleton rows={4} />}
            {!ragLoading && ragError && (
              <p className="text-xs text-destructive">{ragError}</p>
            )}
            {!ragLoading && !ragError && !ragResult && (
              <p className="py-4 text-sm text-muted-foreground">
                Спросите о статусе задач, решениях из обсуждений, коммитах или документах базы знаний — ИИ ответит со ссылками на источники.
              </p>
            )}
            {!ragLoading && ragResult && (
              <div className="space-y-3">
                <div className="rounded-md bg-panel px-3 py-2.5">
                  <Markdown className="text-sm">{ragResult.answer}</Markdown>
                  {ragResult.usedFallback && ragResult.citations.length > 0 && (
                    <p className="mbs-2 text-2xs text-muted-foreground">
                      Показан ответ по найденным фрагментам (ИИ-модель временно недоступна).
                    </p>
                  )}
                </div>

                {ragResult.citations.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-xs font-medium text-muted-foreground">
                      {ragResult.citations.length}{' '}
                      {plural(ragResult.citations.length, 'источник', 'источника', 'источников')}
                    </p>
                    <ul className="space-y-1">
                      {ragResult.citations.map((citation) => (
                        <li key={`${citation.index}-${citation.entityKind}-${citation.entityId}`}>
                          <button
                            type="button"
                            onClick={() => {
                              close();
                              navigate(semanticTargetUrl(citation));
                            }}
                            className="group flex w-full items-start gap-2 rounded-md border border-border bg-background px-2.5 py-2 text-start transition-colors hover:bg-hover"
                          >
                            <span className="mbs-0.5 inline-flex shrink-0 items-center justify-center rounded bg-primary-soft px-1.5 py-0.5 font-mono text-2xs font-semibold text-primary-ink">
                              [{citation.index}]
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                                <span className="truncate">{citation.title}</span>
                                <span className="shrink-0 text-2xs font-normal text-muted-foreground">
                                  {ENTITY_KIND_LABEL[citation.entityKind]}
                                  {citation.projectName ? ` · ${citation.projectName}` : ''}
                                </span>
                              </span>
                              {citation.snippet && (
                                <span className="mbs-0.5 block truncate text-xs text-muted-foreground">
                                  {citation.snippet}
                                </span>
                              )}
                            </span>
                            <ArrowUpRight
                              className="mbs-0.5 size-3.5 shrink-0 text-muted-foreground opacity-60 group-hover:text-foreground group-hover:opacity-100"
                              aria-hidden
                            />
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
