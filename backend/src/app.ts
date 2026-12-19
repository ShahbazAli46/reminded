import Fastify, { type FastifyInstance } from 'fastify';
import fastifyHelmet from '@fastify/helmet';
import fastifyCors from '@fastify/cors';
import fastifyMultipart from '@fastify/multipart';
import fastifyWebsocket from '@fastify/websocket';
import routes from './routes/index.js';
import { errorHandler } from './middlewares/errorHandler.js';
import { responseGatewayPlugin } from './middlewares/responseGateway.js';
import { config } from './config/env.js';
import chatRoutes from './routes/chat.routes.js';

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({
    logger: {
      level: config.nodeEnv === 'development' ? 'info' : 'warn',
    },
  });

  // Security and utility plugins
  await app.register(fastifyHelmet, {
    crossOriginResourcePolicy: false,
  });

  await app.register(fastifyCors, {
    origin: config.corsOrigin,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'x-admin-api-key', 'x-maintenance-bypass'],
  });

  await app.register(fastifyMultipart, {
    limits: {
      fileSize: 50 * 1024 * 1024, // 50MB
    },
  });

  await app.register(fastifyWebsocket);

  // Central Outgoing Response Gateway Plugin
  await app.register(responseGatewayPlugin);

  // Root info route
  app.get('/', async () => {
    return {
      message: 'Reminder++ API is running.',
      version: '1.0.0',
      endpoints: {
        health: '/api/health',
        appControl: '/api/v1/app-control',
      },
    };
  });

  // API Routes
  await app.register(routes, { prefix: '/api' });

  await app.register(chatRoutes);

  // 404 Not Found Handler
  app.setNotFoundHandler((request, reply) => {
    reply.code(404).send({
      success: false,
      error: `Not Found: ${request.method} ${request.url}`,
    });
  });

  // Global Error Handler
  app.setErrorHandler(errorHandler);

  return app;
}

export default buildApp;
