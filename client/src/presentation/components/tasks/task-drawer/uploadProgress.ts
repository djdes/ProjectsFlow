// Оценка секунд до конца загрузки по средней скорости (первые ~0.4с не оцениваем — шум).
export function computeEtaSec(startedAt: number, loaded: number, total: number): number | null {
  const elapsed = (Date.now() - startedAt) / 1000;
  if (loaded > 0 && elapsed > 0.4 && total > loaded) {
    return Math.max(1, Math.round((elapsed / loaded) * (total - loaded)));
  }
  return total > 0 && loaded >= total ? 0 : null;
}
