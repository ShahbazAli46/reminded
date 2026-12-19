import type { RowDataPacket } from 'mysql2';
import { pool } from '../config/database.js';

interface TaskMediaRow extends RowDataPacket {
  object_id: string;
}

export class TaskMediaModel {
  static async register(taskId: string, objectIds: string[]): Promise<void> {
    if (objectIds.length === 0) return;
    await pool.query(
      'INSERT IGNORE INTO task_media (task_id, object_id) VALUES ?',
      [objectIds.map((objectId) => [taskId, objectId])],
    );
  }

  static async findObjectIds(taskId: string): Promise<string[]> {
    const [rows] = await pool.query<TaskMediaRow[]>(
      'SELECT object_id FROM task_media WHERE task_id = ?',
      [taskId],
    );
    return rows.map((row) => row.object_id);
  }

  static async exists(taskId: string, objectId: string): Promise<boolean> {
    const [rows] = await pool.query<TaskMediaRow[]>(
      'SELECT object_id FROM task_media WHERE task_id = ? AND object_id = ? LIMIT 1',
      [taskId, objectId],
    );
    return rows.length > 0;
  }
}
