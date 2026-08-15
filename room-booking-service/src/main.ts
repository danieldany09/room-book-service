import { NestFactory } from '@nestjs/core';

import { AppModule } from './app.module';
import { appPort } from './config/app.config';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  const port = appPort();
  await app.listen(port);
  console.log(`room-booking-service listening on http://localhost:${port}`);
}

bootstrap();
