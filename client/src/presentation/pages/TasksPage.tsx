import { RouteSkeleton } from '@/presentation/components/loading/LoadingLayouts';
import { useRememberSkeletonSize } from '@/presentation/hooks/useRememberSkeletonSize';
import { rememberedSkeletonSize } from '@/lib/loadingLayout';
import { PageLoadError } from '@/presentation/components/loading/PageLoadError';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Image as ImageIcon, Loader2, Paintbrush, Text } from 'lucide-react';
import { ProjectBreadcrumbs } from '@/presentation/layout/ProjectBreadcrumbs';
import { Button } from '@/components/ui/button';
import { TooltipProvider } from '@/components/ui/tooltip';
import { toast } from '@/components/ui/sonner';
import { cn } from '@/lib/utils';
import type { ProjectMember } from '@/domain/project/ProjectMembership';
import { useProject } from '@/presentation/hooks/useProject';
import { useContainer } from '@/infrastructure/di/container';
import { useUpdateProject } from '@/presentation/hooks/useUpdateProject';
import { ProjectBoardViews } from '@/presentation/components/tasks/views/ProjectBoardViews';
import { AutomationDialog } from '@/presentation/components/project/AutomationDialog';
import { EditableProjectTitle } from '@/presentation/components/project/EditableProjectTitle';
import { ProjectIconPicker } from '@/presentation/components/project/ProjectIconPicker';
import { MemberAvatarStack } from '@/presentation/components/project/MemberAvatarStack';
import { ProjectActionsMenu } from '@/presentation/components/project/ProjectActionsMenu';
import { ProjectSharePopover } from '@/presentation/components/project/ProjectSharePopover';
import { ProjectPublishedBanner } from '@/presentation/components/project/ProjectPublishedBanner';
import { ProjectGithubOnboardingBanner } from '@/presentation/components/project/ProjectGithubOnboardingBanner';
import { ProjectActivityButton } from '@/presentation/components/project/ProjectActivityButton';
import { HeaderCompletedTodayPill } from '@/presentation/components/stats/CompletedTodayPill';
import { useProjectBannersHidden } from '@/presentation/components/project/projectBannersSetting';
import { ProjectCover } from '@/presentation/components/project/ProjectCover';
import { ProjectDescription } from '@/presentation/components/project/ProjectDescription';
import { randomCover } from '@/presentation/components/project/coverGallery';
import { actionErrorMessage } from '@/lib/actionFeedback';
import { hasOwnerRights } from '@/domain/project/ProjectMembership';
import { useMediaQuery } from '@/presentation/hooks/useMediaQuery';
import { ProjectStatusNotice } from '@/presentation/components/project/ProjectStatusNotice';

// Ключ и чтение переключателя «Скрыть описание» — пер-проектные, живут вне компонента,
// чтобы их можно было звать из инициализатора состояния и при смене проекта в рендере.
const descriptionStoreKey = (projectId: string | undefined): string =>
  `pf:project-description-hidden:${projectId ?? ''}`;

function readDescriptionHidden(projectId: string | undefined): boolean {
  try {
    return localStorage.getItem(descriptionStoreKey(projectId)) === '1';
  } catch {
    return false;
  }
}

export function TasksPage(): React.ReactElement {
  const { projectId } = useParams<{ projectId: string }>();
  const { data, loading, notFound, error } = useProject(projectId ?? '');
  const {
    projectFinanceRepository,
    monitoringRepository,
    projectRepository,
    taskRepository,
    boardViewRepository,
  } = useContainer();
  // Глобальный тумблер «Скрыть плашки» («⋯» в правом верхнем углу страницы).
  const bannersHidden = useProjectBannersHidden();
  // Гейт видимости кнопки «Финансы»: дёргаем summary только чтобы проверить доступ.
  // Сумму больше не показываем (раньше был чип в шапке), сам блок Доход/Расход/Прибыль
  // живёт на странице /finance.
  const [financeVisible, setFinanceVisible] = useState(false);
  // Гейт кнопки «Мониторинг»: видна участникам — пробуем list, при 403 не показываем.
  const [monitoringVisible, setMonitoringVisible] = useState(false);
  // Число активных алертов — для бейджа на кнопке.
  const [monitoringAlerts, setMonitoringAlerts] = useState(0);
  const [automationOpen, setAutomationOpen] = useState(false);
  // Строка крошек вмещает подписи («Изменено …», «Поделиться», аватары) только от 1024px.
  const wideCrumbs = useMediaQuery('(min-width: 1024px)');
  // Телефон: описание проекта свёрнуто в строку-превью, пока его не открыли.
  const [descriptionOpen, setDescriptionOpen] = useState(false);
  // Окно активности открыто? Пока открыто — действия в шапке страницы прячем (они в окне).
  // Окно активности переживает перезагрузку страницы (sessionStorage пер-проект): открыто
  // до reload → открыто после. Восстанавливаем синхронно в инициализаторе useState.
  const activityStoreKey = `pf-activity-open:${projectId ?? ''}`;
  const [activityOpen, setActivityOpenRaw] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(activityStoreKey) === '1';
    } catch {
      return false;
    }
  });
  const setActivityOpen = (open: boolean): void => {
    setActivityOpenRaw(open);
    try {
      sessionStorage.setItem(activityStoreKey, open ? '1' : '0');
    } catch {
      /* sessionStorage недоступен */
    }
  };
  // Открыто ли окно задачи (overlay сверху) — тогда прячем верхние действия страницы
  // (Изменено/Поделиться/⋯), т.к. они дублируются в шапке самого окна. Сигнал — из TaskDrawer.
  const [taskDrawerOpen, setTaskDrawerOpen] = useState(false);
  useEffect(() => {
    const onDrawer = (e: Event): void => {
      const open = (e as CustomEvent<{ open?: boolean }>).detail?.open ?? false;
      setTaskDrawerOpen(open);
    };
    window.addEventListener('pf:task-drawer-open', onDrawer);
    return () => window.removeEventListener('pf:task-drawer-open', onDrawer);
  }, []);
  // Участники для аватар-стека в шапке (только совместные проекты).
  const [members, setMembers] = useState<ProjectMember[]>([]);
  // #3: описание можно скрыть/показать (Notion-style toggle над заголовком).
  // Состояние переживает перезагрузку и хранится ПЕР-ПРОЕКТ: скрыв описание в одном проекте,
  // пользователь не ждёт, что оно исчезнет во всех. localStorage, а не sessionStorage (как у
  // окна активности выше): «скрыл — значит скрыто» относится к проекту вообще, а не к вкладке.
  //
  // Хранит projectId вместе со значением и пересчитывается ПРЯМО В РЕНДЕРЕ при его смене:
  // страница не перемонтируется при переходе между проектами (маршрут тот же, меняется только
  // параметр), поэтому инициализатор useState отработал бы один раз и состояние протекло бы
  // из предыдущего проекта. Сброс эффектом дал бы кадр с чужим значением — описание мигало бы.
  const [descriptionState, setDescriptionState] = useState(() => ({
    projectId,
    hidden: readDescriptionHidden(projectId),
  }));
  if (descriptionState.projectId !== projectId) {
    setDescriptionState({ projectId, hidden: readDescriptionHidden(projectId) });
  }
  const descriptionHidden = descriptionState.hidden;
  const setDescriptionHidden = (hidden: boolean): void => {
    setDescriptionState({ projectId, hidden });
    try {
      localStorage.setItem(descriptionStoreKey(projectId), hidden ? '1' : '0');
    } catch {
      /* localStorage недоступен — состояние просто не переживёт перезагрузку */
    }
  };
  const [coverBusy, setCoverBusy] = useState(false);
  const [appearanceProject, setAppearanceProject] = useState<string | null>(null);
  const appearanceOpen = appearanceProject === projectId;
  const { submit: submitProject } = useUpdateProject();

  // Заголовок вкладки браузера = имя проекта (помогает ориентироваться в табах).
  useEffect(() => {
    if (data?.name) document.title = `${data.name} · ProjectsFlow`;
    return () => {
      document.title = 'ProjectsFlow';
    };
  }, [data?.name]);

  useEffect(() => {
    if (!projectId || !data) {
      setMembers([]);
      return;
    }
    let cancelled = false;
    void projectRepository
      .listMembers(projectId)
      .then((list) => {
        if (!cancelled) setMembers(list);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [projectId, data, projectRepository]);

  // Прогрев чтений доски, пока грузится сам проект: запросы идут параллельно с GET /projects/:id,
  // а ReadCache дедуплицирует и отдаст готовый ответ, когда смонтируется ProjectBoardViews / KanbanBoard.
  useEffect(() => {
    if (!projectId) return;
    void taskRepository.listForScreen(projectId, { latest: false }).catch(() => undefined);
    void boardViewRepository.list(projectId).catch(() => undefined);
    void projectRepository.getKanbanSettings(projectId).catch(() => undefined);
  }, [projectId, taskRepository, boardViewRepository, projectRepository]);

  // Трекинг просмотра проекта: fire-and-forget при открытии (сервер троттлит запись ~30 мин).
  useEffect(() => {
    if (!projectId) return;
    void projectRepository.recordProjectView(projectId).catch(() => undefined);
  }, [projectId, projectRepository]);

  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    projectFinanceRepository
      .getSummary(projectId)
      .then(() => { if (!cancelled) setFinanceVisible(true); })
      .catch(() => { /* нет доступа — кнопку не показываем */ });
    monitoringRepository
      .listServers(projectId)
      .then(() => { if (!cancelled) setMonitoringVisible(true); })
      .catch(() => { /* нет доступа — кнопку не показываем */ });
    monitoringRepository
      .listAlerts(projectId, true)
      .then((a) => { if (!cancelled) setMonitoringAlerts(a.length); })
      .catch(() => { /* нет доступа — без бейджа */ });
    return () => { cancelled = true; };
  }, [projectId, projectFinanceRepository, monitoringRepository]);

  // Плашки проекта приходят отдельными запросами после данных проекта. Пока они не
  // ответили, их место держит высота с прошлого визита — доска ниже не прыгает. Высоты
  // шапки и плашек запоминаются для скелетона следующей загрузки (только размеры).
  const bannersRef = useRef<HTMLDivElement>(null);
  const coverRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  const [settledBanners, setSettledBanners] = useState<Record<string, true>>({});
  const settleBanner = useCallback((key: string): void => {
    setSettledBanners((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
  }, []);
  // Гость общего проекта (db/182) ведёт задачи, но не настраивает проект и не приглашает.
  const canEditProject = data ? (hasOwnerRights(data.role) || data.role === 'editor') && !data.guest : false;
  const onboardingShown = Boolean(data) && !bannersHidden && !data?.isInbox && canEditProject;
  const bannersSettled =
    Boolean(data) &&
    (!onboardingShown || settledBanners[`${data?.id}:onboarding`] === true) &&
    (bannersHidden || settledBanners[`${data?.id}:published`] === true);
  const sizeScope = data ? `project:${data.id}` : null;
  const sizeDeps = [data?.id, bannersSettled, Boolean(data?.coverUrl)];
  useRememberSkeletonSize(bannersSettled ? sizeScope : null, 'project-banners', [bannersRef], sizeDeps);
  useRememberSkeletonSize(bannersSettled ? sizeScope : null, 'project-head', [bannersRef, coverRef, headRef], sizeDeps);
  const reservedBanners = sizeScope && !bannersSettled ? rememberedSkeletonSize(sizeScope, 'project-banners') : null;

  if (loading) return <RouteSkeleton />;
  if (error) return <PageLoadError />;

  if (notFound || !data) {
    return (
      <div className="grid h-full place-items-center p-6">
        <div className="max-w-md space-y-4 text-center">
          <h1 className="font-serif text-2xl font-semibold">Проект не&nbsp;найден</h1>
          <Button asChild variant="outline">
            <Link to="/">На&nbsp;главную</Link>
          </Button>
        </div>
      </div>
    );
  }

  const canEdit = canEditProject;
  // The board itself is task work, which a guest of a shared project does (GUEST_ACTIONS on
  // the server: create/update/move tasks); only views, columns and automation stay closed.
  const canEditTasks = hasOwnerRights(data.role) || data.role === 'editor';
  // Блок описания рендерим, только когда он реально что-то показывает. У редактора это всегда
  // так: пустое поле — это плейсхолдер «Добавьте описание проекта…», т.е. сам способ описание
  // завести. А наблюдателю ProjectDescription при пустом описании возвращает null, и обёртка
  // оставляла бы 12px мёртвого mt перед вкладками. Эталонные 40px (sm:pb-10 ниже) считаются
  // от НИЖНЕГО ВИДИМОГО элемента шапки, поэтому невидимых узлов внутри неё быть не должно.
  const descriptionVisible =
    !descriptionHidden && (canEdit || (data.description ?? '').trim().length > 0);
  // Телефон: строка-превью вместо поля, пока описание не открыли (или не правят «Оформлением»).
  const descriptionPreview = !descriptionOpen && !appearanceOpen && (data.description ?? '').trim().length > 0;
  const openDescription = (): void => {
    setDescriptionOpen(true);
    // Поле правки — сразу в фокус; наблюдателю просто показываем текст целиком.
    requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('textarea[data-project-description]')?.focus());
  };
  const addRandomCover = async (): Promise<void> => {
    if (coverBusy) return;
    setCoverBusy(true);
    try {
      await submitProject(data.id, { coverUrl: randomCover() });
    } catch (error) {
      toast.error(actionErrorMessage(error, 'Не удалось добавить обложку'));
    } finally {
      setCoverBusy(false);
    }
  };

  // Действия проекта (участники · Поделиться · ⋯) — один набор, рендерится и в шапке страницы,
  // и в правом верхнем углу окна активности (Notion-style).
  const projectActions = (compact = false) => (
    <>
      {!compact && members.length > 1 && (
        <MemberAvatarStack
          members={members}
          canInvite={canEditProject}
          ownerId={data.ownerId}
        />
      )}
      <ProjectSharePopover
        project={data}
        members={members}
        canInvite={canEditProject}
        isOwner={hasOwnerRights(data.role)}
        compact={compact}
      />
      <ProjectActionsMenu
        project={data}
        mode="tasks"
        financeVisible={financeVisible}
        monitoringVisible={monitoringVisible}
        monitoringAlerts={monitoringAlerts}
        onOpenAutomation={() => setAutomationOpen(true)}
        onOpenTaskFromHistory={() => setActivityOpen(false)}
        compact={compact}
      />
    </>
  );

  // Notion top-alignment: строка крошек (min-h-11, по центру, прижата к верху) встаёт на
  // одну горизонталь со свитчером пространства в сайдбаре; тело — комфортные отступы ниже.
  return (
    // min-h-full (не h-full): страница растёт по контенту, вертикально скроллит её родительский
    // <main overflow-y-auto> целиком (Notion single-scroll — доска не скроллится отдельно).
    <div className="flex min-h-full min-w-0 flex-col" data-pf-project-page>
      {/* Мобильная строка проекта (имя + активность/Поделиться/⋯) НЕ закреплена: над ней и так
          висит шапка приложения, а при листании доски сверху закрепляется шапка колонки —
          третья липкая полоса отнимала у карточек ещё 48px экрана. Строка уезжает вместе со
          страницей и возвращается при прокрутке вверх. */}
      {/* Название здесь не повторяем: оно стоит крупным заголовком сразу ниже. Слева — крошки
          «Проекты › раздел»: тап по первой открывает список проектов, по второй — разделы
          этого проекта (обзор, база знаний, финансы), без похода в меню. */}
      <div id="pf-project-mobile-header" className="flex min-h-12 items-center justify-between gap-2 bg-background pe-4 ps-2.5 sm:hidden">
        <ProjectBreadcrumbs
          projectId={data.id}
          projectName={data.name}
          projectIcon={data.icon}
          view="board"
          compact
        />
        <TooltipProvider delayDuration={550}>
          <div className="flex shrink-0 items-center gap-0.5">
            <ProjectActivityButton
              projectId={data.id}
              actions={projectActions(true)}
              open={activityOpen}
              onOpenChange={setActivityOpen}
              compact
            />
            {projectActions(true)}
          </div>
        </TooltipProvider>
      </div>
      {/* Хлебные крошки прячем на мобиле: имя проекта дублируется в заголовке ниже,
          навигация — в нижнем таб-баре/drawer. Это возвращает вертикальное место канбану.
          z-40: выше sticky-ячеек таблицы (gutter/frozen-title z-20) — иначе при
          вертикальном скролле строки рисуются ПОВЕРХ крошек/плашек. */}
      <div
        id="pf-project-crumbs"
        // Дизайн C4: строка крошек 44px с линией снизу — как у всех страниц (PageTopBar).
        className="pf-sticky-surface sticky inset-bs-0 z-40 hidden h-11 items-center justify-between gap-2 border-be bg-background px-2.5 sm:flex"
      >
        <ProjectBreadcrumbs
          projectId={data.id}
          projectName={data.name}
          projectIcon={data.icon}
          view="board"
        />
        {/* #1: действия проекта — в строке крошек, по правому краю (Notion top-right). */}
        <TooltipProvider delayDuration={550}>
          <div
            className={cn(
              // При активности блок полностью выпадает из layout; при окне задачи сохраняем
              // прежнее плавное скрытие, потому что его шапка живёт отдельным overlay.
              'flex shrink-0 items-center gap-0.5 transition-opacity duration-200',
              activityOpen && 'hidden',
              !activityOpen && taskDrawerOpen && 'pointer-events-none opacity-0',
            )}
          >
            {/* Счётчик «выполнено сегодня» — первым в правой группе строки крошек: в потоке,
                а не поверх страницы (раньше висел fixed и закрывал кнопки обложки). */}
            <HeaderCompletedTodayPill className="me-1.5" />
            {/* Активность/аналитика проекта. */}
            {/* Кнопка «Изменено …» открывает окно активности; ему же отдаём действия,
                чтобы они были в правом верхнем углу окна (Notion-style). Пока окно открыто —
                и кнопку «Изменено», и действия шапки прячем (они уже внутри окна).
                Уже 1024px (планшет, окно с панелью) — значками, как в мобильной шапке:
                «Изменено 3 ч назад», аватары и «Поделиться» занимали почти всю строку, и
                крошки «Проекты › Проект» уезжали под счётчик «сделано сегодня». */}
            <ProjectActivityButton
              projectId={data.id}
              actions={projectActions(!wideCrumbs)}
              open={activityOpen}
              onOpenChange={setActivityOpen}
              compact={!wideCrumbs}
            />
            {projectActions(!wideCrumbs)}
          </div>
        </TooltipProvider>
      </div>
      {/* Синяя плашка «проект опубликован» (Notion-style, закрываемая) — ПОД крошками,
          тоже закреплена при скролле (сразу под sticky-строкой крошек, top-11 = её высота).
          shiftForOverlay: контент центрируется в видимой области, когда открыто окно задачи. */}
      {/* Контейнер рендерится ВСЕГДА, даже когда плашки скрыты тумблером «⋯ → Скрыть
          плашки»: его высоту наблюдают ResizeObserver'ы липких офсетов (useBoardStickyTop,
          TableView). Если убрать сам узел, наблюдатели потеряли бы цель и шапки колонок
          остались бы на старом офсете. Пустой контейнер честно даёт высоту 0. */}
      {/* На телефоне плашки НЕ закреплены — уезжают вместе со страницей: закреплённая плашка
          в 120–140px вместе с шапками оставляла доске меньше половины экрана. Липкие офсеты
          считают плашку, только когда она реально sticky (stickyStackHeight).
          bg-background — непрозрачная подложка под полупрозрачными плашками: иначе на
          десктопе уезжающие под закреплённую плашку карточки просвечивали сквозь её текст. */}
      <div
        ref={bannersRef}
        id="pf-sticky-banners"
        style={reservedBanners ? { minHeight: reservedBanners } : undefined}
        className={cn(
          'relative z-[35] isolate bg-background sm:sticky sm:inset-bs-11',
          // pf-sticky-surface рисует тень при скролле — у пустого (0px) контейнера она
          // выродилась бы в лишнюю линию под крошками, поэтому класс только когда есть контент.
          !bannersHidden && 'pf-sticky-surface',
        )}
      >
        {!bannersHidden && !data.isInbox && canEdit && (
          <ProjectGithubOnboardingBanner
            onSettled={() => settleBanner(`${data.id}:onboarding`)}
            projectId={data.id}
            projectName={data.name}
            gitRepoUrl={data.gitRepoUrl}
            shiftForOverlay
          />
        )}
        {!bannersHidden && (
          <ProjectPublishedBanner
            projectId={data.id}
            shiftForOverlay
            onSettled={() => settleBanner(`${data.id}:published`)}
          />
        )}
      </div>

      {/* #3: обложка проекта — во всю ширину, над заголовком (если задана). */}
      {data.coverUrl && (
        <div ref={coverRef}>
          <ProjectCover
            projectId={data.id}
            coverUrl={data.coverUrl}
            coverPosition={data.coverPosition}
            canEdit={canEdit}
          />
        </div>
      )}

      {/* Тело страницы: крупный заголовок с большими отступами по краям (Notion-style).
          flex-1 без min-h-0 — тело заполняет экран при коротком контенте и растёт при длинном. */}
      <div className="flex min-w-0 flex-1 flex-col px-4 pbe-10 sm:px-14 sm:pbe-12 lg:px-24">
      {/* #2: заголовок проекта — крупный, с большим отступом сверху и по бокам (как в Notion).
          При наведении на «шапку» — панель: добавить обложку / скрыть-показать описание (#3). */}
      <div
        ref={headRef}
        className={cn(
          // Вертикальный ритм Notion (десктоп, MEASURED.md §2): низ строки крошек → верх
          // названия = 36px; низ ПОСЛЕДНЕГО ВИДИМОГО элемента шапки → ряд вкладок = 12px.
          //
          // Прежние 40px здесь были ошибкой чтения эталона: 40 — это расстояние от низа
          // ТЕКСТА названия до вкладок, и в него уже входит строка описания (заголовочный
          // блок Notion — 66px: название 38 + описание 28, дальше 12px до вкладок).
          // Мы же ставили 40px ПОСЛЕ описания, и зазор выходил вдвое больше нотионовского.
          // Сам ряд вкладок верхнего отступа не имеет, так что зазор целиком задаётся здесь.
          'group/head flex shrink-0 flex-col pbe-3 pbs-2 sm:block sm:pbe-3',
          // Верхний отступ зависит от того, что стоит ВЫШЕ блока.
          //  • Без обложки сверху строка крошек (h-11). Ряд «Добавить обложку/описание» в
          //    Notion живёт ВНУТРИ 36px-зазора, а не раздвигает контент: 4 (pt-1) + 28 (ряд)
          //    + 4 (mb-1) = 36. Без права редактирования ряда нет — все 36px даёт pt-9.
          //  • С обложкой сверху full-bleed картинка, у неё нет собственного нижнего отступа,
          //    и те же 4px читаются как слипание кнопок с кромкой фото. Эталон снят со
          //    страницы БЕЗ обложки, числа для этого случая в MEASURED.md нет — берём 16px до
          //    ряда (pt-4, значение до перехода на нотионовский ритм) и держим название на
          //    той же горизонтали, когда ряда нет: 16 + 28 + 4 = 48 (pt-12).
          data.coverUrl
            ? (canEdit ? 'sm:pbs-4' : 'sm:pbs-12')
            : (canEdit ? 'sm:pbs-1' : 'sm:pbs-9'),
        )}
      >
        {canEdit && (
          // Mobile appearance tools expand on demand; desktop tools keep their hover behavior.
          // Высота ряда на десктопе — ровно 28px как в Notion (y=48, h=28); снизу зазор 4px
          // (sm:mb-1), сверху — отступ обёртки (4px над крошками, 16px под обложкой, см. выше).
          // Обе кнопки внутри (HeadToolButton и ProjectIconPicker variant="head") приведены к
          // той же 28px-высоте, иначе их ховер-подложки вылезали бы из ряда разной высотой.
          // Mobile labels stay on one line in a row that grows with its touch targets.
          // Скрытие — по-прежнему через opacity, чтобы появление по ховеру не дёргало вёрстку.
          <div
            id="pf-project-appearance"
            className={cn(
              'order-2 mbs-1 min-w-0 flex-wrap items-center gap-1 transition-opacity duration-150 sm:mbe-1 sm:mbs-0 sm:flex sm:h-7 sm:flex-nowrap sm:opacity-0 sm:focus-within:opacity-100 sm:group-hover/head:opacity-100',
              appearanceOpen ? 'flex' : 'hidden',
            )}
          >
            {!data.icon && (
              <ProjectIconPicker projectId={data.id} icon={data.icon} variant="head" />
            )}
            {!data.coverUrl && (
              <HeadToolButton onClick={() => void addRandomCover()} disabled={coverBusy} aria-label="Добавить обложку">
                {coverBusy ? (
                  <Loader2 className="size-4 motion-safe:animate-spin motion-reduce:animate-none" />
                ) : (
                  <ImageIcon className="size-4" />
                )}
                <span className="sm:hidden">{coverBusy ? 'Добавляем…' : 'Обложка'}</span>
                <span className="hidden sm:inline">{coverBusy ? 'Добавляем…' : 'Добавить обложку'}</span>
              </HeadToolButton>
            )}
            <HeadToolButton onClick={() => setDescriptionHidden(!descriptionHidden)} aria-label={descriptionHidden ? 'Показать описание' : 'Скрыть описание'} aria-pressed={!descriptionHidden}>
              <Text className="size-4" />
              <span className="sm:hidden">Описание</span>
              <span className="hidden sm:inline">{descriptionHidden ? 'Показать описание' : 'Скрыть описание'}</span>
            </HeadToolButton>
          </div>
        )}
        {/* Инлайн-иконка (квадрат) — ТОЛЬКО когда иконка задана, иначе название начинается
            строго слева без отступа (пустой триггер больше не занимает место).
            titleRow — иконка в одном ряду с названием: на десктопе её сторона равна строке
            названия (38.4px), поэтому высоту ряда задаёт название, а не иконка. Без флага
            ряд был бы 48px по иконке и весь ритм ниже уезжал на 9.6px (MEASURED.md §2). */}
        <div className="flex min-w-0 items-center gap-2">
          {data.icon && <ProjectIconPicker projectId={data.id} icon={data.icon} big titleRow />}
          <EditableProjectTitle projectId={data.id} name={data.name} />
          {canEdit && (
            <Button
              variant="ghost"
              size="icon"
              className="shrink-0 rounded-lg text-muted-foreground sm:hidden"
              aria-label="Оформление проекта"
              aria-expanded={appearanceOpen}
              aria-controls="pf-project-appearance"
              onClick={() => setAppearanceProject(appearanceOpen ? null : data.id)}
            >
              <Paintbrush className="size-4" />
            </Button>
          )}
        </div>
        {descriptionVisible && (
          // #1: небольшой левый отступ (pl-3 ≈ 12px) — описание чуть отодвинуто от края (как в
          // Notion), не прижато вплотную под иконку.
          // #2: max-w — правый край описания заканчивается «чуть дальше центра» (как в Notion),
          // а не тянется во всю ширину. Канбан ниже при этом остаётся полноширинным.
          // #3: на десктопе верхнего отступа НЕТ — в Notion описание примыкает к названию
          // вплотную (строка описания начинается ровно на нижней кромке названия, y=118),
          // а весь зазор до вкладок живёт в нижнем паддинге блока. На мобиле оставляем
          // mt-2.5: там название набрано мельче и слипание читается хуже.
          <div
            className={cn('order-1 mbs-1 max-w-3xl sm:mbs-0 sm:ps-3', !(data.description ?? '').trim() && !appearanceOpen && 'hidden sm:block')}
            // Телефон: превью уходит, как только поле теряет фокус.
            onBlurCapture={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDescriptionOpen(false);
            }}
          >
            {/* Телефон: описание — одной строкой мелким вторичным текстом, нажатие раскрывает
                его целиком (и поле правки). Поле набрано 16px, чтобы iOS не увеличивал
                страницу при фокусе, и две такие строки отодвигали доску ещё на 52px. */}
            {descriptionPreview && (
              <div
                role="button"
                tabIndex={0}
                onClick={openDescription}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    openDescription();
                  }
                }}
                className="line-clamp-1 cursor-text text-meta text-muted-foreground sm:hidden"
                data-pf-project-description-preview
              >
                {(data.description ?? '').trim()}
              </div>
            )}
            <div className={cn(descriptionPreview && 'max-sm:hidden')}>
              <ProjectDescription projectId={data.id} description={data.description} canEdit={canEdit} />
            </div>
          </div>
        )}
      </div>

      <ProjectStatusNotice project={data} canManage={canEditProject} />

      {/* key={data.id} — при переключении проекта доска полностью пересоздаётся. Иначе
          состояние inline-композера (composingStatus + открытый композер) переживало бы смену
          проекта и «протекало» бы черновиком в storage нового проекта (кнопка «Восстановить»
          вылезала в чужом проекте). Inbox-доска уже монтируется с key (см. InboxPage). */}
      {/* Вью доски (Notion-style): вкладки Доска/Таблица/Список/Календарь + польз. вью.
          Канбан внутри — тот же KanbanBoard с теми же пропсами (key переживает контейнер). */}
      <ProjectBoardViews
        key={data.id}
        projectId={data.id}
        projectName={data.name}
        memberCount={data.memberCount}
        canEdit={canEditTasks}
        canManage={canEditProject}
        onOpenAutomation={() => setAutomationOpen(true)}
        // Full-bleed: доска и её нижний горизонтальный скролл во всю ширину окна (по краям
        // обложки/плашки). Первая колонка отступает как тело страницы (px-4/14/24), последняя
        // доходит до правого края; при скролле колонки уезжают влево до самого края.
        bleedNegClass="-mx-4 sm:-mx-14 lg:-mx-24"
        bleedPadClass="ps-4 sm:ps-14 lg:ps-24"
      />

      <AutomationDialog
        open={automationOpen}
        onOpenChange={setAutomationOpen}
        projectId={data.id}
        hasDispatcher={data.dispatcherUserId !== null}
        multiTaskWorker={data.multiTaskWorker}
      />
      </div>
    </div>
  );
}

// Мелкая ghost-кнопка панели над заголовком (добавить обложку / скрыть описание).
// sm:min-h-7 + sm:py-0 — кнопка ровно 28px, как ряд-контейнер (sm:h-7) и как Notion.
// Mobile controls use 44px touch targets and short, single-line labels.
function HeadToolButton({
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement>): React.ReactElement {
  return (
    <button
      type="button"
      className="inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:cursor-wait disabled:opacity-60 sm:min-h-7 sm:rounded-md sm:py-0 sm:text-[13px] [&>svg]:shrink-0"
      {...props}
    >
      {children}
    </button>
  );
}

