import { useState } from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { TaskPriority, TaskStatus } from '@/domain/task/Task';
// (TaskStatus используется в редакторе условного цвета)
import { TASK_PRIORITIES } from '@/domain/task/Task';
import { PRIORITY_META } from '@/domain/task/priorityMeta';
import { VISIBLE_KANBAN_STATUSES } from '@/domain/kanban/KanbanSettings';
import { STATUS_LABEL } from '../../statusLabels';
import {
  RULE_COLOR_DOT,
  RULE_COLOR_LABELS,
  type ViewColorRule,
  type ViewRuleColor,
} from '../viewShared';

// Редактор правил условного цвета (Notion Conditional color): список правил
// «Свойство = Значение → Цвет» + конструктор нового правила.
export function ColorRulesEditor({
  rules,
  onChange,
}: {
  rules: ViewColorRule[];
  onChange: (rules: ViewColorRule[]) => void;
}): React.ReactElement {
  const [draftProp, setDraftProp] = useState<'status' | 'priority'>('status');
  const valueLabel = (r: { prop: string; value: string }): string =>
    r.prop === 'status'
      ? (STATUS_LABEL[r.value as TaskStatus] ?? r.value)
      : (PRIORITY_META[Number(r.value) as TaskPriority]?.label ?? r.value);
  return (
    <div className="flex flex-col gap-1">
      {rules.map((r, i) => (
        <div key={i} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm">
          <span className={cn('size-2.5 shrink-0 rounded-full', RULE_COLOR_DOT[r.color])} />
          <span className="min-w-0 flex-1 truncate">
            {r.prop === 'status' ? 'Статус' : 'Приоритет'}: {valueLabel(r)}
          </span>
          <button
            type="button"
            aria-label="Удалить правило"
            onClick={() => onChange(rules.filter((_, j) => j !== i))}
            className="text-muted-foreground/60 hover:text-foreground"
          >
            <X className="size-3.5" />
          </button>
        </div>
      ))}
      {rules.length === 0 && (
        <p className="px-2 py-1 text-xs text-muted-foreground">
          Правил нет. Строки будут окрашены по первому совпавшему правилу.
        </p>
      )}
      <div className="mbs-1 border-bs pbs-2">
        <p className="px-2 pbe-1 text-xs font-medium text-muted-foreground">Новое правило</p>
        <div className="flex gap-1 px-2 pbe-1.5">
          {(['status', 'priority'] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setDraftProp(p)}
              className={cn(
                'rounded-md border px-2 py-1 text-xs transition-colors',
                draftProp === p
                  ? 'border-primary/50 bg-primary/5 text-foreground'
                  : 'text-muted-foreground hover:bg-hover',
              )}
            >
              {p === 'status' ? 'Статус' : 'Приоритет'}
            </button>
          ))}
        </div>
        <div className="flex flex-col">
          {(draftProp === 'status'
            ? VISIBLE_KANBAN_STATUSES.map((s) => ({ value: s as string, label: STATUS_LABEL[s] }))
            : TASK_PRIORITIES.map((p) => ({ value: String(p), label: PRIORITY_META[p].label }))
          ).map(({ value, label }) => (
            <div key={value} className="flex items-center gap-1 rounded-md px-2 py-1 hover:bg-hover">
              <span className="min-w-0 flex-1 truncate text-sm">{label}</span>
              {(Object.keys(RULE_COLOR_DOT) as ViewRuleColor[]).map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`${label} → ${RULE_COLOR_LABELS[c]}`}
                  title={RULE_COLOR_LABELS[c]}
                  onClick={() =>
                    onChange([
                      ...rules.filter((r) => !(r.prop === draftProp && r.value === value)),
                      { prop: draftProp, value, color: c },
                    ])
                  }
                  className={cn(
                    'size-4 shrink-0 rounded-full ring-offset-1 motion-safe:transition-transform motion-safe:hover:scale-125',
                    RULE_COLOR_DOT[c],
                  )}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
