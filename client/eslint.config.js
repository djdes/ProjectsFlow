import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import boundaries from 'eslint-plugin-boundaries';
import jsxA11yX from 'eslint-plugin-jsx-a11y-x';
import tseslint from 'typescript-eslint';
import { defineConfig, globalIgnores } from 'eslint/config';

// Shared by the border rules below (see the comments there).
const BORDER_SHADE = '/(^|[\\s:])(border|divide)-border\\/\\d/';
const BORDER_PALETTE = '/(^|[\\s:])border-(gray|slate|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\\d/';
const BORDER_RULES = [
  ...[`Literal[value=${BORDER_SHADE}]`, `TemplateElement[value.raw=${BORDER_SHADE}]`].map((selector) => ({
    selector,
    message: 'Одна линия на тему: border-border без прозрачности (/NN). Мягче нужна — правь токен --border.',
  })),
  ...[`Literal[value=${BORDER_PALETTE}]`, `TemplateElement[value.raw=${BORDER_PALETTE}]`].map((selector) => ({
    selector,
    message: 'Палитру Tailwind для рамок не используем: цвет = смысл (border-primary, border-destructive…) или border-border.',
  })),
];
const CHAT_BORDER = '/(^|[\\s:])border(-(s|e|bs|be|x|y|2|input|border))?(\\s|$)/';
const CHAT_FILES = [
  'src/presentation/components/tasks/WorkerChatMessage.tsx',
  'src/presentation/components/tasks/WorkerResultMessage.tsx',
  'src/presentation/components/tasks/CommentBody.tsx',
  'src/presentation/components/tasks/TaskDrawerComposer.tsx',
  'src/presentation/components/ai/AiComposer.tsx',
  'src/presentation/chat/ChatComposer.tsx',
  'src/presentation/notifications/NotificationQuote.tsx',
];

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    plugins: {
      boundaries,
    },
    languageOptions: {
      globals: globals.browser,
    },
    settings: {
      // РЕЗОЛВЕР (A1): без него boundaries не резолвит ни alias `@/`, ни relative-импорты
      // .ts без расширения — все импорты становились «unknown» и element-types НЕ работал
      // (правило молча не срабатывало никогда). TS-резолвер читает tsconfig `paths`.
      'import/resolver': {
        typescript: { project: './tsconfig.app.json' },
      },
      // Описываем слои чистой архитектуры.
      // Каждый элемент — слой; "pattern" = пути от ./src,
      // "mode" = "folder" значит "файл считается частью слоя по родительской папке".
      // ВАЖНО: более специфичный `infrastructure/di` идёт ПЕРЕД `infrastructure/*`,
      // иначе di-файлы матчатся как обычный infrastructure.
      'boundaries/elements': [
        { type: 'domain', pattern: 'src/domain/*' },
        { type: 'application', pattern: 'src/application/*' },
        // file-mode: матчит и файлы прямо в di/ (container.tsx), и вложенные. Стоит
        // ПЕРЕД infrastructure — иначе di-файлы уедут в общий infrastructure-элемент.
        { type: 'di', pattern: 'src/infrastructure/di/**/*', mode: 'file' },
        { type: 'infrastructure', pattern: 'src/infrastructure/*' },
        { type: 'presentation', pattern: 'src/presentation/*' },
        { type: 'shared', pattern: 'src/lib/*' },
        { type: 'ui-kit', pattern: 'src/components/*' },
        { type: 'styles', pattern: 'src/styles/*' },
        { type: 'entrypoint', pattern: 'src/main.tsx', mode: 'file' },
      ],
      'boundaries/include': ['src/**/*'],
    },
    rules: {
      // react-refresh правило слишком строго: ругается на любой не-компонентный экспорт.
      // У нас в одних файлах живут провайдеры + хуки/контексты (CurrentUserProvider, ThemeProvider)
      // и shadcn-примитивы экспортируют compound API. Отключаем.
      'react-refresh/only-export-components': 'off',
      // react-hooks@7 ввёл строгое правило против setState внутри useEffect.
      // Каноничные паттерны (загрузить async-данные, инициализировать форму из async-источника)
      // оно ломает. Включим обратно, когда мигрируем на use()/useSyncExternalStore.
      'react-hooks/set-state-in-effect': 'off',
      // react-hooks@7 immutability rule слишком строго трактует наши паттерны
      // (например, использование state-переменной внутри async-callback). Отключаем.
      'react-hooks/immutability': 'off',
      // Главное правило: однонаправленные зависимости между слоями.
      'boundaries/element-types': [
        'error',
        {
          default: 'disallow',
          rules: [
            // domain не может импортировать ничего из других слоёв
            { from: 'domain', allow: ['domain'] },
            // application видит только domain
            { from: 'application', allow: ['domain', 'application'] },
            // infrastructure реализует порты application, тянет domain + shared (@/lib/HttpError)
            { from: 'infrastructure', allow: ['domain', 'application', 'infrastructure', 'shared'] },
            // DI-контейнер — единственный «мост»: собирает моки/http-адаптеры и отдаёт
            // use-case'ы наружу. Ему можно всё, что реализует порты + shared.
            { from: 'di', allow: ['domain', 'application', 'infrastructure', 'di', 'shared'] },
            // presentation видит application/domain + shared/ui-kit + di-мост. НЕ infrastructure/* напрямую.
            {
              from: 'presentation',
              allow: ['domain', 'application', 'presentation', 'shared', 'ui-kit', 'di'],
            },
            // ui-kit (shadcn) использует shared/lib (cn helper) и React/Radix. Плюс несколько
            // примитивов потребляют app-провайдеры (Toaster→useTheme, SegmentedControl→useMotion,
            // auto-grow-textarea→useAutoGrowTextarea) — сознательный shadcn-компромисс, поэтому
            // presentation в allow. Важные направления (domain/application/infra чистота) остаются строгими.
            { from: 'ui-kit', allow: ['shared', 'ui-kit', 'presentation'] },
            // shared/lib — листовой слой
            { from: 'shared', allow: ['shared'] },
            // entrypoint собирает всё
            {
              from: 'entrypoint',
              allow: [
                'domain',
                'application',
                'infrastructure',
                'di',
                'presentation',
                'shared',
                'ui-kit',
                'styles',
              ],
            },
          ],
        },
      ],
      // Дополнительный запрет: внутри presentation нельзя импортировать infrastructure/mock/*
      // напрямую. DI-контейнер (infrastructure/di/container) — единственная разрешённая точка входа.
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@/infrastructure/mock/*', '@/infrastructure/http/*'],
              message:
                'Не импортируй конкретные адаптеры из presentation. Используй use-case через useContainer().',
            },
          ],
        },
      ],
      // Точечно разрешаем DI-контейнеру быть мостом
      'boundaries/no-unknown': 'off',
      'boundaries/no-unknown-files': 'off',
    },
  },
  // У DI-контейнера (infrastructure/di) есть право знать про моки — это его работа
  {
    files: ['src/infrastructure/di/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': 'off',
    },
  },
  // Хук CurrentUserProvider обращается к DI-контейнеру (это часть presentation, но единственная разрешённая точка)
  {
    files: ['src/presentation/**/*.{ts,tsx}', 'src/main.tsx'],
    rules: {
      // presentation может импортировать из @/infrastructure/di — это явный DI-мост
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@/infrastructure/mock/*', '@/infrastructure/http/*'],
              message:
                'Не импортируй конкретные адаптеры из presentation. Используй use-case через useContainer().',
            },
          ],
        },
      ],
    },
  },
  // Доступность (jsx-a11y-x: форк eslint-community, поддерживает ESLint 10; оригинальный jsx-a11y — нет).
  {
    files: ['src/**/*.tsx'],
    ...jsxA11yX.configs.recommended,
    rules: {
      ...jsxA11yX.configs.recommended.rules,
      // autoFocus намеренный: поля в диалогах и панелях фокусируются при открытии.
      'jsx-a11y-x/no-autofocus': 'off',
      // label оборачивает shadcn/Radix-контролы (<Checkbox>, <Switch>…), которые правило
      // не видит как поле ввода без явного списка. Дефолты (assert/depth) сохранены.
      'jsx-a11y-x/label-has-associated-control': [
        'error',
        {
          assert: 'either',
          depth: 4,
          controlComponents: ['Checkbox', 'Input', 'RadioGroupItem', 'Switch', 'Textarea'],
        },
      ],
    },
  },
  // Рамки (2026-11-21, «рамки как в Claude»): одна линия на тему — `border-border`. Оттенки
  // `border-border/NN` и палитра Tailwind для рамок снова раздробили бы интерфейс на клетки.
  {
    files: ['src/**/*.tsx'],
    rules: {
      'no-restricted-syntax': ['error', ...BORDER_RULES],
    },
  },
  // Комментарии, ответы и чат — без рамок вовсе: пузыри и поле ввода держатся заливкой.
  {
    files: CHAT_FILES,
    rules: {
      'no-restricted-syntax': [
        'error',
        ...BORDER_RULES,
        ...[`Literal[value=${CHAT_BORDER}]`, `TemplateElement[value.raw=${CHAT_BORDER}]`].map((selector) => ({
          selector,
          message: 'В комментариях и чате рамок нет — отделяй заливкой (bg-muted, bg-primary-soft) и скруглением.',
        })),
      ],
    },
  },
]);
