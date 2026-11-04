import { SyncModel } from './sync.model.js';
import type { PoolConnection } from 'mysql2/promise';
import { pool } from '../config/database.js';
import type { RowDataPacket, ResultSetHeader } from 'mysql2';
import { normalizePhoneNumber } from '../utils/crypto.utils.js';

export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';
export type TaskStatus =
  | 'upcoming'
  | 'pending'
  | 'done_pending_confirmation'
  | 'completed'
  | 'cancelled';
export type ReadState = 'sent' | 'delivered' | 'notified' | 'opened';

export interface TaskRow extends RowDataPacket {
  id: string;
  creator_id: number;
  assignee_phone: string;
  assignee_id: number | null;
  title?: string | null;
  note?: string | null;
  attachment_url?: string | null;
  audio_note_url?: string | null;
  audio_note_duration?: string | null;
  encrypted_task_key_for_creator: string | null;
  encrypted_task_key_for_assignee: string | null;
  encrypted_payload: string | null;
  payload_iv: string | null;
  priority: TaskPriority;
  status: TaskStatus;
  due_at: Date;
  remind_before: string[] | string | null;
  repeat_pattern: 'none' | 'daily' | 'weekly' | 'monthly';
  read_state: ReadState;
  created_at: Date;
  updated_at: Date;
  completed_at?: Date | null;

  // Joined user metadata
  creator_name?: string | null;
  creator_phone?: string;
  creator_avatar?: string | null;
  creator_public_key?: string;
  assignee_name?: string | null;
  assignee_avatar?: string | null;
  assignee_public_key?: string;
}

export class TaskModel {
  /**
   * Insert a new task (supports both direct fields and Zero-Knowledge encryption)
   */
  static async create(data: {
    id: string;
    creatorId: number;
    assigneePhone: string;
    assigneeId?: number | null;
    title?: string | null;
    note?: string | null;
    attachmentUrl?: string | null;
    audioNoteUrl?: string | null;
    audioNoteDuration?: string | null;
    encryptedTaskKeyForCreator?: string | null;
    encryptedTaskKeyForAssignee?: string | null;
    encryptedPayload?: string | null;
    payloadIv?: string | null;
    priority?: TaskPriority;
    status?: TaskStatus;
    dueAt: Date;
    remindBefore?: string[] | null;
    repeatPattern?: 'none' | 'daily' | 'weekly' | 'monthly';
  }): Promise<TaskRow> {
    const normalizedPhone = normalizePhoneNumber(data.assigneePhone);

    let resolvedAssigneeId = data.assigneeId ?? null;
    return SyncModel.transaction(async connection => {
      const [assignees] = await connection.query<RowDataPacket[]>('SELECT id FROM users WHERE phone_number = ?', [normalizedPhone]);
      resolvedAssigneeId = assignees[0]?.id ?? resolvedAssigneeId;
      return [data.creatorId, ...(resolvedAssigneeId ? [resolvedAssigneeId] : [])];
    }, async (connection, users) => {
      await connection.query<ResultSetHeader>(
        `INSERT INTO tasks (
          id, creator_id, assignee_phone, assignee_id,
          title, note, attachment_url, audio_note_url, audio_note_duration,
          encrypted_task_key_for_creator, encrypted_task_key_for_assignee,
          encrypted_payload, payload_iv, priority, status, due_at, remind_before, repeat_pattern, read_state
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'sent')`,
        [
          data.id,
          data.creatorId,
          normalizedPhone,
          resolvedAssigneeId,
          null,
          null,
          null,
          null,
          null,
          data.encryptedTaskKeyForCreator || null,
          data.encryptedTaskKeyForAssignee || null,
          data.encryptedPayload || null,
          data.payloadIv || null,
          data.priority || 'medium',
          data.status || 'upcoming',
          data.dueAt,
          JSON.stringify(data.remindBefore ?? ['15 min', '5 min']),
          data.repeatPattern || 'none',
        ]
      );

      const created = await this.findById(data.id, connection);
      await SyncModel.publishTask(connection, users, data.id);
      return created!;
    }, normalizedPhone);
  }

  /**
   * Find task by ID with joined creator & assignee profiles
   */
  static async findById(id: string, connection?: PoolConnection): Promise<TaskRow | null> {
    const [rows] = await (connection ?? pool).query<TaskRow[]>(
      `SELECT 
        t.*,
        uc.name AS creator_name,
        uc.phone_number AS creator_phone,
        uc.avatar_url AS creator_avatar,
        uc.public_key AS creator_public_key,
        ua.name AS assignee_name,
        ua.avatar_url AS assignee_avatar,
        ua.public_key AS assignee_public_key
      FROM tasks t
      LEFT JOIN users uc ON t.creator_id = uc.id
      LEFT JOIN users ua ON t.assignee_id = ua.id
      WHERE t.id = ? LIMIT 1`,
      [id]
    );

    return rows[0] || null;
  }

  /**
   * Fetch tasks for a specific user with segmented filters
   */
  static async findUserTasks(params: {
    userId: number;
    userPhone: string;
    segment: 'assigned' | 'created';
    filter?: 'all' | 'upcoming' | 'pending' | 'completed';
    limit?: number;
    offset?: number;
  }): Promise<TaskRow[]> {
    const normalizedPhone = normalizePhoneNumber(params.userPhone);
    const conditions: string[] = [];
    const values: any[] = [];

    if (params.segment === 'assigned') {
      conditions.push('(t.assignee_id = ? OR t.assignee_phone = ?)');
      values.push(params.userId, normalizedPhone);
    } else {
      conditions.push('t.creator_id = ?');
      values.push(params.userId);
    }

    if (params.filter && params.filter !== 'all') {
      if (params.filter === 'upcoming') {
        conditions.push("t.status = 'upcoming'");
      } else if (params.filter === 'pending') {
        conditions.push("t.status = 'pending'");
      } else if (params.filter === 'completed') {
        conditions.push("t.status IN ('completed', 'done_pending_confirmation')");
      }
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const limit = params.limit || 100;
    const offset = params.offset || 0;

    values.push(limit, offset);

    const [rows] = await pool.query<TaskRow[]>(
      `SELECT 
        t.*,
        uc.name AS creator_name,
        uc.phone_number AS creator_phone,
        uc.avatar_url AS creator_avatar,
        uc.public_key AS creator_public_key,
        ua.name AS assignee_name,
        ua.avatar_url AS assignee_avatar,
        ua.public_key AS assignee_public_key
      FROM tasks t
      LEFT JOIN users uc ON t.creator_id = uc.id
      LEFT JOIN users ua ON t.assignee_id = ua.id
      ${whereClause}
      ORDER BY t.due_at ASC, t.created_at DESC
      LIMIT ? OFFSET ?`,
      values
    );

    return rows;
  }

  /**
   * Update task status (lifecycle transitions)
   */
  static async updateStatus(id: string, status: TaskStatus): Promise<void> {
    await SyncModel.taskTransaction(id, async (connection, users) => {
      await connection.query(
        `UPDATE tasks SET status = ?,
          completed_at = CASE WHEN ? IN ('completed', 'cancelled') THEN CURRENT_TIMESTAMP ELSE NULL END,
          updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [status, status, id]
      );
      await SyncModel.publishTask(connection, users, id);
    });
  }

  static async findExpiredCompleted(cutoff: Date): Promise<string[]> {
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT id FROM tasks
       WHERE status IN ('completed', 'cancelled')
         AND completed_at IS NOT NULL
         AND completed_at <= ?
       ORDER BY completed_at ASC
       LIMIT 500`,
      [cutoff],
    );
    return rows.map((row) => String(row.id));
  }

  static async delete(id: string): Promise<void> {
    await SyncModel.taskTransaction(id, async (connection, users) => {
      await connection.query('DELETE FROM tasks WHERE id = ?', [id]);
      await SyncModel.publishTaskDeletion(connection, users, id);
    });
  }

  /**
   * Update task details (creator edits)
   */
  static async updateFields(
    id: string,
    data: {
      encryptedPayload?: string;
      payloadIv?: string;
      dueAt?: Date;
      priority?: TaskPriority;
      encryptedTaskKeyForAssignee?: string | null;
    }
  ): Promise<void> {
    const fields: string[] = [];
    const values: any[] = [];

    if (data.encryptedPayload) {
      fields.push('encrypted_payload = ?');
      values.push(data.encryptedPayload);
    }
    if (data.payloadIv) {
      fields.push('payload_iv = ?');
      values.push(data.payloadIv);
    }
    if (data.dueAt) {
      fields.push('due_at = ?');
      values.push(data.dueAt);
    }
    if (data.priority) {
      fields.push('priority = ?');
      values.push(data.priority);
    }
    if (data.encryptedTaskKeyForAssignee !== undefined) {
      fields.push('encrypted_task_key_for_assignee = ?');
      values.push(data.encryptedTaskKeyForAssignee);
    }

    if (fields.length === 0) return;

    values.push(id);
    await SyncModel.taskTransaction(id, async (connection, users) => {
      await connection.query(
        `UPDATE tasks SET ${fields.join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        values
      );
      await SyncModel.publishTask(connection, users, id);
    });
  }

  /**
   * Mark task read/delivery state with strictly monotonic forward progression:
   * sent (1) -> delivered (2) -> notified (3) -> opened (4)
   */
  static async updateReadState(id: string, readState: ReadState): Promise<boolean> {
    return SyncModel.taskTransaction(id, async (connection, users) => {
      const [rows] = await connection.query<TaskRow[]>('SELECT * FROM tasks WHERE id = ? FOR UPDATE', [id]);
      const current = rows[0];
      const rank: Record<ReadState, number> = { sent: 0, delivered: 1, notified: 2, opened: 3 };
      if (!current || rank[current.read_state] >= rank[readState]) return false;
      await connection.query('UPDATE tasks SET read_state = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [readState, id]);
      await SyncModel.publishTask(connection, users, id);
      return true;
    });
  }

  /**
   * Associate previously created tasks with a newly registered user account
   */
  static async claimUnregisteredTasks(phone: string, userId: number): Promise<number> {
    const normalized = normalizePhoneNumber(phone);
    const [existing] = await pool.query<TaskRow[]>(
      'SELECT * FROM tasks WHERE assignee_phone = ? AND assignee_id IS NULL', [normalized]);
    const users = [userId, ...existing.map(row => row.creator_id)];
    return SyncModel.transaction(users, async (connection, lockedUsers) => {
      // Operate on the discovered IDs only; a concurrent creator publishes its own new task.
      let count = 0;
      for (const task of existing) {
        const [result] = await connection.query<ResultSetHeader>(
          'UPDATE tasks SET assignee_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND assignee_id IS NULL',
          [userId, task.id]);
        count += result.affectedRows;
        if (result.affectedRows) await SyncModel.publishTask(connection,
          lockedUsers.filter(id => id === userId || id === task.creator_id), task.id);
      }
      return count;
    }, normalized);
  }

  /**
   * Fetch delta changes since timestamp for fast sync
   */
  static async findDeltaTasks(
    userId: number,
    userPhone: string,
    since: Date
  ): Promise<TaskRow[]> {
    const normalized = normalizePhoneNumber(userPhone);

    const [rows] = await pool.query<TaskRow[]>(
      `SELECT 
        t.*,
        uc.name AS creator_name,
        uc.phone_number AS creator_phone,
        uc.avatar_url AS creator_avatar,
        uc.public_key AS creator_public_key,
        ua.name AS assignee_name,
        ua.avatar_url AS assignee_avatar,
        ua.public_key AS assignee_public_key
      FROM tasks t
      LEFT JOIN users uc ON t.creator_id = uc.id
      LEFT JOIN users ua ON t.assignee_id = ua.id
      WHERE (t.creator_id = ? OR t.assignee_id = ? OR t.assignee_phone = ?)
        AND t.updated_at > ?
      ORDER BY t.updated_at ASC`,
      [userId, userId, normalized, since]
    );

    return rows;
  }
}
