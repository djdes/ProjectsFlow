// Подпись задачи в окне слияния: первая непустая строка описания без markdown-маркеров.
export function mergeLabel(description: string | null): string {
  const line = (description ?? '')
    .split('\n')
    .map((l) => l.replace(/^[#>*\-\s]+/, '').trim())
    .find((l) => l.length > 0);
  if (!line) return 'Без названия';
  return line.length > 120 ? `${line.slice(0, 119)}…` : line;
}

// Подпись перенесённого при слиянии комментария: «из задачи «…»». Нет пометки — null.
export function mergedFromCaption(label: string | null | undefined): string | null {
  const trimmed = label?.trim();
  return trimmed ? `из задачи «${trimmed}»` : null;
}
