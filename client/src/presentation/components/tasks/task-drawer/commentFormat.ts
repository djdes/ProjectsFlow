import type { ProjectMember } from '@/domain/project/ProjectMembership';
import type { MentionMember } from '@/presentation/components/editor/RichTextEditor';

// Маппинг участников проекта → формат редактора для @-упоминаний (literal `@displayName`).
export function toMentionMembers(members: readonly ProjectMember[]): MentionMember[] {
  return members.map((m) => ({ userId: m.userId, displayName: m.user.displayName }));
}
const COMMENT_TIME_FORMATTER = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

export function formatCommentTime(date: Date): string {
  return COMMENT_TIME_FORMATTER.format(date);
}

// Маппинг agent_name → читаемые имя + модель (рендерятся раздельно: имя — акцентом,
// модель — приглушённо, как в Notion). Default — диспетчер (исторически 99% автокомментов).
// Расширяется без deploy backend'а — новые worker'ы добавлять сюда.
export function agentMeta(agentName: string | null): { name: string; sub: string } {
  switch (agentName) {
    case 'ralph-worker':
      return { name: 'Воркер', sub: 'GPT · codex' };
    case 'ralph-grillme':
      return { name: 'Grillme-агент', sub: 'GPT · codex' };
    case 'ralph-verify':
      return { name: 'Верификатор', sub: 'GPT · codex' };
    case 'telegram-composer':
      return { name: 'Конструктор задач', sub: 'Telegram' };
    case 'ralph-dispatcher':
    case null:
      return { name: 'Диспетчер', sub: 'Ralph · GPT' };
    default:
      // Forward-compat: незнакомое имя — generic с показом raw-имени.
      return { name: 'Агент', sub: agentName };
  }
}
