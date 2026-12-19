import type { FastifyPluginAsync } from 'fastify';
import { WhatsAppController } from '../controllers/whatsapp.controller.js';
import { requireAdminAuth } from '../middlewares/auth.middleware.js';

const whatsappRoutes: FastifyPluginAsync = async (fastify) => {
  // All WhatsApp gateway management routes require admin API key
  fastify.addHook('preHandler', requireAdminAuth);

  fastify.get('/status', WhatsAppController.getStatus);
  fastify.post('/connect-code', WhatsAppController.connectWithCode);
  fastify.post('/send-test', WhatsAppController.sendTest);
  fastify.post('/disconnect', WhatsAppController.disconnect);
};

export default whatsappRoutes;
