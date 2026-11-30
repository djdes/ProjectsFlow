// Найти Range первого вхождения фрагмента внутри элемента (в пределах одного text-node).
function findTextRange(root: HTMLElement, needle: string): Range | null {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node: Node | null = walker.nextNode();
  while (node) {
    const idx = (node.textContent ?? '').indexOf(needle);
    if (idx >= 0) {
      const range = document.createRange();
      range.setStart(node, idx);
      range.setEnd(node, idx + needle.length);
      return range;
    }
    node = walker.nextNode();
  }
  return null;
}

// Прокрутка к комментарию + мягкая вспышка; при наличии quotedText — точечная подсветка
// найденного фрагмента (CSS Custom Highlight API, best-effort; иначе только вспышка).
export function flashComment(commentId: string, quotedText?: string | null): void {
  const el = document.getElementById(`comment-${commentId}`);
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el.classList.add('pf-comment-flash');
  window.setTimeout(() => el.classList.remove('pf-comment-flash'), 2000);
  const q = (quotedText ?? '').trim();
  if (!q) return;
  const registry = (CSS as unknown as { highlights?: { set(k: string, v: unknown): void; delete(k: string): void } }).highlights;
  const HighlightCtor = (window as unknown as { Highlight?: new (...r: Range[]) => unknown }).Highlight;
  if (!registry || !HighlightCtor) return;
  const range = findTextRange(el, q);
  if (!range) return;
  registry.set('pf-quote', new HighlightCtor(range));
  window.setTimeout(() => registry.delete('pf-quote'), 2600);
}
