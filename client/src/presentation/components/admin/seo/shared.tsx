import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { actionErrorMessage } from '@/lib/actionFeedback';
import type { Provider } from '@/domain/seo';

export const names: Record<Provider, string> = {
  manual: 'Вручную', google: 'Google Search Console', webmaster: 'Яндекс Вебмастер',
  metrika: 'Яндекс Метрика', topvisor: 'Топвизор', gogetlinks: 'GoGetLinks',
};

export function useSeoData<T>(fetchData: () => Promise<T>) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const fetchRef = useRef(fetchData);
  useEffect(() => { fetchRef.current = fetchData; });
  const sequence = useRef(0);
  const cancel = useCallback(() => { sequence.current++; }, []);
  const load = useCallback(async (save?: () => Promise<string>) => {
    const n = ++sequence.current;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = save ? await save() : '';
      if (sequence.current !== n) return;
      setMessage(result);
      const next = await fetchRef.current();
      if (sequence.current === n) setData(next);
    } catch (e) {
      if (sequence.current === n) setError(actionErrorMessage(e));
    } finally {
      if (sequence.current === n) setBusy(false);
    }
  }, []);
  useEffect(() => {
    void load();
    return cancel;
  }, [load, cancel]);
  return { data, error, busy, message, load, reload: () => { void load(); } };
}

export function Status({ state }: { state: ReturnType<typeof useSeoData> }) {
  if (state.error) return <div role="alert" className="flex flex-wrap items-center gap-2 text-destructive">
    {state.error} <Button variant="outline" onClick={state.reload}>Обновить данные</Button>
  </div>;
  if (state.busy || state.message) return <p role="status">{state.busy ? 'Загрузка…' : state.message}</p>;
  return null;
}
