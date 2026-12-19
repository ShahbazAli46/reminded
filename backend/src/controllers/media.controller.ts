import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { TaskService } from '../services/task.service.js';
import { TaskMediaModel } from '../models/task-media.model.js';
import { R2Service } from '../services/r2.service.js';

const objectIdSchema = z.string().uuid();

const uploadUrlSchema = z.object({
  taskId: z.string().min(1).optional(),
  contentType: z.string().min(1).max(120).default('application/octet-stream'),
  size: z.number().int().positive().max(50 * 1024 * 1024),
});

const mediaQuerySchema = z.object({ taskId: z.string().min(1) });

export class MediaController {
  static async createUploadUrl(request: FastifyRequest, reply: FastifyReply): Promise<void> {
    try {
      const parsed = uploadUrlSchema.parse(request.body);
      // During task creation the task does not exist yet. Once a task exists,
      // require membership before issuing another upload URL.
      if (parsed.taskId) {
        await TaskService.getTaskDetails(parsed.taskId, request.user!.userId, { limit: 1 });
      }
      const upload = await R2Service.createPresignedUpload(parsed.contentType);
      reply.code(201).send({ success: true, data: upload });
    } catch (err: any) {
      if (err instanceof z.ZodError) {
        reply.code(400).send({ success: false, error: 'Validation failed', details: err.errors });
        return;
      }
      reply.code(err.statusCode || 400).send({ success: false, error: err.message || 'Could not create upload URL' });
    }
  }

  static async createDownloadUrl(request: FastifyRequest, reply: FastifyReply): Promise<void> {
    try {
      const objectId = objectIdSchema.parse((request.params as { objectId: string }).objectId);
      const { taskId } = mediaQuerySchema.parse(request.query);
      await TaskService.getTaskDetails(taskId, request.user!.userId, { limit: 1 });
      const ownsMedia = await TaskMediaModel.exists(taskId, objectId);
      if (!ownsMedia) {
        reply.code(404).send({ success: false, error: 'Media not found for this task' });
        return;
      }
      const download = await R2Service.createPresignedDownload(objectId);
      reply.send({ success: true, data: download });
    } catch (err: any) {
      if (err instanceof z.ZodError) {
        reply.code(400).send({ success: false, error: 'Invalid media or task identifier' });
        return;
      }
      reply.code(err.statusCode || 400).send({ success: false, error: err.message || 'Could not create download URL' });
    }
  }

  static async deleteMedia(request: FastifyRequest, reply: FastifyReply): Promise<void> {
    try {
      const objectId = objectIdSchema.parse((request.params as { objectId: string }).objectId);
      const { taskId } = mediaQuerySchema.parse(request.query);
      await TaskService.getTaskDetails(taskId, request.user!.userId, { limit: 1 });
      const ownsMedia = await TaskMediaModel.exists(taskId, objectId);
      if (!ownsMedia) {
        reply.code(404).send({ success: false, error: 'Media not found for this task' });
        return;
      }
      await R2Service.delete(objectId);
      reply.code(204).send();
    } catch (err: any) {
      if (err instanceof z.ZodError) {
        reply.code(400).send({ success: false, error: 'Invalid media or task identifier' });
        return;
      }
      reply.code(err.statusCode || 400).send({ success: false, error: err.message || 'Could not delete media' });
    }
  }
}
