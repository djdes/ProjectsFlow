import { useCallback, useEffect, useState } from 'react';
import { plural } from '@/lib/i18n/runtime';
import { Bot, Info, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/sonner';
import { useContainer } from '@/infrastructure/di/container';
import type { DispatcherCandidate } from '@/application/project/ProjectRepository';
import type { Project } from '@/domain/project/Project';
import { OverviewSection } from '@/presentation/components/project/OverviewSection';
import { GitTokenDelegationBlock } from './GitTokenDelegationBlock';
import { hasOwnerRights } from '@/domain/project/ProjectMembership';

type Props = {
  project: Project;
  // Колбэк после успешного set/unset — родитель обновляет state проекта,
  // чтобы UI сразу показал нового диспетчера.
  onChanged: (project: Project) => void;
};

// Секция «Ralph-диспетчер» на странице проекта. Показывает:
// - текущего диспетчера (или «никто»);
// - dropdown/single-pick для смены (если есть кандидаты);
// - пояснение что диспетчер делает.
//
// Логика выбора:
// - 0 кандидатов → «никто из участников не подключил agent-токен» + ссылка на профиль;
// - 1 кандидат → автовыбран, кнопка «Сделать диспетчером» (или «Снять» если уже);
// - 2+ → select-dropdown.
export function DispatcherSection({ project, onChanged }: Props): React.ReactElement {
  const { projectRepository } = useContainer();
  const [candidates, setCandidates] = useState<DispatcherCandidate[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Локальный выбор в дропдауне ДО нажатия «Сохранить». Инициализируем текущим
  // диспетчером — чтобы dropdown показывал актуальное значение.
  const [pendingChoice, setPendingChoice] = useState<string | null>(
    project.dispatcherUserId,
  );

  // Подгрузка кандидатов. viewer+ может смотреть (но менять только owner).
  useEffect(() => {
    let cancelled = false;
    projectRepository.listDispatcherCandidates(project.id).then(
      (list) => {
        if (!cancelled) setCandidates(list);
      },
      (err: unknown) => {
        if (!cancelled) setLoadError((err as Error).message ?? 'Не удалось загрузить');
      },
    );
    return () => {
      cancelled = true;
    };
  }, [project.id, projectRepository]);

  // Если текущий project.dispatcherUserId меняется снаружи (после save) —
  // синхронизируем pendingChoice.
  useEffect(() => {
    setPendingChoice(project.dispatcherUserId);
  }, [project.dispatcherUserId]);

  const save = useCallback(
    async (userId: string | null): Promise<void> => {
      setSaving(true);
      try {
        const updated = await projectRepository.setDispatcher(project.id, userId);
        toast.success(
          userId === null
            ? 'Диспетчер снят — проект в ручном режиме'
            : 'Диспетчер назначен',
        );
        onChanged(updated);
      } catch (err) {
        toast.error((err as Error).message ?? 'Не удалось сохранить');
      } finally {
        setSaving(false);
      }
    },
    [project.id, projectRepository, onChanged],
  );

  const currentDispatcher =
    candidates?.find((c) => c.userId === project.dispatcherUserId) ?? null;

  return (
    <OverviewSection
      icon={<Bot className="size-4 text-muted-foreground" />}
      title="Ralph-диспетчер"
    >
      <p className="mbe-3 text-sm text-muted-foreground">
        Кто автономно выполняет задачи проекта через MCP-агент в режиме <code>/loop</code>.
        При создании задачи дежурный Ralph узнаёт о ней при следующем опросе и берёт в работу.
      </p>
      <div className="space-y-3">
        {/* Loading / error */}
        {candidates === null && !loadError && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 motion-safe:animate-spin" />
            Загрузка кандидатов…
          </div>
        )}
        {loadError && (
          <p className="text-sm text-destructive">Ошибка: {loadError}</p>
        )}

        {/* 0 кандидатов */}
        {candidates !== null && candidates.length === 0 && (
          <div className="rounded-md border border-dashed bg-muted/20 p-3 text-sm">
            <div className="flex items-start gap-2">
              <Info className="mbs-0.5 size-4 shrink-0 text-muted-foreground" />
              <div>
                <p className="font-medium">Нет ralph-кандидатов</p>
                <p className="text-muted-foreground">
                  Ни у одного участника проекта <strong>и ни у одного админа</strong>{' '}
                  нет активного agent-токена. Создай токен в{' '}
                  <a href="/profile" className="text-foreground underline">
                    профиле
                  </a>{' '}
                  и установи MCP — после этого станешь диспетчером. Админ с токеном
                  тоже автоматически появится в списке (его можно назначить даже
                  если он не member).
                </p>
              </div>
            </div>
          </div>
        )}

        {/* ≥1 кандидат — текущий статус */}
        {candidates !== null && candidates.length > 0 && (
          <div className="space-y-2">
            <div className="rounded-md bg-muted/70 p-3 text-sm">
              {project.dispatcherUserId === null ? (
                <p className="text-muted-foreground">
                  Сейчас диспетчер <strong>не назначен</strong> — задачи никто автономно
                  не выполняет.
                </p>
              ) : currentDispatcher ? (
                <p>
                  Текущий диспетчер:{' '}
                  <strong>{currentDispatcher.displayName}</strong>{' '}
                  <span className="text-xs text-muted-foreground">
                    ({currentDispatcher.activeTokenCount}{' '}
                    {plural(currentDispatcher.activeTokenCount, 'токен', 'токена', 'токенов')})
                  </span>
                </p>
              ) : (
                <p className="text-warning">
                  Назначен юзер, который больше не подключён как ralph-кандидат — назначь
                  кого-то другого или сними.
                </p>
              )}
            </div>

            {/* Контролы выбора. Доступно любому участнику (viewer+) — это routing
                automation, не data access. Server валидирует action на permission. */}
            <div className="flex flex-wrap items-center gap-2">
                {candidates.length === 1 ? (
                  // 1 кандидат — single-pick
                  <>
                    {project.dispatcherUserId === candidates[0]!.userId ? (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void save(null)}
                        disabled={saving}
                      >
                        Снять диспетчера
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        // Имя кандидата делает подпись длинной: на телефоне — перенос и вся ширина.
                        className="max-sm:h-auto max-sm:min-h-10 max-sm:w-full max-sm:whitespace-normal max-sm:py-2"
                        onClick={() => void save(candidates[0]!.userId)}
                        disabled={saving}
                      >
                        {saving && <Loader2 className="size-3.5 motion-safe:animate-spin" />}
                        Назначить {candidates[0]!.displayName}
                        {candidates[0]!.isAdmin ? ' (admin)' : ''} диспетчером
                      </Button>
                    )}
                  </>
                ) : (
                  // 2+ кандидатов — dropdown + кнопки
                  <>
                    <select
                      value={pendingChoice ?? ''}
                      onChange={(e) => setPendingChoice(e.target.value || null)}
                      disabled={saving}
                      // Ширину нативного select задаёт самая длинная опция («— ручной режим (нет
                      // диспетчера) —»): на 320px он вылезал за экран. max-w-full держит его в
                      // строке, на телефоне — во всю ширину, «Сохранить» переносится ниже.
                      className="h-9 min-w-0 max-w-full rounded-md border bg-background px-2 text-sm max-sm:w-full"
                    >
                      <option value="">— ручной режим (нет диспетчера) —</option>
                      {candidates.map((c) => (
                        <option key={c.userId} value={c.userId}>
                          {c.displayName}
                          {c.isAdmin ? ' (admin)' : ''}
                          {!c.isMember ? ' [не member]' : ''}
                          {' · '}
                          {c.activeTokenCount}{' '}
                          {plural(c.activeTokenCount, 'токен', 'токена', 'токенов')}
                        </option>
                      ))}
                    </select>
                    <Button
                      size="sm"
                      onClick={() => void save(pendingChoice)}
                      disabled={saving || pendingChoice === project.dispatcherUserId}
                    >
                      {saving && <Loader2 className="size-3.5 motion-safe:animate-spin" />}
                      Сохранить
                    </Button>
                  </>
                )}
              </div>
          </div>
        )}

        {/* Делегирование GitHub-токена owner'а текущему диспетчеру. Показывается
            всегда (даже без кандидатов), потому что owner может включить delegation
            заранее — до того как назначит диспетчера. */}
        <GitTokenDelegationBlock
          project={project}
          isOwner={hasOwnerRights(project.role)}
          currentDispatcherDisplayName={currentDispatcher?.displayName ?? null}
        />
      </div>
    </OverviewSection>
  );
}
