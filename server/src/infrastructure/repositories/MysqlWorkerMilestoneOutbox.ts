import type { Pool, RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import type { WorkerMilestoneOutbox, Milestone } from '../../application/telegram/WorkerTaskNotifications.js';

export class MysqlWorkerMilestoneOutbox implements WorkerMilestoneOutbox {
  constructor(private readonly pool: Pool) {}
  async enqueue(e: Milestone): Promise<void> {
    await this.pool.query(`INSERT IGNORE INTO telegram_worker_lifecycle
      (event_key,user_id,task_id,project_id,kind,label,question_id,comment_id)
      VALUES (?,?,?,?,?,?,?,?)`, [e.eventKey,e.userId,e.taskId,e.projectId,e.kind,e.label,e.questionId ?? null,e.commentId ?? null]);
  }
  async due(): Promise<Milestone[]> {
    const [rows] = await this.pool.query<(RowDataPacket & Milestone)[]>(`SELECT event_key AS eventKey,user_id AS userId,
      task_id AS taskId,project_id AS projectId,kind,label,question_id AS questionId,comment_id AS commentId,attempts
      FROM telegram_worker_lifecycle WHERE completed_at IS NULL AND due_at <= NOW(3) ORDER BY created_at LIMIT 50`);
    return rows;
  }
  async claim(e: Milestone, lease: string): Promise<boolean> {
    const [r] = await this.pool.query<ResultSetHeader>(`UPDATE telegram_worker_lifecycle
      SET lease=?,due_at=NOW(3)+INTERVAL 5 MINUTE,attempts=attempts+1
      WHERE event_key=? AND user_id=? AND completed_at IS NULL AND due_at<=NOW(3)`,[lease,e.eventKey,e.userId]);
    return r.affectedRows === 1;
  }
  async finish(e: Milestone, lease: string): Promise<void> {
    await this.pool.query('UPDATE telegram_worker_lifecycle SET completed_at=NOW(3),lease=NULL WHERE event_key=? AND user_id=? AND lease=?',[e.eventKey,e.userId,lease]);
  }
  async retry(e: Milestone, lease: string, seconds: number): Promise<void> {
    await this.pool.query('UPDATE telegram_worker_lifecycle SET due_at=TIMESTAMPADD(SECOND,?,NOW(3)),lease=NULL WHERE event_key=? AND user_id=? AND lease=?',[Math.ceil(seconds),e.eventKey,e.userId,lease]);
  }
}
