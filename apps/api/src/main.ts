import { config } from 'dotenv';
import { existsSync } from 'fs';
import { resolve } from 'path';
import { createApp } from './create-app';
import { validateApiEnvironment } from './config-validation';

const envPath = [
  resolve(process.cwd(), '.env'),
  resolve(process.cwd(), '..', '..', '.env'),
].find(existsSync);

if (envPath) {
  config({ path: envPath });
}

async function bootstrap(): Promise<void> {
  validateApiEnvironment();
  const app = await createApp();
  await app.listen(Number(process.env.PORT ?? 3001));
}

void bootstrap();
