import { memo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkBreaks from 'remark-breaks';
import rehypeRaw from 'rehype-raw';
import rehypeSanitize from 'rehype-sanitize';
import { SANITIZE_SCHEMA, applyInlineMarkSyntax } from './markdownSchema';
import { cn } from '@/lib/utils';

// Общий рендер markdown (GFM + перенос строк + безопасный html). Используется для
// пользовательского ввода в мульти-юзер-проектах (описания задач, комментарии,
// текст ассистента), поэтому санитизация обязательна: rehype-raw парсит сырой html,
// rehype-sanitize вырезает XSS (script / on*-атрибуты / javascript:). Порядок плагинов
// важен: raw → sanitize. remark-breaks превращает одиночный перенос строки в <br>,
// чтобы сохранить разметку как её набрал автор (поведение прежнего whitespace-pre-wrap).
//
// Защита от «разъезжания» вёрстки: контент НЕ должен расширять родителя по горизонтали —
// длинные слова/ссылки переносятся (overflow-wrap), а блоки кода и таблицы скроллятся
// внутри своего бокса (overflow-x-auto), а не толкают layout наружу. min-w-0 позволяет
// компоненту ужиматься, когда он живёт во flex/grid-родителе.
const BASE_PROSE = cn(
  'prose prose-sm dark:prose-invert max-w-none min-w-0 break-words [overflow-wrap:anywhere]',
  // компактнее дефолтного prose: меньше отступы у блоков
  'prose-p:my-1 prose-pre:my-2 prose-headings:mbs-2 prose-headings:mbe-1 prose-ul:my-1 prose-ol:my-1',
  // overflow-guard: код/таблицы скроллятся внутри себя, картинки не вылезают за ширину
  'prose-pre:max-w-full prose-pre:overflow-x-auto prose-img:max-w-full prose-img:h-auto',
  // блок-картинка: небольшой симметричный отступ (prose по умолчанию даёт ~2em)
  '[&_figure]:my-2 [&_figure]:flex [&_figure]:flex-col [&_figure]:items-start [&_figure_img]:my-0',
  '[&_table]:block [&_table]:w-fit [&_table]:max-w-full [&_table]:overflow-x-auto',
  // инлайн-код: typography дорисовывает обратные кавычки через ::before/::after и делает
  // код жирным — убираем; вместо этого лёгкая подложка обычного веса (токен muted, обе темы).
  // Блоки кода (pre > code) не трогаем: подложка у них своя, на pre.
  '[&_code]:before:content-none [&_code]:after:content-none',
  '[&_:not(pre)>code]:rounded [&_:not(pre)>code]:bg-muted [&_:not(pre)>code]:px-1 [&_:not(pre)>code]:py-px',
  '[&_:not(pre)>code]:font-mono [&_:not(pre)>code]:text-[0.875em] [&_:not(pre)>code]:font-normal',
  // GFM-чеклист (`- [ ] пункт`): маркер пункта — сам чекбокс. Без этого prose рисовал ещё и
  // точку списка, и у каждого пункта было два маркера «• ☐» (карточки доски, «Входящие»).
  '[&_ul.contains-task-list]:list-none [&_ul.contains-task-list]:ps-0 [&_li.task-list-item]:ps-0',
);

// memo: полный remark/rehype-парсинг синхронный и дорогой; на досках он висит в каждой
// карточке. Пропсы примитивны (children/className — строки, onCheckboxToggle обычно undefined),
// поэтому shallow-compare реально отсекает перепарс, когда тело не менялось (главный виновник
// «тап через секунды»: при активном воркере рефетч задач ре-рендерил карточки, и каждая
// перепарсивала markdown заново). См. диагностику перф.
function MarkdownImpl({
  children,
  className,
  onCheckboxToggle,
}: {
  children: string;
  className?: string;
  // Интерактивные GFM-чеклисты: если задан — чекбоксы кликабельны, колбэк получает
  // порядковый индекс чекбокса в исходнике (см. lib/checklist.ts) и новое состояние.
  onCheckboxToggle?: (index: number, checked: boolean) => void;
}): React.ReactElement {
  // Счётчик чекбоксов текущего render-pass: порядок вызова компонентов = порядок
  // документа, поэтому простая нумерация однозначно мапится на строки источника.
  // Обычная локальная переменная (не ref): components-замыкания пересоздаются на
  // каждый рендер и видят свой свежий счётчик.
  const checkboxCounter = { value: 0 };

  return (
    <div className={cn(BASE_PROSE, className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkBreaks]}
        rehypePlugins={[rehypeRaw, [rehypeSanitize, SANITIZE_SCHEMA]]}
        components={{
          // Ссылки из описаний и комментариев — в новой вкладке: иначе переход уводил со
          // страницы задачи. Клик не всплывает в контейнеры с onClick (открытие редактора).
          a: (anchorProps) => {
            const { node, children: linkChildren, ...props } = anchorProps;
            void node;
            return (
              <a
                {...props}
                href={props.href}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
              >
                {linkChildren}
              </a>
            );
          },
          input: (inputProps) => {
            // node не должен утекать в DOM-атрибуты при spread'е props.
            const { node, ...props } = inputProps;
            void node;
            if (props.type !== 'checkbox') return <input {...props} />;
            if (!onCheckboxToggle) {
              return (
                <input
                  type="checkbox"
                  checked={!!props.checked}
                  readOnly
                  disabled
                  className="size-3.5 translate-y-px accent-primary"
                />
              );
            }
            const index = checkboxCounter.value;
            checkboxCounter.value += 1;
            return (
              <input
                type="checkbox"
                checked={!!props.checked}
                onChange={(e) => onCheckboxToggle(index, e.target.checked)}
                // Не даём клику всплыть в контейнеры с onClick (открытие редактора и т.п.).
                onClick={(e) => e.stopPropagation()}
                className="size-3.5 translate-y-px cursor-pointer accent-primary"
                aria-label="Пункт чеклиста"
              />
            );
          },
        }}
      >
        {applyInlineMarkSyntax(children)}
      </ReactMarkdown>
    </div>
  );
}

export const Markdown = memo(MarkdownImpl);

// Пресет для «карточного» рендера (kanban-карточка, строки списка, inbox). Текст
// прижат (нулевые отступы блоков), заголовки не «раздуваются» (выглядят как жирный
// текст body-размера), картинки скрыты (на превью не нужны — есть бейдж вложений),
// ссылки некликабельны (клик по карточке открывает задачу — ссылку откроют внутри).
// Сам line-clamp-N задаёт вызывающая сторона (на карточке 3 строки, в списке — 2).
export const MARKDOWN_COMPACT = cn(
  'text-sm leading-snug',
  // hr скрыт: на 3-строчном превью разделитель (например, `---` frontmatter-стиля
  // в начале описания) выглядит как случайная полоска поверх карточки.
  '[&_p]:my-0 [&_ul]:my-0 [&_ol]:my-0 [&_li]:my-0 [&_blockquote]:my-0 [&_pre]:my-1 [&_hr]:hidden',
  '[&_h1]:my-0 [&_h2]:my-0 [&_h3]:my-0 [&_h4]:my-0',
  '[&_h1]:text-sm [&_h2]:text-sm [&_h3]:text-sm [&_h4]:text-sm',
  '[&_h1]:font-semibold [&_h2]:font-semibold [&_h3]:font-semibold [&_h4]:font-semibold',
  '[&_pre]:text-xs [&_img]:hidden [&_a]:pointer-events-none',
);
