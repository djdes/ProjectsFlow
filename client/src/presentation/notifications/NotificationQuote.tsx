import { Fragment, type ReactNode } from 'react';
import { toneClass, toneOf } from '@/lib/tone';
import { cn } from '@/lib/utils';

// Lightweight, zero-dependency preview renderer for comment/task quotes in toasts and notifications.
// Avoids statically pulling react-markdown/remark/rehype (~150+ KB) into AppShell while preserving
// inline formatting, lists, code, safe HTML text extraction, and strict XSS safety (React nodes only).

function extractImgAlt(tag: string): string {
  const match = /\balt\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
  const alt = (match?.[1] ?? match?.[2] ?? match?.[3] ?? '').trim();
  return `[${alt || 'изображение'}]`;
}

function stripUnsafeHtml(raw: string): string {
  return raw
    // Drop script/style/iframe blocks completely (content included).
    .replace(/<(script|style|iframe|object|embed)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    // Replace <img> tags with accessible placeholder text.
    .replace(/<img\b[^>]*\/?>/gi, (tag) => extractImgAlt(tag))
    // Convert <br> and closing block tags to newlines so text stays separated.
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|figure|figcaption|blockquote|h[1-6])>/gi, '\n')
    // Preserve simple inline formatting HTML as markdown equivalents.
    .replace(/<(?:strong|b)\b[^>]*>([\s\S]*?)<\/(?:strong|b)>/gi, '**$1**')
    .replace(/<(?:em|i)\b[^>]*>([\s\S]*?)<\/(?:em|i)>/gi, '*$1*')
    .replace(/<(?:s|del)\b[^>]*>([\s\S]*?)<\/(?:s|del)>/gi, '~~$1~~')
    .replace(/<mark\b[^>]*>([\s\S]*?)<\/mark>/gi, '==$1==')
    .replace(/<u\b[^>]*>([\s\S]*?)<\/u>/gi, '++$1++')
    .replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, '`$1`')
    // Strip all remaining HTML tags (span, figure, a, etc.) keeping inner text.
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

const INLINE_PATTERN =
  '(`[^`\\n]+`|!\\[([^\\]]*)\\]\\([^)]+\\)|\\[([^\\]]+)\\]\\([^)]+\\)|\\*\\*([^*\\n]+)\\*\\*|__([^_\\n]+)__|~~([^~\\n]+)~~|==([^=\\n]+)==|\\+\\+([^+\\n]+)\\+\\+|\\*([^*\\n]+)\\*)';

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const re = new RegExp(INLINE_PATTERN, 'g');
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = re.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    const key = `${keyPrefix}-${idx++}`;
    if (token.startsWith('`')) {
      nodes.push(<code key={key}>{token.slice(1, -1)}</code>);
    } else if (match[2] !== undefined) {
      nodes.push(<span key={key}>[{match[2] || 'изображение'}]</span>);
    } else if (match[3] !== undefined) {
      nodes.push(<span key={key}>{renderInline(match[3], `${key}-a`)}</span>);
    } else if (match[4] !== undefined || match[5] !== undefined) {
      nodes.push(<strong key={key}>{renderInline((match[4] ?? match[5])!, `${key}-b`)}</strong>);
    } else if (match[6] !== undefined) {
      nodes.push(<del key={key}>{renderInline(match[6], `${key}-s`)}</del>);
    } else if (match[7] !== undefined) {
      nodes.push(<mark key={key}>{renderInline(match[7], `${key}-m`)}</mark>);
    } else if (match[8] !== undefined) {
      nodes.push(<u key={key}>{renderInline(match[8], `${key}-u`)}</u>);
    } else if (match[9] !== undefined) {
      nodes.push(<em key={key}>{renderInline(match[9], `${key}-i`)}</em>);
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

function renderLines(lines: readonly string[], keyPrefix: string): ReactNode[] {
  const out: ReactNode[] = [];
  lines.forEach((line, i) => {
    if (i > 0) out.push(<br key={`${keyPrefix}-br-${i}`} />);
    out.push(<Fragment key={`${keyPrefix}-ln-${i}`}>{renderInline(line, `${keyPrefix}-l${i}`)}</Fragment>);
  });
  return out;
}

function renderPreviewBlocks(src: string): ReactNode[] {
  const cleaned = stripUnsafeHtml(src).replace(/\r\n?/g, '\n');
  const lines = cleaned.split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim()) {
      i++;
      continue;
    }

    // Fenced code block
    if (/^```/.test(line.trim())) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i]!.trim())) {
        codeLines.push(lines[i]!);
        i++;
      }
      if (i < lines.length) i++;
      blocks.push(
        <pre key={`pre-${blocks.length}`}>
          <code>{codeLines.join('\n')}</code>
        </pre>,
      );
      continue;
    }

    // Unordered list
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i]!)) {
        items.push(lines[i]!.replace(/^\s*[-*+]\s+/, '').replace(/^\[[ xX]\]\s+/, ''));
        i++;
      }
      const listIdx = blocks.length;
      blocks.push(
        <ul key={`ul-${listIdx}`}>
          {items.map((item, j) => (
            <li key={j}>{renderInline(item, `ul-${listIdx}-${j}`)}</li>
          ))}
        </ul>,
      );
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i]!)) {
        items.push(lines[i]!.replace(/^\s*\d+\.\s+/, ''));
        i++;
      }
      const listIdx = blocks.length;
      blocks.push(
        <ol key={`ol-${listIdx}`}>
          {items.map((item, j) => (
            <li key={j}>{renderInline(item, `ol-${listIdx}-${j}`)}</li>
          ))}
        </ol>,
      );
      continue;
    }

    // Paragraph (consecutive non-empty, non-list, non-fence lines)
    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i]!.trim() !== '' &&
      !/^```/.test(lines[i]!.trim()) &&
      !/^\s*[-*+]\s+/.test(lines[i]!) &&
      !/^\s*\d+\.\s+/.test(lines[i]!)
    ) {
      para.push(lines[i]!.replace(/^#{1,6}\s+/, '').replace(/^>\s?/, ''));
      i++;
    }
    const pIdx = blocks.length;
    blocks.push(<p key={`p-${pIdx}`}>{renderLines(para, `p-${pIdx}`)}</p>);
  }

  return blocks;
}

export function NotificationQuote({ author, text }: { author: string; text?: string }): React.ReactElement {
  const preview = text && (text.length > 1200 ? `${text.slice(0, 1200).trimEnd()}…` : text);
  return (
    <div className={cn('notification-quote mbs-2 min-w-0 rounded-lg px-3 py-2', toneClass(toneOf(author)))}>
      <div className="notification-quote-author truncate text-xs font-semibold" title={author}>{author}</div>
      {preview && (
        <div className="mbs-1 line-clamp-5 break-words text-sm font-normal leading-5 text-foreground [overflow-wrap:anywhere] [&_p+p]:mbs-1 [&_ul]:list-disc [&_ul]:ps-4 [&_ol]:list-decimal [&_ol]:ps-4 [&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_code]:text-xs [&_pre]:whitespace-pre-wrap">
          {renderPreviewBlocks(preview)}
        </div>
      )}
    </div>
  );
}
