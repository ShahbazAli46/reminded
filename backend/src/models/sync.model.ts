import type { PoolConnection } from 'mysql2/promise';
import type { RowDataPacket } from 'mysql2';
import { pool } from '../config/database.js';

export type SyncEntity = 'task' | 'comment' | 'contact';
export interface SyncChange {
  sequence: string;
  entity: SyncEntity;
  operation: 'upsert' | 'delete';
  id: string;
  payload: Record<string, unknown> | null;
}

export const taskSelect = `SELECT t.*, uc.name AS creator_name, uc.phone_number AS creator_phone,
  uc.avatar_url AS creator_avatar, uc.public_key AS creator_public_key,
  ua.name AS assignee_name, ua.avatar_url AS assignee_avatar, ua.public_key AS assignee_public_key
  FROM tasks t LEFT JOIN users uc ON t.creator_id = uc.id LEFT JOIN users ua ON t.assignee_id = ua.id`;
export const commentSelect = `SELECT c.*, u.name AS sender_name, u.avatar_url AS sender_avatar
  FROM task_comments c LEFT JOIN users u ON c.sender_id = u.id`;
export const contactSelect = `SELECT r.*, s.name AS sender_name, s.phone_number AS sender_phone,
  s.avatar_url AS sender_avatar, v.name AS receiver_name, v.phone_number AS receiver_phone,
  v.avatar_url AS receiver_avatar FROM contacts_relations r
  JOIN users s ON r.sender_id = s.id JOIN users v ON r.receiver_id = v.id`;

export class SyncModel {
  static async append(connection: PoolConnection, userId: number, entity: SyncEntity,
    row: RowDataPacket): Promise<void> {
    // The state row is locked for the entire transaction. No auto-increment/commit-order gaps.
    await connection.query('UPDATE user_sync_state SET latest_sequence = latest_sequence + 1 WHERE user_id = ?', [userId]);
    await connection.query(`INSERT INTO user_sync_changes (user_id, sequence, entity, operation, entity_id, payload)
      SELECT user_id, latest_sequence, ?, 'upsert', ?, ? FROM user_sync_state WHERE user_id = ?`,
    [entity, String(row.id), JSON.stringify(row), userId]);
  }

  private static async initialize(connection: PoolConnection, userId: number): Promise<void> {
    const [state] = await connection.query<RowDataPacket[]>('SELECT initialized FROM user_sync_state WHERE user_id = ?', [userId]);
    if (state[0].initialized) return;
    const [users] = await connection.query<RowDataPacket[]>('SELECT phone_number FROM users WHERE id = ?', [userId]);
    if (!users.length) throw Object.assign(new Error('Sync user not found'), { statusCode: 404 });
    // One-time legacy bootstrap; all writers acquire these same state locks before changing entities.
    const [tasks] = await connection.query<RowDataPacket[]>(`${taskSelect}
      WHERE t.creator_id = ? OR t.assignee_id = ? OR t.assignee_phone = ? ORDER BY t.id`,
    [userId, userId, users[0].phone_number]);
    for (const row of tasks) await this.append(connection, userId, 'task', row);
    const [comments] = await connection.query<RowDataPacket[]>(`${commentSelect} JOIN tasks t ON c.task_id = t.id
      WHERE t.creator_id = ? OR t.assignee_id = ? OR t.assignee_phone = ? ORDER BY c.id`,
    [userId, userId, users[0].phone_number]);
    for (const row of comments) await this.append(connection, userId, 'comment', row);
    const [contacts] = await connection.query<RowDataPacket[]>(`${contactSelect}
      WHERE r.sender_id = ? OR r.receiver_id = ? ORDER BY r.id`, [userId, userId]);
    for (const row of contacts) await this.append(connection, userId, 'contact', row);
    await connection.query('UPDATE user_sync_state SET initialized = 1 WHERE user_id = ?', [userId]);
  }

  static async transaction<T>(userIds: number[] | ((connection: PoolConnection) => Promise<number[]>),
    work: (connection: PoolConnection, users: number[]) => Promise<T>, phone?: string): Promise<T> {
    const connection = await pool.getConnection();
    try {
      await connection.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
      await connection.beginTransaction();
      // Serialize phone-based task writes with registration so a newly registered user's
      // first bootstrap cannot race a writer that resolved the phone before registration.
      if (phone) {
        await connection.query(`INSERT INTO sync_phone_locks (phone_number) VALUES (?)
          ON DUPLICATE KEY UPDATE phone_number = VALUES(phone_number)`, [phone]);
      }
      const users = [...new Set(typeof userIds === 'function' ? await userIds(connection) : userIds)].sort((a, b) => a - b);
      // Acquire every participant lock before bootstrapping or touching entity rows.
      for (const id of users) {
        await connection.query(`INSERT INTO user_sync_state (user_id) VALUES (?)
          ON DUPLICATE KEY UPDATE user_id = VALUES(user_id)`, [id]);
        await connection.query('SELECT user_id FROM user_sync_state WHERE user_id = ? FOR UPDATE', [id]);
      }
      for (const id of users) await this.initialize(connection, id);
      const result = await work(connection, users);
      await connection.commit();
      return result;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  static async taskUsers(id: string, connection?: PoolConnection): Promise<number[]> {
    const [rows] = await (connection ?? pool).query<RowDataPacket[]>(`SELECT t.creator_id, t.assignee_id, u.id AS phone_user_id
      FROM tasks t LEFT JOIN users u ON t.assignee_phone = u.phone_number WHERE t.id = ?`, [id]);
    return rows.length ? [...new Set([rows[0].creator_id, rows[0].assignee_id, rows[0].phone_user_id].filter((id): id is number => id != null))] : [];
  }

  static async taskTransaction<T>(id: string, work: (connection: PoolConnection, users: number[]) => Promise<T>): Promise<T> {
    const [tasks] = await pool.query<RowDataPacket[]>('SELECT assignee_phone FROM tasks WHERE id = ?', [id]);
    return this.transaction(connection => this.taskUsers(id, connection), work, tasks[0]?.assignee_phone);
  }

  static async publishTask(connection: PoolConnection, users: number[], id: string): Promise<void> {
    const [rows] = await connection.query<RowDataPacket[]>(`${taskSelect} WHERE t.id = ?`, [id]);
    if (rows[0]) for (const userId of users) await this.append(connection, userId, 'task', rows[0]);
  }

  static async publishTaskDeletion(connection: PoolConnection, users: number[], id: string): Promise<void> {
    for (const userId of users) {
      await connection.query('UPDATE user_sync_state SET latest_sequence = latest_sequence + 1 WHERE user_id = ?', [userId]);
      await connection.query(`INSERT INTO user_sync_changes (user_id, sequence, entity, operation, entity_id, payload)
        SELECT user_id, latest_sequence, 'task', 'delete', ?, NULL FROM user_sync_state WHERE user_id = ?`, [id, userId]);
    }
  }

  static async getPage(userId: number, cursor: string, limit: number): Promise<{cursor: string; hasMore: boolean; changes: SyncChange[]}> {
    let [heads] = await pool.query<RowDataPacket[]>(
      'SELECT CAST(latest_sequence AS CHAR) AS latest_sequence, initialized FROM user_sync_state WHERE user_id = ?', [userId]);
    if (!heads.length || !heads[0].initialized) {
      await this.transaction([userId], async () => undefined);
      [heads] = await pool.query<RowDataPacket[]>(
        'SELECT CAST(latest_sequence AS CHAR) AS latest_sequence, initialized FROM user_sync_state WHERE user_id = ?', [userId]);
    }
    const head: string = heads[0].latest_sequence;
    if (BigInt(cursor) > BigInt(head)) throw Object.assign(new Error('Cursor is ahead of this account; reset local sync data before restoring.'), { statusCode: 409 });
    if (cursor === head) return { cursor, hasMore: false, changes: [] };
    const [rows] = await pool.query<RowDataPacket[]>(`SELECT CAST(sequence AS CHAR) AS sequence, entity,
      operation, entity_id AS id, payload FROM user_sync_changes
      WHERE user_id = ? AND sequence > ? AND sequence <= ? ORDER BY sequence LIMIT ?`, [userId, cursor, head, limit]);
    const changes: SyncChange[] = rows.map(row => ({ sequence: row.sequence, entity: row.entity,
      operation: row.operation, id: row.id, payload: typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload }));
    const next = changes.at(-1)?.sequence ?? cursor;
    return { cursor: next, hasMore: BigInt(next) < BigInt(head), changes };
  }
}
