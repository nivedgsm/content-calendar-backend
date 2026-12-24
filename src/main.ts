import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import type { Request } from 'express';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.setGlobalPrefix('api');
  const allowedOrigins = new Set([
    ...(process.env.WEB_ORIGIN || 'http://localhost:3000').split(',').map(origin => origin.trim()).filter(Boolean),
    'http://localhost:3000',
    'https://content-calendar-frontend-six.vercel.app',
    'https://fluffy-gray-squid-56.hostingersite.com',
  ]);
  const leadOrigins = new Set(['https://globalstudiomedia.com', 'https://www.globalstudiomedia.com']);
  app.enableCors((request: Request, callback) => {
    const isLeadSubmission = (request.method === 'POST' || request.method === 'OPTIONS')
      && /^\/api\/public\/leads\/[^/]+\/?$/.test(request.path);
    const origin = request.get('Origin');
    const allowCredentials = !origin || allowedOrigins.has(origin);
    callback(null, {
      origin: allowCredentials || (isLeadSubmission && !!origin && leadOrigins.has(origin)),
      credentials: allowCredentials,
    });
  });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  await app.listen(process.env.PORT || 4000);
}

bootstrap();
