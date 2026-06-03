import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { join } from 'path';
import { appTimeZone } from './common/time/app-time';
import { AppModule } from './app.module';
import { productUploadsDir } from './products/product-image.util';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  productUploadsDir();
  app.useStaticAssets(join(process.cwd(), 'uploads'), { prefix: '/uploads/' });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );

  /** Chromium trata localhost y 127.0.0.1 como orígenes distintos ante CORS. */
  const fromEnv =
    process.env.CORS_ORIGIN?.split(',').map((s) => s.trim()).filter(Boolean) ?? [];
  const origin =
    fromEnv.length > 0
      ? fromEnv.length === 1
        ? fromEnv[0]
        : fromEnv
      : ['http://localhost:5173', 'http://127.0.0.1:5173'];

  app.enableCors({
    origin,
    credentials: true,
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Branch-Id'],
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  });

  const config = new DocumentBuilder()
    .setTitle('POS API')
    .setDescription('Inventario, caja y promociones')
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('docs', app, document);

  const port = Number(process.env.PORT ?? 4000);
  await app.listen(port);
  // eslint-disable-next-line no-console
  console.log(`API ${port} | calendario: ${appTimeZone()} | /docs`);
}
bootstrap();
