import type { FastifyRequest, FastifyReply } from 'fastify';
import { SyncService } from '../services/sync.service.js';

export class SyncController {
  /** GET /api/v1/sync?cursor=0&limit=100; cursors are account scoped decimal strings. */
  static async getDeltaSync(request: FastifyRequest, reply: FastifyReply): Promise<void> {
    const query = request.query as Record<string, unknown>;
    if (query.since !== undefined) {
      reply.code(400).send({ success: false, error: 'Timestamp sync is no longer supported; initialize cursor sync from 0.' });
      return;
    }
    const data = await SyncService.getDelta({ userId: request.user!.userId, cursor: query.cursor, limit: query.limit });
    reply.code(200).send({ success: true, data });
  }
}
