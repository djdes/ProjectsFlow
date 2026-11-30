// GFM-чеклисты (`- [ ]` / `- [x]`) в markdown-описании задачи.
// Тот же разбор, что у клиента (client/src/lib/checklist.ts): строки внутри fenced-блоков
// кода (```) не чекбоксы — GFM их не рендерит, и трогать их нельзя.

const CHECKBOX_RE = /^(\s*(?:[-*+]|\d+[.)])\s+)\[(?:x|X)\]/u;
const FENCE_RE = /^\s*(```|~~~)/u;

/** Снять все отметки чеклиста: следующий повтор задачи начинается с чистого списка. */
export function resetChecklist(description: string): string {
  let inFence = false;
  return description
    .split('\n')
    .map((line) => {
      if (FENCE_RE.test(line)) {
        inFence = !inFence;
        return line;
      }
      return inFence ? line : line.replace(CHECKBOX_RE, '$1[ ]');
    })
    .join('\n');
}

const ITEM_RE = /^\s*(?:[-*+]|\d+[.)])\s+\[( |x|X)\]\s*(.*)$/u;

/** Пункты чеклиста вне fenced-блоков: текст и отметка. */
export function checklistItems(description: string): { readonly text: string; readonly checked: boolean }[] {
  let inFence = false;
  const items: { text: string; checked: boolean }[] = [];
  for (const line of description.split('\n')) {
    if (FENCE_RE.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const m = ITEM_RE.exec(line);
    if (m && m[2]!.trim()) items.push({ text: m[2]!.trim(), checked: m[1] !== ' ' });
  }
  return items;
}
