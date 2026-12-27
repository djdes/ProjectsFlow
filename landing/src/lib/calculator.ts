const fmt = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
const f = (value: number) => value > 0 && value < 0.01 ? 'менее 0,01' : fmt.format(value);

export function calculate(tool: string, values: number[]): string {
  if (values.some(v => !Number.isFinite(v) || v < 0 || v > 1_000_000_000)) return 'Проверьте введённые значения';
  const [a, b, c, d] = values;
  switch (tool) {
    case 'budget':
      return `${f(a * b * (1 + c / 100))} ₽ с резервом · базовая сумма ${f(a * b)} ₽`;
    case 'capacity':
      return `${f(a * b * c * (1 - d / 100))} ч доступно из ${f(a * b * c)} ч`;
    case 'conversion':
      if (b > a) return 'Отправивших форму больше, чем посетителей';
      return `${f(100 * b / a)} % · до цели осталось заявок: ${Math.max(0, Math.ceil(a * c / 100) - b)}`;
    case 'delivery':
      return `${Math.ceil(a * c / b)} раб. дн. · темп ${f(b / c)} задачи в день`;
    case 'automation': {
      const hours = b * c / 60 - d;
      return hours <= 0 ? 'Обслуживание занимает всю экономию времени или больше' :
        `${f(a / hours)} мес. · экономия ${f(hours)} ч/мес.`;
    }
    default: throw new Error('Unknown calculator');
  }
}

export function limits(tool: string, i: number) {
  const count = tool === 'delivery' || (['capacity', 'conversion'].includes(tool) && i < 2)
    || (tool === 'automation' && i === 1);
  const percent = (['budget', 'conversion'].includes(tool) && i === 2) || (tool === 'capacity' && i === 3);
  const nonzero = (tool === 'delivery' && i > 0) || (tool === 'conversion' && i === 0);
  return { min: nonzero ? 1 : 0, max: percent ? 100 : tool === 'capacity' && i === 2 ? 24 : 1_000_000, step: count ? 1 : 0.01 };
}
