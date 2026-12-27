import { createHash } from 'node:crypto';
import type { Pool, RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import type { SeoRepository } from '../../application/seo/ports.js';
import { SeoError, type Article } from '../../domain/seo/Article.js';
import { identity, type Kind, type Observation, type SavedSummary, type StoredReport } from '../../domain/seo/Reports.js';

function decode<T>(value: string | T): T {
  return typeof value === 'string' ? JSON.parse(value) as T : value;
}

export class MysqlSeoRepository implements SeoRepository {
  constructor(private readonly pool: Pool) {}

  async articles(): Promise<Article[]> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      'SELECT slug,locale,revision,content,updated_ms FROM seo_articles ORDER BY updated_ms DESC',
    );
    return rows.map(row => ({
      slug: row.slug, locale: row.locale, revision: row.revision, updatedMs: Number(row.updated_ms),
      ...decode<Pick<Article, 'draft'|'live'|'scheduled'>>(row.content),
    }));
  }

  async save(a: Article, editorId: string) {
    const { slug, locale, revision, updatedMs, ...content } = a;
    const params = [JSON.stringify(content), editorId, updatedMs, slug, locale];
    const conflict = () => new SeoError('conflict', 'Версия изменилась. Обновите статью перед сохранением.');
    if (revision === 1) {
      try {
        await this.pool.execute(
          'INSERT INTO seo_articles (content,editor_id,updated_ms,slug,locale,revision) VALUES (?,?,?,?,?,1)', params,
        );
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ER_DUP_ENTRY') throw conflict();
        throw e;
      }
    } else {
      const [result] = await this.pool.execute<ResultSetHeader>(
        `UPDATE seo_articles SET content=?, editor_id=?, updated_ms=?, revision=revision+1
         WHERE slug=? AND locale=? AND revision=?`, [...params, revision - 1],
      );
      if (!result.affectedRows) throw conflict();
    }
  }

  async list(kind: Kind): Promise<Observation[]> {
    const [rows] = await this.pool.execute<RowDataPacket[]>(
      'SELECT payload FROM seo_observations WHERE kind=? ORDER BY observed_on DESC, updated_ms DESC, observation_id LIMIT 5000', [kind],
    );
    return rows.map(row => decode<Observation>(row.payload));
  }

  async summaries(): Promise<SavedSummary[]> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT s.payload FROM seo_observations s
       JOIN (SELECT provider, MAX(observed_on) AS latest FROM seo_observations WHERE kind='summary' GROUP BY provider) m
         ON s.provider=m.provider AND s.observed_on=m.latest
       WHERE s.kind='summary'`,
    );
    return rows.map(row => decode<SavedSummary>(row.payload));
  }

  async record(rows: StoredReport[], editorId: string) {
    if (!rows.length) return;
    const now = Date.now();
    const conn = await this.pool.getConnection();
    try {
      await conn.beginTransaction();
      for (let i = 0; i < rows.length; i += 250) {
        const batch = rows.slice(i, i + 250).map(row => [
          row.kind, createHash('sha256').update(identity(row)).digest('hex'),
          row.provider, row.date, JSON.stringify(row), editorId, now,
        ]);
        await conn.query(
          `INSERT INTO seo_observations (kind,observation_id,provider,observed_on,payload,editor_id,updated_ms)
           VALUES ? ON DUPLICATE KEY UPDATE payload=VALUES(payload), observed_on=VALUES(observed_on),
           editor_id=VALUES(editor_id), updated_ms=VALUES(updated_ms)`, [batch],
        );
      }
      await conn.commit();
    } catch (e) {
      await conn.rollback();
      throw e;
    } finally { conn.release(); }
  }
}
