import type { FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { WhatsAppService } from '../services/whatsapp.service.js';

const connectCodeSchema = z.object({
  phoneNumber: z.string().min(7, 'Phone number is required'),
});

const sendTestSchema = z.object({
  phoneNumber: z.string().min(7, 'Phone number is required'),
  message: z.string().min(1, 'Message is required').max(1000),
});

export class WhatsAppController {
  /**
   * GET /v1/whatsapp/status
   */
  static async getStatus(_request: FastifyRequest, reply: FastifyReply) {
    return reply.send({
      success: true,
      data: WhatsAppService.getStatus(),
    });
  }

  /**
   * POST /v1/whatsapp/connect-code
   * Connects WhatsApp using a pairing code (no QR UI needed).
   */
  static async connectWithCode(request: FastifyRequest, reply: FastifyReply) {
    const parsed = connectCodeSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        success: false,
        error: parsed.error.issues[0]?.message || 'Invalid request body',
      });
    }

    try {
      const result = await WhatsAppService.connectWithPairingCode(parsed.data.phoneNumber);
      return reply.send({
        success: true,
        data: {
          ...result,
          message:
            result.status === 'ready'
              ? 'WhatsApp is already connected.'
              : 'Enter this pairing code in WhatsApp -> Linked Devices -> Link with phone number instead.',
        },
      });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Failed to generate pairing code';
      return reply.code(500).send({
        success: false,
        error: message,
      });
    }
  }

  /**
   * POST /v1/whatsapp/send-test
   */
  static async sendTest(request: FastifyRequest, reply: FastifyReply) {
    const parsed = sendTestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        success: false,
        error: parsed.error.issues[0]?.message || 'Invalid request body',
      });
    }

    try {
      const result = await WhatsAppService.sendMessage(parsed.data.phoneNumber, parsed.data.message);
      return reply.send({
        success: true,
        data: result,
      });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Failed to send WhatsApp message';
      return reply.code(503).send({
        success: false,
        error: message,
      });
    }
  }

  /**
   * POST /v1/whatsapp/disconnect
   */
  static async disconnect(_request: FastifyRequest, reply: FastifyReply) {
    await WhatsAppService.disconnect();
    return reply.send({
      success: true,
      data: WhatsAppService.getStatus(),
    });
  }
}
