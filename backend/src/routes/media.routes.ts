import type { FastifyPluginAsync } from 'fastify';
import { MediaController } from '../controllers/media.controller.js';
import { requireUserAuth } from '../middlewares/jwtAuth.middleware.js';

const mediaRoutes: FastifyPluginAsync = async (fastify) => {
  // All media routes require JWT user authentication
  fastify.addHook('preHandler', requireUserAuth);

  // Clients encrypt media locally, then upload directly to the private R2 bucket.
  fastify.post('/upload-url', MediaController.createUploadUrl);
  fastify.get('/:objectId/download-url', MediaController.createDownloadUrl);
  fastify.delete('/:objectId', MediaController.deleteMedia);
};

export default mediaRoutes;
