import { PageSkeleton } from '@/presentation/components/loading/LoadingLayouts';
import { PageLoadError } from '@/presentation/components/loading/PageLoadError';
import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Clock, Plus, RefreshCw, Trash2, Wallet } from 'lucide-react';
import { ProjectBreadcrumbs } from '@/presentation/layout/ProjectBreadcrumbs';
import { PageTitle, PageTopBar } from '@/presentation/layout/PageChrome';
import { HeaderCompletedTodayPill } from '@/presentation/components/stats/CompletedTodayPill';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { toast } from '@/components/ui/sonner';
import { cn } from '@/lib/utils';
import { formatRub, rublesToKopecks } from '@/lib/money';
import { plural } from '@/lib/i18n/runtime';
import type { Employee, ProjectFinance } from '@/domain/finance/types';
import {
  secondsToHoursDecimal,
  type ProjectCostBreakdown,
} from '@/domain/time-tracking/TimeEntry';
import { HttpError } from '@/lib/HttpError';
import { useContainer } from '@/infrastructure/di/container';
import { useProject } from '@/presentation/hooks/useProject';
import { useCurrentUser } from '@/presentation/hooks/useCurrentUser';
import { hasOwnerRights } from '@/domain/project/ProjectMembership';
import { PAGE_BODY_CLASS, PageMessage } from '@/presentation/pages/PageScaffold';

const dateFmt = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' });
const fmtDate = (d: Date): string => dateFmt.format(d);
// Маржа по-русски: «−943,7 %», а не «-943.68%».
const percentFmt = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });
const hoursFmt = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });
const usdFmt = new Intl.NumberFormat('ru-RU', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const isoDay = (d: Date): string => d.toISOString().slice(0, 10);

export function FinancePage(): React.ReactElement {
  const { projectId } = useParams<{ projectId: string }>();
  const pid = projectId ?? '';
  const { data: project, error: projectError, notFound: projectNotFound } = useProject(pid);
  const { user } = useCurrentUser();
  const { projectFinanceRepository, employeeRepository, timeTrackingRepository } = useContainer();

  const canManage = hasOwnerRights(project?.role) || user?.isAdmin === true;

  const [finance, setFinance] = useState<ProjectFinance | null>(null);
  const [timeSummary, setTimeSummary] = useState<ProjectCostBreakdown | null>(null);
  const [syncingTime, setSyncingTime] = useState(false);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [forbidden, setForbidden] = useState(false);
  // Оптимистичная видимость финансов (UP2): провайдер проекта не обновляется после
  // setVisibility, поэтому держим локальный override — кнопка переключается сразу.
  const [visibilityOverride, setVisibilityOverride] = useState<'owner' | 'members' | null>(null);
  // Отделяем «нет прав» (403) от сетевой/серверной ошибки (U6): раньше любой сбой
  // показывал владельцу ложное «Финансы недоступны» без возможности повторить.
  const [loadError, setLoadError] = useState(false);

  const reload = useCallback(() => {
    setLoadError(false);
    projectFinanceRepository
      .getSummary(pid)
      .then((f) => {
        setFinance(f);
        setForbidden(false);
      })
      .catch((e: unknown) => {
        if (e instanceof HttpError && e.status === 403) {
          setForbidden(true);
        } else {
          setLoadError(true);
        }
      });
    timeTrackingRepository
      .getProjectSummary(pid)
      .then(setTimeSummary)
      .catch(() => setTimeSummary(null));
  }, [pid, projectFinanceRepository, timeTrackingRepository]);

  const handleSyncTimeToFinance = async (): Promise<void> => {
    if (syncingTime) return;
    setSyncingTime(true);
    try {
      const result = await timeTrackingRepository.syncToFinance(pid);
      if (result.syncedEntryCount === 0) {
        toast.info('Нет новых завершённых записей для выгрузки');
      } else {
        toast.success(
          `Выгружено ${result.syncedEntryCount} ${plural(result.syncedEntryCount, 'запись', 'записи', 'записей')} на ${formatRub(result.amountKopecks)}`,
        );
      }
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSyncingTime(false);
    }
  };

  useEffect(() => {
    reload();
  }, [reload]);

  useEffect(() => {
    if (canManage) {
      employeeRepository.list().then(setEmployees).catch(() => undefined);
    }
  }, [canManage, employeeRepository]);

  if (forbidden) {
    return (
      <PageMessage
        title="Финансы недоступны"
        description="Доступ к финансам этого проекта есть только у владельца."
      >
        <Button asChild variant="outline">
          <Link to={`/projects/${pid}`}>К доске</Link>
        </Button>
      </PageMessage>
    );
  }

  if (loadError) {
    return (
      <PageMessage title="Не удалось загрузить" description="Проверьте соединение и попробуйте ещё раз.">
        <Button variant="outline" onClick={reload}>
          Повторить
        </Button>
      </PageMessage>
    );
  }

  if (projectError) return <PageLoadError />;
  if (projectNotFound) return <PageMessage title="Проект не найден" />;
  if (!finance || !project) return <PageSkeleton layout="dashboard" />;

  // Нулевая прибыль (ни доходов, ни расходов, или они равны) — нейтральная, не «успех»:
  // зелёный «0 ₽» у пустого проекта читался как заработанные деньги.
  const profitClass =
    finance.profitKopecks > 0 ? 'text-done' : finance.profitKopecks < 0 ? 'text-destructive' : undefined;
  const activeEmployees = employees.filter((e) => e.active);

  return (
    <div className="flex min-h-full flex-col">
      {/* Шапка C4: строка 44px с крошками проекта (на одной горизонтали со свитчером
          пространства в сайдбаре) и счётчиком «сделано сегодня» справа. */}
      <PageTopBar end={<HeaderCompletedTodayPill />}>
        <ProjectBreadcrumbs
          projectId={pid ?? ''}
          projectName={project.name}
          projectIcon={project.icon}
          view="finance"
        />
      </PageTopBar>

      <div className={cn(PAGE_BODY_CLASS, 'mx-auto max-w-3xl')}>
      <PageTitle icon={<Wallet className="size-5 shrink-0 text-muted-foreground" />}>Финансы</PageTitle>

      {/* P&L */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Доход" value={formatRub(finance.incomeTotalKopecks)} />
        <Stat label="Зарплаты" value={formatRub(finance.laborTotalKopecks)} />
        <Stat label="Прочие расходы" value={formatRub(finance.otherExpensesTotalKopecks)} />
        <Stat
          label="Прибыль"
          value={formatRub(finance.profitKopecks)}
          valueClass={profitClass}
          hint={finance.marginPercent === null ? undefined : `маржа ${percentFmt.format(finance.marginPercent)} %`}
        />
      </div>

      {/* Учёт времени и себестоимость (люди + AI) */}
      {timeSummary && (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Clock className="size-4 shrink-0 text-muted-foreground" />
              Учёт времени и себестоимость (люди + AI)
            </CardTitle>
            {canManage && (
              <Button
                size="sm"
                variant="outline"
                className="gap-1.5"
                disabled={syncingTime || timeSummary.unsyncedEntryCount === 0}
                onClick={() => void handleSyncTimeToFinance()}
              >
                <RefreshCw className={cn('size-3.5', syncingTime && 'motion-safe:animate-spin')} />
                Выгрузить в расходы проекта
              </Button>
            )}
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-lg border border-border bg-muted p-2.5">
                <p className="truncate text-2xs text-muted-foreground">Учтено времени</p>
                <p className="font-mono text-base font-semibold tabular-nums">
                  {hoursFmt.format(secondsToHoursDecimal(timeSummary.totalHumanSeconds))} ч
                </p>
                {timeSummary.unsyncedSeconds > 0 && (
                  <p className="truncate text-2xs text-muted-foreground">
                    не выгружено {hoursFmt.format(secondsToHoursDecimal(timeSummary.unsyncedSeconds))} ч
                  </p>
                )}
              </div>
              <div className="rounded-lg border border-border bg-muted p-2.5">
                <p className="truncate text-2xs text-muted-foreground">Труд людей</p>
                <p className="font-mono text-base font-semibold tabular-nums">
                  {formatRub(timeSummary.totalHumanCostKopecks)}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-muted p-2.5">
                <p className="truncate text-2xs text-muted-foreground">AI-воркеры</p>
                <p className="font-mono text-base font-semibold tabular-nums">
                  {formatRub(timeSummary.totalAiCostKopecks)}
                </p>
                <p className="truncate text-2xs text-muted-foreground">
                  ${usdFmt.format(timeSummary.totalAiCostUsd)}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-muted p-2.5">
                <p className="truncate text-2xs text-muted-foreground">Полная себестоимость</p>
                <p className="font-mono text-base font-semibold tabular-nums">
                  {formatRub(timeSummary.totalCostKopecks)}
                </p>
              </div>
            </div>

            {canManage && (
              <p className="text-xs text-muted-foreground">
                {timeSummary.unsyncedEntryCount > 0
                  ? `К выгрузке: ${timeSummary.unsyncedEntryCount} ${plural(timeSummary.unsyncedEntryCount, 'запись', 'записи', 'записей')} на ${formatRub(timeSummary.unsyncedCostKopecks)}.`
                  : 'Все завершённые записи времени уже выгружены в расходы.'}
              </p>
            )}

            {timeSummary.tasks.length > 0 && (
              <ul className="divide-y divide-border border-bs border-border pbs-1">
                {timeSummary.tasks.slice(0, 10).map((item) => (
                  <li key={item.taskId} className="flex items-center justify-between gap-3 py-2">
                    <div className="min-w-0">
                      <Link
                        to={`/projects/${pid}/tasks/${item.taskId}`}
                        className="block truncate text-sm font-medium hover:underline"
                      >
                        {item.taskTitle}
                      </Link>
                      <p className="text-xs text-muted-foreground">
                        {hoursFmt.format(secondsToHoursDecimal(item.humanSeconds))} ч (
                        {formatRub(item.humanCostKopecks)}) · AI ${usdFmt.format(item.aiCostUsd)}
                      </p>
                    </div>
                    <span className="shrink-0 font-mono text-sm tabular-nums">
                      {formatRub(item.totalCostKopecks)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      )}

      {/* Трудозатраты */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Трудозатраты по сотрудникам</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {finance.labor.length === 0 ? (
            <p className="text-sm text-muted-foreground">Сотрудники не назначены.</p>
          ) : (
            <ul className="divide-y">
              {finance.labor.map((l) => (
                <li key={l.assignmentId} className="flex items-center justify-between gap-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{l.employeeName}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatRub(l.monthlySalaryKopecks)}/мес, {l.allocationPercent}%, c {fmtDate(l.startedAt)}
                      {l.endedAt ? ` по ${fmtDate(l.endedAt)}` : ''}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="font-mono text-sm tabular-nums">{formatRub(l.costKopecks)}</span>
                    {canManage && (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-7 text-muted-foreground hover:text-destructive"
                        aria-label="Снять с проекта"
                        onClick={() => {
                          void projectFinanceRepository
                            .removeAssignment(pid, l.assignmentId)
                            .then(reload)
                            .catch((e) => toast.error((e as Error).message));
                        }}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}

          {canManage && (
            <AssignForm
              employees={activeEmployees}
              defaultStart={isoDay(project.createdAt)}
              onAssign={(input) =>
                projectFinanceRepository.assign(pid, input).then(reload)
              }
            />
          )}
        </CardContent>
      </Card>

      {/* Прочие расходы */}
      <LedgerCard
        title="Прочие расходы"
        items={finance.expenses.map((e) => ({
          id: e.id,
          left: expenseCategoryLabel(e.category) + (e.description ? ` · ${e.description}` : ''),
          date: e.incurredOn,
          amount: e.amountKopecks,
        }))}
        canManage={canManage}
        onDelete={(id) => projectFinanceRepository.deleteExpense(pid, id).then(reload)}
        addForm={
          canManage ? (
            <ExpenseForm onAdd={(input) => projectFinanceRepository.addExpense(pid, input).then(reload)} />
          ) : null
        }
        emptyText="Расходов нет."
      />

      {/* Доходы */}
      <LedgerCard
        title="Доходы"
        items={finance.incomes.map((i) => ({
          id: i.id,
          left: i.source ?? 'Доход',
          date: i.receivedOn,
          amount: i.amountKopecks,
        }))}
        canManage={canManage}
        onDelete={(id) => projectFinanceRepository.deleteIncome(pid, id).then(reload)}
        addForm={
          canManage ? (
            <IncomeForm onAdd={(input) => projectFinanceRepository.addIncome(pid, input).then(reload)} />
          ) : null
        }
        emptyText="Доходов нет."
        footnote="В будущем — автоимпорт из банка/платёжного сервиса."
      />

      {/* Видимость */}
      {canManage && (
        <Card>
          <CardContent className="flex items-center justify-between gap-3 py-4">
            <div>
              <p className="text-sm font-medium">Показывать финансы всем участникам</p>
              <p className="text-xs text-muted-foreground">
                По умолчанию финансы видит только владелец и админ.
              </p>
            </div>
            {(() => {
              const visibility = visibilityOverride ?? project.financeVisibility;
              const isMembers = visibility === 'members';
              return (
                <Button
                  variant={isMembers ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => {
                    const prev = visibility;
                    const next = isMembers ? 'owner' : 'members';
                    setVisibilityOverride(next); // оптимистично
                    void projectFinanceRepository
                      .setVisibility(pid, next)
                      .then(() =>
                        toast.success(
                          next === 'members' ? 'Видно всем участникам' : 'Видно только владельцу',
                        ),
                      )
                      .catch((e) => {
                        setVisibilityOverride(prev); // откат при ошибке
                        toast.error((e as Error).message);
                      });
                  }}
                >
                  {isMembers ? 'Включено' : 'Выключено'}
                </Button>
              );
            })()}
          </CardContent>
        </Card>
      )}
      </div>
    </div>
  );
}

function Stat({
  label,
  value,
  valueClass,
  hint,
}: {
  label: string;
  value: string;
  valueClass?: string;
  hint?: string;
}): React.ReactElement {
  return (
    <Card>
      <CardContent className="py-3">
        <p className="truncate text-2xs text-muted-foreground">{label}</p>
        {/* Сумма не обрезается многоточием: на телефоне в карточке ~130px, и «-11 795 990 ₽»
            превращалось в «-11 795 990…» — терялась сама цифра. Чуть меньше кегль на телефоне и
            перенос по необходимости вместо truncate. */}
        <p
          className={cn(
            'font-mono text-base font-semibold leading-snug tabular-nums [overflow-wrap:anywhere] sm:text-lg',
            valueClass,
          )}
          title={value}
        >
          {value}
        </p>
        {hint && <p className="truncate text-2xs text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  );
}

function AssignForm({
  employees,
  defaultStart,
  onAssign,
}: {
  employees: Employee[];
  defaultStart: string;
  onAssign: (input: { employeeId: string; allocationPercent: number; startedAt: string }) => Promise<void>;
}): React.ReactElement {
  const [employeeId, setEmployeeId] = useState<string | null>(null);
  const [percent, setPercent] = useState('100');
  const [start, setStart] = useState(defaultStart);
  const [saving, setSaving] = useState(false);
  const selected = employees.find((e) => e.id === employeeId);

  const submit = async (): Promise<void> => {
    if (!employeeId) {
      toast.error('Выберите сотрудника');
      return;
    }
    const alloc = Number(percent);
    if (!Number.isInteger(alloc) || alloc < 1 || alloc > 100) {
      toast.error('Доля — целое от 1 до 100');
      return;
    }
    setSaving(true);
    try {
      await onAssign({ employeeId, allocationPercent: alloc, startedAt: start });
      setEmployeeId(null);
      setPercent('100');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  if (employees.length === 0) {
    return (
      <p className="border-bs pbs-3 text-xs text-muted-foreground">
        Нет активных сотрудников. Добавьте их в{' '}
        <Link to="/profile" className="text-primary-ink hover:underline">профиле</Link>.
      </p>
    );
  }

  return (
    <div className="grid grid-cols-1 items-end gap-2 border-bs pbs-3 sm:flex sm:flex-wrap">
      <div className="space-y-1">
        <Label className="text-xs">Сотрудник</Label>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="outline"
              // flex (не inline-flex), иначе кнопка встаёт в строку с подписью «Сотрудник»,
              // а не под ней; h-9 — высота соседних полей «Доля %» и «С даты».
              className="flex h-9 min-h-9 w-full justify-start px-3 font-normal sm:h-9 sm:w-44"
            >
              <span className="truncate">{selected?.name ?? 'Выбрать…'}</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuRadioGroup value={employeeId ?? ''} onValueChange={setEmployeeId}>
              {employees.map((e) => (
                <DropdownMenuRadioItem key={e.id} value={e.id}>
                  {e.name}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:contents">
        <div className="space-y-1">
          <Label className="text-xs" htmlFor="alloc">Доля %</Label>
          <Input id="alloc" className="sm:w-20" value={percent} onChange={(e) => setPercent(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label className="text-xs" htmlFor="astart">С даты</Label>
          <Input id="astart" type="date" className="sm:w-40" value={start} onChange={(e) => setStart(e.target.value)} />
        </div>
      </div>
      <Button size="sm" className="w-full sm:h-9 sm:w-auto" onClick={() => void submit()} disabled={saving}>
        <Plus className="size-4" /> Назначить
      </Button>
    </div>
  );
}

type LedgerItem = { id: string; left: string; date: Date; amount: number };

function LedgerCard({
  title,
  items,
  canManage,
  onDelete,
  addForm,
  emptyText,
  footnote,
}: {
  title: string;
  items: LedgerItem[];
  canManage: boolean;
  onDelete: (id: string) => Promise<void>;
  addForm: React.ReactNode;
  emptyText: string;
  footnote?: string;
}): React.ReactElement {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {items.length === 0 ? (
          <p className="text-sm text-muted-foreground">{emptyText}</p>
        ) : (
          <ul className="divide-y">
            {items.map((it) => (
              <li key={it.id} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  <p className="truncate text-sm">{it.left}</p>
                  <p className="text-xs text-muted-foreground">{fmtDate(it.date)}</p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="font-mono text-sm tabular-nums">{formatRub(it.amount)}</span>
                  {canManage && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-7 text-muted-foreground hover:text-destructive"
                      aria-label="Удалить"
                      onClick={() => void onDelete(it.id).catch((e) => toast.error((e as Error).message))}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
        {addForm}
        {footnote && <p className="text-2xs text-muted-foreground/70">{footnote}</p>}
      </CardContent>
    </Card>
  );
}

// Категории расхода — коды из серверного ExpenseCategory (db/020). Раньше поле было свободным
// текстом с кодом «ads» по умолчанию, и в списке расходов строка начиналась с «ads · …».
const EXPENSE_CATEGORIES: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'ads', label: 'Реклама' },
  { value: 'infra', label: 'Хостинг' },
  { value: 'tools', label: 'Сервисы' },
  { value: 'time_tracking', label: 'Учёт времени' },
  { value: 'other', label: 'Прочее' },
];

// Старые записи могли сохранить произвольный текст — его показываем как есть.
function expenseCategoryLabel(category: string): string {
  return EXPENSE_CATEGORIES.find((c) => c.value === category)?.label ?? category;
}

function ExpenseForm({
  onAdd,
}: {
  onAdd: (input: { amountKopecks: number; category: string; description: string | null; incurredOn: string }) => Promise<void>;
}): React.ReactElement {
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState<string>('ads');
  const [desc, setDesc] = useState('');
  const [date, setDate] = useState(isoDay(new Date()));
  const [saving, setSaving] = useState(false);

  const submit = async (): Promise<void> => {
    const kop = rublesToKopecks(amount);
    if (kop <= 0) {
      toast.error('Введите сумму');
      return;
    }
    setSaving(true);
    try {
      await onAdd({ amountKopecks: kop, category, description: desc.trim() || null, incurredOn: date });
      setAmount('');
      setDesc('');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid grid-cols-2 items-end gap-2 border-bs pbs-3 sm:flex sm:flex-wrap">
      <div className="space-y-1">
        <Label className="text-xs" htmlFor="exp-amount">Сумма ₽</Label>
        <Input id="exp-amount" className="sm:w-28" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" />
      </div>
      <div className="space-y-1">
        <Label className="text-xs" htmlFor="exp-cat">Категория</Label>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              id="exp-cat"
              type="button"
              variant="outline"
              className="flex h-9 min-h-9 w-full justify-start px-3 font-normal sm:h-9 sm:w-28"
            >
              <span className="truncate">{expenseCategoryLabel(category)}</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuRadioGroup value={category} onValueChange={setCategory}>
              {EXPENSE_CATEGORIES.map((c) => (
                <DropdownMenuRadioItem key={c.value} value={c.value}>
                  {c.label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div className="space-y-1">
        <Label className="text-xs" htmlFor="exp-desc">Описание</Label>
        <Input id="exp-desc" className="sm:w-40" value={desc} onChange={(e) => setDesc(e.target.value)} />
      </div>
      <div className="space-y-1">
        <Label className="text-xs" htmlFor="exp-date">Дата</Label>
        <Input id="exp-date" type="date" className="sm:w-40" value={date} onChange={(e) => setDate(e.target.value)} />
      </div>
      <Button size="sm" className="col-span-2 w-full sm:h-9 sm:w-auto" onClick={() => void submit()} disabled={saving}>
        <Plus className="size-4" /> Добавить
      </Button>
    </div>
  );
}

function IncomeForm({
  onAdd,
}: {
  onAdd: (input: { amountKopecks: number; source: string | null; receivedOn: string }) => Promise<void>;
}): React.ReactElement {
  const [amount, setAmount] = useState('');
  const [source, setSource] = useState('');
  const [date, setDate] = useState(isoDay(new Date()));
  const [saving, setSaving] = useState(false);

  const submit = async (): Promise<void> => {
    const kop = rublesToKopecks(amount);
    if (kop <= 0) {
      toast.error('Введите сумму');
      return;
    }
    setSaving(true);
    try {
      await onAdd({ amountKopecks: kop, source: source.trim() || null, receivedOn: date });
      setAmount('');
      setSource('');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid grid-cols-2 items-end gap-2 border-bs pbs-3 sm:flex sm:flex-wrap">
      <div className="space-y-1">
        <Label className="text-xs" htmlFor="inc-amount">Сумма ₽</Label>
        <Input id="inc-amount" className="sm:w-28" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" />
      </div>
      <div className="col-span-2 space-y-1 sm:col-span-1">
        <Label className="text-xs" htmlFor="inc-source">Источник</Label>
        <Input id="inc-source" className="sm:w-48" value={source} onChange={(e) => setSource(e.target.value)} />
      </div>
      <div className="space-y-1">
        <Label className="text-xs" htmlFor="inc-date">Дата</Label>
        <Input id="inc-date" type="date" className="sm:w-40" value={date} onChange={(e) => setDate(e.target.value)} />
      </div>
      <Button size="sm" className="col-span-2 w-full sm:h-9 sm:w-auto" onClick={() => void submit()} disabled={saving}>
        <Plus className="size-4" /> Добавить
      </Button>
    </div>
  );
}
