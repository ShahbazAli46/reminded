import crypto from 'crypto';
import { TaskModel, type TaskPriority, type TaskStatus, type TaskRow } from '../models/task.model.js';
import { CommentModel } from '../models/comment.model.js';
import { UserModel } from '../models/user.model.js';
import { ContactModel } from '../models/contact.model.js';
import { FcmService } from './fcm.service.js';
import { normalizePhoneNumber } from '../utils/crypto.utils.js';
import { R2Service } from './r2.service.js';
import { TaskMediaModel } from '../models/task-media.model.js';

export interface CreateTaskDTO {
  id?: string;
  creatorId: number;
  assigneePhone: string;
  assigneeName?: string | null;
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
  dueAt: Date | string;
  dueDateText?: string | null;
  remindBefore?: string[] | null;
  repeatPattern?: 'none' | 'daily' | 'weekly' | 'monthly';
  mediaObjectIds?: string[];
}

export class TaskService {
  /**
   * Create a new task/reminder and handle first-contact gating + unregistered number matching
   */
  static async createTask(data: CreateTaskDTO): Promise<{ task: TaskRow; isAssigneeRegistered: boolean }> {
    const taskId = data.id || `task_${crypto.randomUUID()}`;
    // Client IDs are idempotency keys scoped to the creator. A retry never edits the original.
    const existingResult = async (task: TaskRow) => {
      if (task.creator_id !== data.creatorId) {
        throw Object.assign(new Error('Task ID already belongs to another creator'), { statusCode: 409 });
      }
      const assignee = task.assignee_id ? null : await UserModel.findByPhoneNumber(task.assignee_phone);
      await TaskMediaModel.register(taskId, data.mediaObjectIds || []);
      return { task, isAssigneeRegistered: Boolean(task.assignee_id || assignee) };
    };
    if (data.id) {
      const existing = await TaskModel.findById(taskId);
      if (existing) return existingResult(existing);
    }
    const normalizedAssigneePhone = normalizePhoneNumber(data.assigneePhone);

    // Check if assignee is already registered
    const assigneeUser = await UserModel.findByPhoneNumber(normalizedAssigneePhone);
    const assigneeId = assigneeUser ? assigneeUser.id : null;

    // Check if creator is blocked by assignee
    if (assigneeId) {
      const isBlocked = await ContactModel.isBlocked(data.creatorId, assigneeId);
      if (isBlocked) {
        throw new Error('Unable to send task to this recipient.');
      }
    }

    const dueAtDate = new Date(data.dueAt);

    let task: TaskRow;
    try {
      task = await TaskModel.create({
        id: taskId,
        creatorId: data.creatorId,
        assigneePhone: normalizedAssigneePhone,
        assigneeId,
        title: null,
        note: null,
        attachmentUrl: null,
        audioNoteUrl: null,
        audioNoteDuration: null,
        encryptedTaskKeyForCreator: data.encryptedTaskKeyForCreator || null,
        encryptedTaskKeyForAssignee: data.encryptedTaskKeyForAssignee || null,
        encryptedPayload: data.encryptedPayload || null,
        payloadIv: data.payloadIv || null,
        priority: data.priority || 'medium',
        dueAt: dueAtDate,
        remindBefore: data.remindBefore ?? ['15 min', '5 min'],
        repeatPattern: data.repeatPattern || 'none',
      });
    } catch (error: unknown) {
      const duplicate = error as { code?: string; sql?: string };
      // Only a collision on the task insert is an idempotent create race. A duplicate
      // in a different table is an integrity failure and must remain visible.
      if (duplicate.code === 'ER_DUP_ENTRY' && /^\s*INSERT\s+INTO\s+tasks\s*\(/i.test(duplicate.sql ?? '')) {
        const existing = await TaskModel.findById(taskId);
        if (existing) return existingResult(existing);
      }
      throw error;
    }

    await TaskMediaModel.register(taskId, data.mediaObjectIds || []);

    // Use the account resolved under the model phone lock, including concurrent registration.
    const savedAssigneeId = task.assignee_id;
    // Only the winning create establishes consent/push side effects.
    if (savedAssigneeId && !await ContactModel.getRelation(data.creatorId, savedAssigneeId)) {
      await ContactModel.setRelation(data.creatorId, savedAssigneeId, 'pending');
    }

    // Notify assignee if registered
    if (savedAssigneeId) {
      const creator = await UserModel.findById(data.creatorId);
      const senderInitials = creator?.name
        ? creator.name.split(' ').map((n: string) => n[0]).join('').slice(0, 2).toUpperCase()
        : 'CO';
      const formattedPriority = data.priority
        ? data.priority.charAt(0).toUpperCase() + data.priority.slice(1).toLowerCase()
        : 'Medium';

      await FcmService.notifyNewTask({
        receiverId: savedAssigneeId,
        taskId,
        title: 'New Reminder',
        note: null,
        senderName: creator?.name || 'A contact',
        senderPhone: creator?.phone_number || '',
        senderInitials,
        assigneeName: data.assigneeName || task.assignee_name || assigneeUser?.name || null,
        assigneePhone: normalizedAssigneePhone,
        priority: formattedPriority,
        dueAt: dueAtDate,
        dueDateText: data.dueDateText || null,
        remindBefore: data.remindBefore || ['15 min', '5 min'],
        repeatPattern: data.repeatPattern || 'none',
        attachmentName: null,
        audioNoteDuration: null,
      });
    }

    return {
      task,
      isAssigneeRegistered: Boolean(savedAssigneeId),
    };
  }

  /**
   * Fetch user tasks with segmented control & filter chips
   */
  static async getUserTasks(params: {
    userId: number;
    userPhone: string;
    segment: 'assigned' | 'created';
    filter?: 'all' | 'upcoming' | 'pending' | 'completed';
    limit?: number;
    offset?: number;
  }): Promise<TaskRow[]> {
    return TaskModel.findUserTasks(params);
  }

  /**
   * Get single task with full threaded comments
   */
  static async getTaskDetails(
    taskId: string,
    userId: number,
    options?: { limit?: number; offset?: number }
  ): Promise<{ task: TaskRow; comments: any[] }> {
    const task = await TaskModel.findById(taskId);
    if (!task) {
      throw new Error('Task not found');
    }

    // Permission check
    const user = await UserModel.findById(userId);
    const normalizedUserPhone = user ? normalizePhoneNumber(user.phone_number) : '';

    const isCreator = task.creator_id === userId;
    const isAssignee = task.assignee_id === userId || task.assignee_phone === normalizedUserPhone;

    if (!isCreator && !isAssignee) {
      throw new Error('Unauthorized to view this task');
    }

    // Fetch comments with pagination
    const comments = await CommentModel.findByTaskId(
      taskId,
      options?.limit || 50,
      options?.offset || 0
    );

    return { task, comments };
  }

  static async deleteTask(taskId: string, userId: number, mediaObjectIds: string[] = []): Promise<void> {
    const task = await TaskModel.findById(taskId);
    if (!task) throw Object.assign(new Error('Task not found'), { statusCode: 404 });
    if (task.creator_id !== userId) {
      throw Object.assign(new Error('Only the task creator can delete this task'), { statusCode: 403 });
    }

    // The task payload is end-to-end encrypted, so the server uses opaque
    // references registered at creation time. Request IDs remain supported for
    // compatibility with clients that created media before this table existed.
    const registeredObjectIds = await TaskMediaModel.findObjectIds(taskId);
    const objectsToDelete = [...new Set([...registeredObjectIds, ...mediaObjectIds])];
    await Promise.all(objectsToDelete.map((objectId) => R2Service.delete(objectId)));
    await TaskModel.delete(taskId);
  }

  static async purgeExpiredTasks(retentionDays = 7): Promise<{ deleted: number; failed: number }> {
    const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);
    const taskIds = await TaskModel.findExpiredCompleted(cutoff);
    let deleted = 0;
    let failed = 0;

    for (const taskId of taskIds) {
      try {
        const objectIds = await TaskMediaModel.findObjectIds(taskId);
        await Promise.all(objectIds.map((objectId) => R2Service.delete(objectId)));
        await TaskModel.delete(taskId);
        deleted += 1;
      } catch (error: any) {
        failed += 1;
        console.warn(`[TaskCleanup] Could not purge ${taskId}: ${error.message}`);
      }
    }

    return { deleted, failed };
  }

  /**
   * Update task lifecycle status with automatic system audit messages
   */
  static async updateTaskStatus(params: {
    taskId: string;
    userId: number;
    newStatus: TaskStatus;
    systemMessageCiphertext?: string;
    systemMessageIv?: string;
  }): Promise<TaskRow> {
    const task = await TaskModel.findById(params.taskId);
    if (!task) {
      throw new Error('Task not found');
    }

    const user = await UserModel.findById(params.userId);
    const isCreator = task.creator_id === params.userId;
    const isAssignee = task.assignee_id === params.userId || task.assignee_phone === user?.phone_number;

    if (!isCreator && !isAssignee) {
      throw new Error('Unauthorized to modify this task');
    }

    // Validate state machine
    await TaskModel.updateStatus(params.taskId, params.newStatus);

    // If client supplied encrypted system message or default system log
    if (params.systemMessageCiphertext && params.systemMessageIv) {
      await CommentModel.create({
        id: `sys_${crypto.randomUUID()}`,
        taskId: params.taskId,
        senderId: params.userId,
        isSystem: true,
        messageType: 'system',
        encryptedContent: params.systemMessageCiphertext,
        contentIv: params.systemMessageIv,
      });
    }

    // Trigger push notification to other party
    const recipientId = isCreator ? task.assignee_id : task.creator_id;
    if (recipientId) {
      await FcmService.notifyTaskUpdate({
        receiverId: recipientId,
        taskId: params.taskId,
        title: 'Task Status Updated',
        body: `Task status changed to ${params.newStatus.replace(/_/g, ' ')}.`,
        newStatus: params.newStatus,
      });
    }

    const updated = await TaskModel.findById(params.taskId);
    return updated!;
  }

  /**
   * Update task fields (time, details) - Creator only
   */
  static async updateTaskFields(params: {
    taskId: string;
    userId: number;
    encryptedPayload?: string;
    payloadIv?: string;
    dueAt?: Date | string;
    priority?: TaskPriority;
    systemMessageCiphertext?: string;
    systemMessageIv?: string;
  }): Promise<TaskRow> {
    const task = await TaskModel.findById(params.taskId);
    if (!task) {
      throw new Error('Task not found');
    }

    if (task.creator_id !== params.userId) {
      throw new Error('Only the creator can edit task details');
    }

    const dueAtDate = params.dueAt ? new Date(params.dueAt) : undefined;

    await TaskModel.updateFields(params.taskId, {
      encryptedPayload: params.encryptedPayload,
      payloadIv: params.payloadIv,
      dueAt: dueAtDate,
      priority: params.priority,
    });

    // Record system message in chat thread
    if (params.systemMessageCiphertext && params.systemMessageIv) {
      await CommentModel.create({
        id: `sys_${crypto.randomUUID()}`,
        taskId: params.taskId,
        senderId: params.userId,
        isSystem: true,
        messageType: 'system',
        encryptedContent: params.systemMessageCiphertext,
        contentIv: params.systemMessageIv,
      });
    }

    // Time/date edits re-trigger push notification
    if (dueAtDate && task.assignee_id) {
      await FcmService.notifyTaskUpdate({
        receiverId: task.assignee_id,
        taskId: params.taskId,
        title: 'Reminder Time Changed',
        body: 'The creator updated the scheduled reminder time.',
        newDueAt: dueAtDate.toISOString(),
      });
    }

    const updated = await TaskModel.findById(params.taskId);
    return updated!;
  }

  private static async requireAssignee(taskId: string, userId: number): Promise<TaskRow> {
    const task = await TaskModel.findById(taskId);
    if (!task) throw Object.assign(new Error('Task not found'), { statusCode: 404 });
    const user = task.assignee_id === userId ? null : await UserModel.findById(userId);
    if (task.assignee_id !== userId && (!user || task.assignee_phone !== normalizePhoneNumber(user.phone_number))) {
      throw Object.assign(new Error('Only the assignee can acknowledge task delivery'), { statusCode: 403 });
    }
    return task;
  }

  /**
   * Mark task as delivered on receiver's phone (single tick -> double tick)
   */
  static async ackTaskDelivered(taskId: string, userId: number): Promise<void> {
    const task = await this.requireAssignee(taskId, userId);
    if (!await TaskModel.updateReadState(taskId, 'delivered')) return;

    // Notify the assigner via silent push so their task card updates to 2 ticks (delivered)
    if (task.creator_id && task.creator_id !== userId) {
      await FcmService.notifyTaskTickUpdate({
        receiverId: task.creator_id,
        taskId,
        readState: 'delivered',
      });
    }
  }

  /**
   * Mark task as notified on receiver's phone at due time (double tick -> triple tick)
   */
  static async ackTaskNotified(taskId: string, userId: number): Promise<void> {
    const task = await this.requireAssignee(taskId, userId);
    if (!await TaskModel.updateReadState(taskId, 'notified')) return;

    // Notify the assigner via silent push so their task card updates to 3 ticks (notified)
    if (task.creator_id && task.creator_id !== userId) {
      await FcmService.notifyTaskTickUpdate({
        receiverId: task.creator_id,
        taskId,
        readState: 'notified',
      });
    }
  }

  /**
   * Mark task and its comments as opened (read-state handshake)
   */
  static async markTaskRead(taskId: string, userId: number): Promise<void> {
    const task = await TaskModel.findById(taskId);
    if (!task) throw Object.assign(new Error('Task not found'), { statusCode: 404 });
    const user = await UserModel.findById(userId);
    const isAssignee = task.assignee_id === userId || Boolean(user && task.assignee_phone === normalizePhoneNumber(user.phone_number));
    if (task.creator_id !== userId && !isAssignee) {
      throw Object.assign(new Error('Unauthorized to read this task'), { statusCode: 403 });
    }
    // Creators may open replies without falsely marking their own task read by its assignee.
    await CommentModel.markOpened(taskId, userId);
    if (isAssignee && await TaskModel.updateReadState(taskId, 'opened') && task.creator_id !== userId) {
      await FcmService.notifyTaskTickUpdate({ receiverId: task.creator_id, taskId, readState: 'opened' });
    }
  }
}
