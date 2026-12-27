// Обложка статьи журнала для превью ссылки (og:image): PNG 1200×630, своя у каждой статьи.
// Рисуется при сборке лендинга: SVG → PNG (@resvg/resvg-js), шрифт Golos Text из @fontsource.
// Мессенджеры (Telegram, WhatsApp, VK) SVG в превью не показывают — поэтому растр.

import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { Resvg } from '@resvg/resvg-js';

export const COVER_WIDTH = 1200;
export const COVER_HEIGHT = 630;

/** Цвета метки темы — те же пастельные теги, что на странице журнала (`.pf-tone-*`). */
const TOPIC_COLORS: Record<string, { bg: string; fg: string }> = {
  Практика: { bg: '#FADEC9', fg: '#49290E' },
  Продукт: { bg: '#D3E5EF', fg: '#183347' },
  Деньги: { bg: '#DBEDDB', fg: '#1C3829' },
  Автоматизация: { bg: '#F5E0E9', fg: '#4C2337' },
};
const DEFAULT_TOPIC = { bg: '#E3E2E0', fg: '#32302C' };

const FONT_FAMILY = 'Golos Text';
const FONT_WEIGHT = 600;
const PAD_X = 72;
/** Кегль заголовка и сколько строк такого кегля помещается над нижней чертой — от крупного к мелкому. */
const TITLE_FITS = [
  { size: 76, maxLines: 3 },
  { size: 66, maxLines: 3 },
  { size: 58, maxLines: 4 },
  { size: 50, maxLines: 4 },
] as const;
/** Средняя ширина знака Golos Text 600 в долях кегля (с запасом: лучше перенос, чем обрезка). */
const CHAR_EM = 0.57;

export interface CoverInput {
  readonly title: string;
  readonly topic: string;
  /** Подпись внизу: «5 мин чтения» и т. п. */
  readonly meta: string;
}

function escapeXml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Разбить заголовок на строки не длиннее `maxChars` знаков; тире не уезжает в начало строки. */
export function wrapTitle(title: string, maxChars: number): string[] {
  const words = title.replace(/\s+/g, ' ').trim().split(' ');
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    const isDash = word === '—' || word === '–';
    if (line && next.length > maxChars && !isDash) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** Кегль и строки заголовка: самый крупный кегль, при котором заголовок помещается целиком. */
export function fitTitle(title: string): { size: number; lines: string[] } {
  const width = COVER_WIDTH - PAD_X * 2;
  for (const { size, maxLines } of TITLE_FITS) {
    const lines = wrapTitle(title, Math.floor(width / (size * CHAR_EM)));
    if (lines.length <= maxLines) return { size, lines };
  }
  // Очень длинный заголовок: самый мелкий кегль, лишнее — в многоточие.
  const { size, maxLines } = TITLE_FITS[TITLE_FITS.length - 1]!;
  const lines = wrapTitle(title, Math.floor(width / (size * CHAR_EM))).slice(0, maxLines);
  lines[maxLines - 1] = `${lines[maxLines - 1]!.replace(/[\s.,:;—–-]+$/, '')}…`;
  return { size, lines };
}

/** SVG обложки. Чистая функция — её же проверяет смоук лендинга. */
export function coverSvg({ title, topic, meta }: CoverInput): string {
  const tone = TOPIC_COLORS[topic] ?? DEFAULT_TOPIC;
  const { size, lines } = fitTitle(title);
  const lineHeight = Math.round(size * 1.14);
  const tagWidth = Math.round(topic.length * 15.5 + 44);
  const titleTop = 232;
  const titleLines = lines
    .map((l, i) => `<text x="${PAD_X}" y="${titleTop + size * 0.8 + i * lineHeight}" font-size="${size}" font-weight="${FONT_WEIGHT}" fill="#37352F" letter-spacing="-1">${escapeXml(l)}</text>`)
    .join('\n  ');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${COVER_WIDTH}" height="${COVER_HEIGHT}" viewBox="0 0 ${COVER_WIDTH} ${COVER_HEIGHT}" font-family="${FONT_FAMILY}">
  <rect width="${COVER_WIDTH}" height="${COVER_HEIGHT}" fill="#FFFFFF"/>
  <rect width="${COVER_WIDTH}" height="10" fill="${tone.bg}"/>
  <g transform="translate(${PAD_X} 60)">
    <rect width="56" height="56" rx="12" fill="#2383E2"/>
    <g transform="translate(11.2 11.9) scale(0.7)" fill="#FFFFFF">
      <path d="M25.946 44.938c-.664.845-2.021.375-2.021-.698V33.937a2.26 2.26 0 0 0-2.262-2.262H10.287c-.92 0-1.456-1.04-.92-1.788l7.48-10.471c1.07-1.497 0-3.578-1.842-3.578H1.237c-.92 0-1.456-1.04-.92-1.788L10.013.474c.214-.297.556-.474.92-.474h28.894c.92 0 1.456 1.04.92 1.788l-7.48 10.471c-1.07 1.498 0 3.579 1.842 3.579h11.377c.943 0 1.473 1.088.89 1.83L25.947 44.94z"/>
    </g>
    <text x="74" y="39" font-size="34" font-weight="${FONT_WEIGHT}" fill="#37352F">ProjectsFlow</text>
    <text x="298" y="39" font-size="30" font-weight="${FONT_WEIGHT}" fill="#9B9A97">Журнал</text>
  </g>
  <g transform="translate(${PAD_X} 162)">
    <rect width="${tagWidth}" height="44" rx="8" fill="${tone.bg}"/>
    <text x="${tagWidth / 2}" y="30" font-size="24" font-weight="${FONT_WEIGHT}" fill="${tone.fg}" text-anchor="middle">${escapeXml(topic)}</text>
  </g>
  ${titleLines}
  <rect x="${PAD_X}" y="536" width="${COVER_WIDTH - PAD_X * 2}" height="2" fill="#EDECE9"/>
  <text x="${PAD_X}" y="582" font-size="26" font-weight="${FONT_WEIGHT}" fill="#787774">${escapeXml(meta)}</text>
  <text x="${COVER_WIDTH - PAD_X}" y="582" font-size="26" font-weight="${FONT_WEIGHT}" fill="#787774" text-anchor="end">projectsflow.ru/blog</text>
</svg>`;
}

/**
 * WOFF 1.0 → обычный sfnt (TTF/OTF). resvg читает только TTF/OTF, а @fontsource отдаёт
 * WOFF/WOFF2; WOFF 1.0 — те же таблицы, сжатые zlib, поэтому распаковка — один проход.
 */
export function woffToSfnt(woff: Buffer): Buffer {
  if (woff.readUInt32BE(0) !== 0x774f4646) throw new Error('not a WOFF 1.0 font');
  const flavor = woff.readUInt32BE(4);
  const numTables = woff.readUInt16BE(12);
  const tables = Array.from({ length: numTables }, (_, i) => {
    const at = 44 + i * 20;
    const offset = woff.readUInt32BE(at + 4);
    const compLength = woff.readUInt32BE(at + 8);
    const origLength = woff.readUInt32BE(at + 12);
    const raw = woff.subarray(offset, offset + compLength);
    return {
      tag: woff.readUInt32BE(at),
      checksum: woff.readUInt32BE(at + 16),
      data: compLength < origLength ? inflateSync(raw) : raw,
    };
  });

  const entrySelector = Math.floor(Math.log2(numTables));
  const searchRange = 2 ** entrySelector * 16;
  const header = Buffer.alloc(12 + numTables * 16);
  header.writeUInt32BE(flavor, 0);
  header.writeUInt16BE(numTables, 4);
  header.writeUInt16BE(searchRange, 6);
  header.writeUInt16BE(entrySelector, 8);
  header.writeUInt16BE(numTables * 16 - searchRange, 10);

  const chunks: Buffer[] = [header];
  let offset = header.length;
  tables.forEach((t, i) => {
    const at = 12 + i * 16;
    header.writeUInt32BE(t.tag, at);
    header.writeUInt32BE(t.checksum, at + 4);
    header.writeUInt32BE(offset, at + 8);
    header.writeUInt32BE(t.data.length, at + 12);
    const padded = Buffer.alloc(Math.ceil(t.data.length / 4) * 4);
    t.data.copy(padded);
    chunks.push(padded);
    offset += padded.length;
  });
  return Buffer.concat(chunks);
}

let fontCache: string[] | null = null;

/**
 * Golos Text, латиница и кириллица (в @fontsource алфавиты лежат отдельными файлами).
 * Начертание одно на всю обложку: resvg, добирая знак из соседнего файла, на вес не смотрит —
 * с двумя весами латиница и кириллица в одной строке выходили разной жирности.
 * resvg принимает пути к файлам, поэтому распакованные TTF кладём во временную папку сборки.
 */
function coverFonts(): string[] {
  if (fontCache) return fontCache;
  const require = createRequire(import.meta.url);
  const source = join(dirname(require.resolve('@fontsource/golos-text/package.json')), 'files');
  const out = mkdtempSync(join(tmpdir(), 'pf-og-fonts-'));
  const files: string[] = [];
  for (const subset of ['cyrillic', 'latin', 'latin-ext', 'cyrillic-ext']) {
    const name = `golos-text-${subset}-${FONT_WEIGHT}-normal`;
    const file = join(out, `${name}.ttf`);
    writeFileSync(file, woffToSfnt(readFileSync(join(source, `${name}.woff`))));
    files.push(file);
  }
  fontCache = files;
  return files;
}

/** PNG обложки 1200×630. */
export function coverPng(input: CoverInput): Buffer {
  const resvg = new Resvg(coverSvg(input), {
    font: { loadSystemFonts: false, fontFiles: coverFonts(), defaultFontFamily: FONT_FAMILY },
    fitTo: { mode: 'width', value: COVER_WIDTH },
  });
  return resvg.render().asPng();
}
