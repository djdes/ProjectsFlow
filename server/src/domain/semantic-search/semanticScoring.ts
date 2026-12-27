import type { SemanticTokenVector } from './SemanticDocument.js';

const ENGLISH_LAYOUT = '`qwertyuiop[]asdfghjkl;\'zxcvbnm,./';
const RUSSIAN_LAYOUT = 'ёйцукенгшщзхъфывапролджэячсмитьбю.';

function translateKeyboardLayout(value: string, source: string, target: string): string {
  return [...value]
    .map((character) => {
      const lower = character.toLocaleLowerCase('ru');
      const index = source.indexOf(lower);
      if (index < 0) return character;
      const translated = target[index] ?? character;
      return character === lower ? translated : translated.toLocaleUpperCase('ru');
    })
    .join('');
}

function keyboardLayoutQueryVariants(rawQuery: string): string[] {
  const query = rawQuery.trim();
  if (!query) return [];
  const candidates = [
    query,
    translateKeyboardLayout(query, ENGLISH_LAYOUT, RUSSIAN_LAYOUT),
    translateKeyboardLayout(query, RUSSIAN_LAYOUT, ENGLISH_LAYOUT),
  ];
  const seen = new Set<string>();
  return candidates.filter((candidate) => {
    const key = candidate.toLocaleLowerCase('ru');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const TRIGRAM_PREFIX = '~';
const STEM_WEIGHT = 1.0;
const TRIGRAM_WEIGHT = 0.25;
const TITLE_BOOST = 1.8;
const DEFAULT_MAX_TERMS = 300;
const BM25_K1 = 1.5;
const BM25_B = 0.75;

const STOPWORDS: ReadonlySet<string> = new Set([
  // Russian
  'и', 'в', 'во', 'не', 'что', 'он', 'на', 'я', 'с', 'со', 'как', 'а', 'то', 'все', 'она',
  'так', 'его', 'но', 'да', 'ты', 'к', 'у', 'же', 'вы', 'за', 'бы', 'по', 'только', 'ее',
  'мне', 'было', 'вот', 'от', 'меня', 'еще', 'нет', 'о', 'из', 'ему', 'теперь', 'когда',
  'даже', 'ну', 'вдруг', 'ли', 'если', 'уже', 'или', 'ни', 'быть', 'был', 'него', 'до',
  'вас', 'нибудь', 'опять', 'уж', 'вам', 'ведь', 'там', 'потом', 'себя', 'ничего', 'ей',
  'может', 'они', 'тут', 'где', 'есть', 'надо', 'ней', 'для', 'мы', 'тебя', 'их', 'чем',
  'была', 'сам', 'чтоб', 'без', 'будто', 'чего', 'раз', 'тоже', 'себе', 'под', 'будет',
  'ж', 'тогда', 'кто', 'этот', 'того', 'потому', 'этого', 'какой', 'совсем', 'ним', 'здесь',
  'этом', 'один', 'почти', 'мой', 'тем', 'чтобы', 'нее', 'сейчас', 'были', 'куда', 'зачем',
  'всех', 'никогда', 'можно', 'при', 'наконец', 'два', 'об', 'другой', 'хоть', 'после',
  'над', 'больше', 'тот', 'через', 'эти', 'нас', 'про', 'всего', 'них', 'какая', 'много',
  'разве', 'три', 'эту', 'моя', 'впрочем', 'хорошо', 'свою', 'этой', 'перед', 'иногда',
  'лучше', 'чуть', 'том', 'нельзя', 'такой', 'им', 'более', 'всегда', 'конечно', 'всю',
  'между', 'это', 'нужно', 'надо',
  // English
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'then', 'else', 'when', 'at', 'by', 'for',
  'with', 'about', 'against', 'between', 'into', 'through', 'during', 'before', 'after',
  'above', 'below', 'to', 'from', 'up', 'down', 'in', 'out', 'on', 'off', 'over', 'under',
  'again', 'further', 'once', 'here', 'there', 'where', 'why', 'how', 'all', 'any', 'both',
  'each', 'few', 'more', 'most', 'other', 'some', 'such', 'no', 'nor', 'not', 'only', 'own',
  'same', 'so', 'than', 'too', 'very', 'can', 'will', 'just', 'should', 'now', 'is', 'am',
  'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had', 'do', 'does', 'did',
  'this', 'that', 'these', 'those', 'it', 'its', 'of', 'as', 'we', 'you', 'they', 'he',
  'she', 'my', 'your', 'our', 'their',
]);

// Sorted longest-first so derivational/inflectional endings collapse cleanly.
const RU_SUFFIXES: readonly string[] = [
  'оваться', 'еваться', 'ировать', 'ования', 'ований', 'овании', 'ование', 'ениями', 'аниями',
  'иями', 'ями', 'ами', 'овать', 'евать', 'ация', 'ации', 'ацию', 'аций', 'яция', 'яции',
  'ение', 'ения', 'ению', 'ений', 'ении', 'ание', 'ания', 'анию', 'аний', 'ании', 'ость', 'ости', 'остью',
  'ого', 'его', 'ому', 'ему', 'ыми', 'ими', 'ться', 'тся', 'ешь', 'ишь', 'ете', 'ите',
  'ает', 'яет', 'ует', 'ией', 'ием', 'иях', 'иям', 'ция', 'ции', 'цию', 'ций',
  'ать', 'ять', 'ить', 'еть', 'ут', 'ют', 'ат', 'ят', 'ей', 'ой', 'ий', 'ый', 'ая', 'яя',
  'ое', 'ее', 'ые', 'ие', 'ия', 'ии', 'ию', 'ов', 'ев', 'ам', 'ям', 'ах', 'ях', 'ом', 'ем', 'ую', 'юю',
  'а', 'я', 'о', 'е', 'у', 'ю', 'ы', 'и', 'ь',
];

const EN_SUFFIXES: readonly string[] = [
  'ization', 'ational', 'fulness', 'ousness', 'iveness', 'ement', 'ation', 'ition',
  'ment', 'ness', 'able', 'ible', 'ally', 'ing', 'ied', 'ies', 'ers', 'est',
  'ed', 'es', 'ly', 'er', 's',
];

const WORD_RE = /[\p{L}\p{N}]+/gu;
const CYRILLIC_RE = /[а-я]/;
const LATIN_RE = /[a-z]/;

export function normalizePlainText(raw: string): string {
  return raw
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<figure\b[^>]*>[\s\S]*?<\/figure>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[`*_#>~|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeWord(raw: string): string {
  return raw.toLocaleLowerCase('ru').replace(/ё/g, 'е');
}

export function stemToken(rawWord: string): string {
  const word = normalizeWord(rawWord);
  if (word.length < 4) return word;

  if (CYRILLIC_RE.test(word)) {
    for (const suffix of RU_SUFFIXES) {
      if (word.endsWith(suffix) && word.length - suffix.length >= 3) {
        return word.slice(0, word.length - suffix.length);
      }
    }
    return word;
  }

  if (LATIN_RE.test(word)) {
    for (const suffix of EN_SUFFIXES) {
      if (word.endsWith(suffix) && word.length - suffix.length >= 3) {
        let stem = word.slice(0, word.length - suffix.length);
        // Collapse doubled trailing consonant after -ing/-ed/-er (e.g. "running" -> "run").
        if (stem.length >= 4 && stem[stem.length - 1] === stem[stem.length - 2]) {
          stem = stem.slice(0, -1);
        }
        return stem;
      }
    }
  }

  return word;
}

export function extractCharTrigrams(normalizedWord: string): string[] {
  const clean = normalizedWord.slice(0, 24);
  if (clean.length < 3) return [];
  const grams: string[] = [];
  for (let i = 0; i <= clean.length - 3; i += 1) {
    grams.push(`${TRIGRAM_PREFIX}${clean.slice(i, i + 3)}`);
  }
  return grams;
}

export type TokenizedText = {
  readonly words: readonly string[];
  readonly stems: readonly string[];
  readonly trigrams: readonly string[];
};

export function tokenizeText(raw: string): TokenizedText {
  const plain = normalizePlainText(raw);
  const matches = plain.match(WORD_RE) ?? [];
  const words: string[] = [];
  const stems: string[] = [];
  const trigrams: string[] = [];

  for (const token of matches) {
    const word = normalizeWord(token);
    if (word.length < 2 && !/^\d$/.test(word)) continue;
    if (STOPWORDS.has(word)) continue;
    words.push(word);
    const stem = stemToken(word);
    stems.push(stem);
    if (word.length >= 3) {
      const grams = extractCharTrigrams(word);
      for (const g of grams) trigrams.push(g);
    }
  }

  return { words, stems, trigrams };
}

export function buildTokenVector(
  bodyText: string,
  opts?: { readonly title?: string; readonly maxTerms?: number },
): Record<string, number> {
  const counts = new Map<string, number>();

  const addText = (text: string, multiplier: number): void => {
    const { stems, trigrams } = tokenizeText(text);
    for (const stem of stems) {
      counts.set(stem, (counts.get(stem) ?? 0) + STEM_WEIGHT * multiplier);
    }
    for (const gram of trigrams) {
      counts.set(gram, (counts.get(gram) ?? 0) + TRIGRAM_WEIGHT * multiplier);
    }
  };

  if (opts?.title) addText(opts.title, TITLE_BOOST);
  addText(bodyText, 1.0);

  const maxTerms = opts?.maxTerms ?? DEFAULT_MAX_TERMS;
  if (counts.size <= maxTerms) {
    const out: Record<string, number> = {};
    for (const [k, v] of counts) out[k] = round4(v);
    return out;
  }

  // Keep stems preferentially over trigrams when truncating very long documents.
  const entries = [...counts.entries()].sort((a, b) => {
    const aGram = a[0].startsWith(TRIGRAM_PREFIX) ? 1 : 0;
    const bGram = b[0].startsWith(TRIGRAM_PREFIX) ? 1 : 0;
    if (aGram !== bGram) return aGram - bGram;
    return b[1] - a[1];
  });

  const out: Record<string, number> = {};
  for (const [k, v] of entries.slice(0, maxTerms)) {
    out[k] = round4(v);
  }
  return out;
}

export function serializeTokenVector(vector: SemanticTokenVector): string {
  return JSON.stringify(vector);
}

export function parseTokenVector(json: string): SemanticTokenVector {
  try {
    const parsed = JSON.parse(json) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: Record<string, number> = {};
    for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
        result[key] = val;
      }
    }
    return result;
  } catch {
    return {};
  }
}

export function isTrigramKey(key: string): boolean {
  return key.startsWith(TRIGRAM_PREFIX);
}

function splitVector(vec: SemanticTokenVector): {
  stems: Map<string, number>;
  trigrams: Map<string, number>;
  stemLength: number;
} {
  const stems = new Map<string, number>();
  const trigrams = new Map<string, number>();
  let stemLength = 0;
  for (const [k, v] of Object.entries(vec)) {
    if (v <= 0) continue;
    if (isTrigramKey(k)) {
      trigrams.set(k, v);
    } else {
      stems.set(k, v);
      stemLength += v;
    }
  }
  return { stems, trigrams, stemLength };
}

function cosineMaps(a: ReadonlyMap<string, number>, b: ReadonlyMap<string, number>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (const [k, va] of a) {
    normA += va * va;
    const vb = b.get(k);
    if (vb !== undefined) dot += va * vb;
  }
  for (const vb of b.values()) normB += vb * vb;
  if (dot === 0 || normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

function diceOverlap(a: ReadonlyMap<string, number>, b: ReadonlyMap<string, number>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  for (const k of a.keys()) {
    if (b.has(k)) shared += 1;
  }
  return (2 * shared) / (a.size + b.size);
}

/**
 * Pure symmetric similarity score in [0, 1] for duplicate task detection.
 * Combines stem cosine, character 3-gram cosine, and stem Dice overlap.
 */
export function computeSimilarityScore(textA: string, textB: string): number {
  const normA = normalizePlainText(textA);
  const normB = normalizePlainText(textB);
  if (!normA || !normB) return 0;
  if (normalizeWord(normA) === normalizeWord(normB)) return 1;

  const vecA = splitVector(buildTokenVector(normA, { maxTerms: 400 }));
  const vecB = splitVector(buildTokenVector(normB, { maxTerms: 400 }));
  if (vecA.stems.size === 0 || vecB.stems.size === 0) return 0;

  const stemCos = cosineMaps(vecA.stems, vecB.stems);
  const triCos = cosineMaps(vecA.trigrams, vecB.trigrams);
  const overlap = diceOverlap(vecA.stems, vecB.stems);

  const score = 0.55 * stemCos + 0.25 * triCos + 0.2 * overlap;
  return round4(Math.max(0, Math.min(1, score)));
}

export type ScorableDocument<T = unknown> = {
  readonly id: string;
  readonly title: string;
  readonly bodyText: string;
  readonly vector: SemanticTokenVector;
  readonly meta: T;
};

export type ScoredDocument<T = unknown> = {
  readonly id: string;
  readonly score: number;
  readonly snippet: string;
  readonly meta: T;
};

/**
 * Hybrid BM25 + TF-IDF Cosine ranker across a corpus of pre-tokenized documents.
 * Automatically expands query across RU/EN keyboard layouts via keyboardLayoutQueryVariants.
 */
export function scoreDocumentsHybrid<T>(
  docs: readonly ScorableDocument<T>[],
  rawQuery: string,
  opts?: { readonly limit?: number; readonly minScore?: number },
): ScoredDocument<T>[] {
  const query = rawQuery.trim();
  if (!query || docs.length === 0) return [];

  const limit = opts?.limit ?? 20;
  const minScore = opts?.minScore ?? 0.04;
  const N = docs.length;

  // Build document frequency table and average stem length.
  const df = new Map<string, number>();
  let totalStemLen = 0;
  const parsedDocs = docs.map((doc) => {
    const parts = splitVector(doc.vector);
    totalStemLen += parts.stemLength;
    for (const k of Object.keys(doc.vector)) {
      df.set(k, (df.get(k) ?? 0) + 1);
    }
    return {
      doc,
      parts,
      titleLower: normalizeWord(doc.title),
      bodyLower: normalizeWord(doc.bodyText),
    };
  });
  const avgdl = Math.max(1, totalStemLen / N);
  const idf = (term: string): number => {
    const freq = df.get(term);
    // Out-of-vocabulary query terms (e.g. conversational words in natural-language RAG
    // questions) get a modest floor so they do not overwhelm matching corpus terms.
    if (freq === undefined) return 0.5;
    return Math.log(1 + (N - freq + 0.5) / (freq + 0.5)) + 0.5;
  };

  // Precompute TF-IDF L2 norms for each document once.
  const docNorms = parsedDocs.map(({ doc }) => {
    let sumSq = 0;
    for (const [k, tf] of Object.entries(doc.vector)) {
      const w = Math.log1p(tf) * idf(k);
      sumSq += w * w;
    }
    return Math.sqrt(sumSq);
  });

  // Expand query into keyboard-layout variants (e.g. "fdnjhbp" -> ["fdnjhbp", "авториз"]).
  const variants = keyboardLayoutQueryVariants(query);
  const preparedVariants = variants
    .map((variant) => {
      const vec = buildTokenVector(variant, { maxTerms: 160 });
      const parts = splitVector(vec);
      const tfidf = new Map<string, number>();
      let normSq = 0;
      for (const [k, tf] of Object.entries(vec)) {
        const w = Math.log1p(tf) * idf(k);
        tfidf.set(k, w);
        normSq += w * w;
      }
      // Upper-bound BM25 over in-corpus stems for normalizing into [0, 1].
      let inCorpusMaxBm25 = 0;
      let allMaxBm25 = 0;
      for (const stem of parts.stems.keys()) {
        const bound = idf(stem) * (BM25_K1 + 1);
        allMaxBm25 += bound;
        if (df.has(stem)) inCorpusMaxBm25 += bound;
      }
      return {
        variant,
        variantLower: normalizeWord(variant),
        parts,
        tfidf,
        norm: Math.sqrt(normSq),
        maxBm25: Math.max(inCorpusMaxBm25 || allMaxBm25, 1e-6),
      };
    })
    .filter((v) => v.parts.stems.size > 0 || v.parts.trigrams.size > 0);

  if (preparedVariants.length === 0) return [];

  const ranked: Array<{ index: number; score: number; bestVariant: string }> = [];

  for (let i = 0; i < parsedDocs.length; i += 1) {
    const entry = parsedDocs[i]!;
    const docNorm = docNorms[i] ?? 0;
    let bestScore = 0;
    let bestVariant = query;

    for (const qv of preparedVariants) {
      // 1. BM25 over stems
      let bm25 = 0;
      let matchedStems = 0;
      for (const stem of qv.parts.stems.keys()) {
        const tf = entry.parts.stems.get(stem);
        if (tf === undefined || tf <= 0) continue;
        matchedStems += 1;
        const termIdf = idf(stem);
        const denom = tf + BM25_K1 * (1 - BM25_B + BM25_B * (entry.parts.stemLength / avgdl));
        bm25 += termIdf * ((tf * (BM25_K1 + 1)) / denom);
      }
      const bm25Norm = Math.min(1, bm25 / qv.maxBm25);

      // 2. TF-IDF Cosine over full vector (stems + char 3-grams)
      let cosine = 0;
      if (docNorm > 0 && qv.norm > 0) {
        let dot = 0;
        for (const [k, qw] of qv.tfidf) {
          const dtf = entry.doc.vector[k];
          if (dtf === undefined || dtf <= 0) continue;
          dot += qw * (Math.log1p(dtf) * idf(k));
        }
        cosine = dot / (docNorm * qv.norm);
      }

      // 3. Exact phrase / title match boost
      let boost = 0;
      if (qv.variantLower.length >= 2) {
        if (entry.titleLower.includes(qv.variantLower)) {
          boost += 0.22;
        } else if (entry.bodyLower.includes(qv.variantLower)) {
          boost += 0.1;
        }
      }
      if (qv.parts.stems.size > 0 && matchedStems === qv.parts.stems.size) {
        boost += 0.08;
      }

      const hybrid = Math.min(1, 0.55 * bm25Norm + 0.45 * cosine + boost);
      if (hybrid > bestScore) {
        bestScore = hybrid;
        bestVariant = qv.variant;
      }
    }

    if (bestScore >= minScore) {
      ranked.push({ index: i, score: round4(bestScore), bestVariant });
    }
  }

  ranked.sort((a, b) => b.score - a.score);

  return ranked.slice(0, limit).map(({ index, score, bestVariant }) => {
    const item = parsedDocs[index]!;
    return {
      id: item.doc.id,
      score,
      snippet: buildSnippet(item.doc.bodyText || item.doc.title, bestVariant),
      meta: item.doc.meta,
    };
  });
}

export function buildSnippet(bodyText: string, query: string, maxLen = 220): string {
  const clean = normalizePlainText(bodyText);
  if (!clean) return '';
  if (clean.length <= maxLen) return clean;

  const lower = normalizeWord(clean);
  const variants = keyboardLayoutQueryVariants(query);
  let bestPos = -1;

  // Prefer exact phrase match across keyboard-layout variants.
  for (const variant of variants) {
    const vLower = normalizeWord(variant);
    if (vLower.length >= 2) {
      const idx = lower.indexOf(vLower);
      if (idx >= 0) {
        bestPos = idx;
        break;
      }
    }
  }

  // Fallback to first matching stem or word prefix.
  if (bestPos < 0) {
    const stems = new Set<string>();
    for (const variant of variants) {
      for (const stem of tokenizeText(variant).stems) {
        if (stem.length >= 2) stems.add(stem);
      }
    }
    for (const stem of stems) {
      const idx = lower.indexOf(stem);
      if (idx >= 0 && (bestPos < 0 || idx < bestPos)) {
        bestPos = idx;
      }
    }
  }

  if (bestPos < 0) {
    return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
  }

  const contextBefore = Math.floor(maxLen * 0.3);
  let start = Math.max(0, bestPos - contextBefore);
  if (start > 0) {
    const spaceAfter = clean.indexOf(' ', start);
    if (spaceAfter > 0 && spaceAfter < bestPos) start = spaceAfter + 1;
  }
  let end = Math.min(clean.length, start + maxLen);
  if (end < clean.length) {
    const lastSpace = clean.lastIndexOf(' ', end);
    if (lastSpace > start + Math.floor(maxLen * 0.5)) end = lastSpace;
  }

  const prefix = start > 0 ? '…' : '';
  const suffix = end < clean.length ? '…' : '';
  return `${prefix}${clean.slice(start, end).trim()}${suffix}`;
}

export type HighlightSegment = {
  readonly text: string;
  readonly match: boolean;
};

/**
 * Splits a snippet into matched/unmatched segments for safe highlighting (no raw HTML).
 */
export function highlightSnippetSegments(snippet: string, query: string): HighlightSegment[] {
  if (!snippet || !query.trim()) return snippet ? [{ text: snippet, match: false }] : [];

  const needles = new Set<string>();
  for (const variant of keyboardLayoutQueryVariants(query)) {
    const { words, stems } = tokenizeText(variant);
    for (const w of words) if (w.length >= 2) needles.add(w);
    for (const s of stems) if (s.length >= 3) needles.add(s);
  }
  if (needles.size === 0) return [{ text: snippet, match: false }];

  const lower = normalizeWord(snippet);
  const ranges: Array<[number, number]> = [];

  for (const needle of needles) {
    let from = lower.indexOf(needle);
    while (from >= 0) {
      // Extend match to end of word for natural highlighting.
      let end = from + needle.length;
      while (end < snippet.length && /[\p{L}\p{N}]/u.test(snippet[end]!)) end += 1;
      ranges.push([from, end]);
      from = lower.indexOf(needle, end);
    }
  }

  if (ranges.length === 0) return [{ text: snippet, match: false }];

  ranges.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const merged: Array<[number, number]> = [];
  for (const range of ranges) {
    const prev = merged[merged.length - 1];
    if (!prev || range[0] > prev[1]) {
      merged.push([range[0], range[1]]);
    } else if (range[1] > prev[1]) {
      prev[1] = range[1];
    }
  }

  const segments: HighlightSegment[] = [];
  let cursor = 0;
  for (const [start, end] of merged) {
    if (start > cursor) segments.push({ text: snippet.slice(cursor, start), match: false });
    segments.push({ text: snippet.slice(start, end), match: true });
    cursor = end;
  }
  if (cursor < snippet.length) segments.push({ text: snippet.slice(cursor), match: false });
  return segments;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}
