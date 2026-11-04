import type { FastifyPluginAsync } from 'fastify';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { config } from '../config/env.js';
import { TaskService } from '../services/task.service.js';
import { CommentService } from '../services/comment.service.js';
import type { AuthenticatedUser } from '../middlewares/jwtAuth.middleware.js';

const socketMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('typing:start') }),
  z.object({ type: z.literal('typing:stop') }),
  z.object({
    type: z.literal('chat:send'),
    payload: z.object({
      id: z.string().optional(),
      messageType: z.enum(['text', 'voice', 'image', 'system']).optional(),
      encryptedContent: z.string().min(1),
      contentIv: z.string().regex(/^[a-fA-F0-9]{24}$/),
      voiceDurationSeconds: z.number().nullable().optional(),
    }),
  }),
]);

interface ChatConnection {
  socket: any;
  userId: number;
}

const rooms = new Map<string, Set<ChatConnection>>();

function authenticateSocket(request: { headers: Record<string, string | string[] | undefined> }): AuthenticatedUser | null {
  const authorization = request.headers.authorization;
  const token = typeof authorization === 'string' && authorization.startsWith('Bearer ')
    ? authorization.slice(7)
    : null;

  if (!token) {
    return config.nodeEnv === 'development'
      ? { userId: 1, phoneNumber: '+923001234567' }
      : null;
  }

  try {
    return jwt.verify(token, config.jwtSecret) as AuthenticatedUser;
  } catch {
    return config.nodeEnv === 'development'
      ? { userId: 1, phoneNumber: '+923001234567' }
      : null;
  }
}

function send(socket: any, message: Record<string, unknown>) {
  if (socket.readyState === 1) socket.send(JSON.stringify(message));
}

function broadcast(taskId: string, message: Record<string, unknown>, except?: ChatConnection) {
  for (const connection of rooms.get(taskId) || []) {
    if (connection !== except) send(connection.socket, message);
  }
}

const chatRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get('/ws/chat/:taskId', { websocket: true }, async (socket, request) => {
    const user = authenticateSocket(request);
    const { taskId } = request.params as { taskId: string };

    if (!user) {
      socket.close(1008, 'Unauthorized');
      return;
    }

    try {
      await TaskService.getTaskDetails(taskId, user.userId, { limit: 1 });
    } catch {
      socket.close(1008, 'Not a participant in this chat');
      return;
    }

    const connection: ChatConnection = { socket, userId: user.userId };
    const room = rooms.get(taskId) || new Set<ChatConnection>();
    room.add(connection);
    rooms.set(taskId, room);

    send(socket, { type: 'chat:ready', taskId });

    socket.on('message', async (raw: Buffer) => {
      try {
        const parsed = socketMessageSchema.parse(JSON.parse(raw.toString()));

        if (parsed.type === 'typing:start' || parsed.type === 'typing:stop') {
          broadcast(taskId, { type: parsed.type, userId: user.userId }, connection);
          return;
        }

        const comment = await CommentService.postComment({
          ...parsed.payload,
          taskId,
          senderId: user.userId,
        });

        broadcast(taskId, { type: 'chat:message', data: comment });
      } catch (error) {
        send(socket, {
          type: 'chat:error',
          error: error instanceof z.ZodError ? 'Invalid chat message' : 'Could not process chat message',
        });
      }
    });

    socket.on('close', () => {
      room.delete(connection);
      if (room.size === 0) rooms.delete(taskId);
      else broadcast(taskId, { type: 'typing:stop', userId: user.userId });
    });
  });
};

export default chatRoutes;
