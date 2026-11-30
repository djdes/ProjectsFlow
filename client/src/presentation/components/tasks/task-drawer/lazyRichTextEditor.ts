import { lazy } from 'react';

// Tiptap-редактор грузим лениво — он тяжёлый и не нужен на read-heavy экранах,
// которые не открывают drawer. Suspense-fallback держит высоту, чтобы layout не прыгал.
export const RichTextEditor = lazy(() =>
  import('@/presentation/components/editor/RichTextEditor').then((m) => ({
    default: m.RichTextEditor,
  })),
);
