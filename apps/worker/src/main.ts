import { PrismaClient } from '@prisma/client';
import IORedis from 'ioredis';
import { startAgentStreamServer } from './agent-stream';
import { createCallWorker } from './call-worker';
import { validateWorkerEnvironment } from './config-validation';

try {
  validateWorkerEnvironment();
} catch (error) {
  console.error(JSON.stringify({
    event: 'worker_configuration_invalid',
    message: error instanceof Error ? error.message : 'unknown error',
  }));
  throw error;
}

const redisUrl = process.env.REDIS_URL;
if (!redisUrl) throw new Error('REDIS_URL is not configured');
const connection = new IORedis(redisUrl, {
  lazyConnect: true,
  maxRetriesPerRequest: null,
  retryStrategy: (attempt) => attempt > 2 ? null : Math.min(attempt * 500, 1000),
});

const prisma = new PrismaClient();
connection.on('error', (error) => {
  console.error(JSON.stringify({
    event: 'redis_connection_error',
    message: error.message,
  }));
});

async function start() {
  try {
    await connection.connect();
    await connection.ping();
  } catch (error) {
    console.error(JSON.stringify({
      event: 'redis_startup_failed',
      message: error instanceof Error ? error.message : 'unknown error',
      hint: 'Set REDIS_URL to a reachable managed Redis URL on Render.',
    }));
    connection.disconnect();
    await prisma.$disconnect();
    throw error;
  }

  const worker = createCallWorker(connection, prisma);
  const agentStream = startAgentStreamServer(connection, prisma);

  worker.on('failed', (job, error) => {
    console.error(JSON.stringify({
      event: 'worker_job_failed',
      jobId: job?.id,
      error: error.message,
    }));
  });

  worker.on('ready', () => {
    console.log(JSON.stringify({ event: 'worker_ready', queue: 'campaign-processing' }));
  });

  async function shutdown() {
    await worker.close();
    for (const client of agentStream.clients) {
      client.close(1001, 'Server shutting down');
    }
    await new Promise<void>((resolve, reject) => {
      agentStream.close((error) => error ? reject(error) : resolve());
    });
    await prisma.$disconnect();
    await connection.quit();
  }

  process.on('SIGTERM', () => void shutdown());
  process.on('SIGINT', () => void shutdown());
}

void start().catch((error: unknown) => {
  console.error(JSON.stringify({
    event: 'worker_startup_failed',
    message: error instanceof Error ? error.message : 'unknown error',
  }));
  process.exitCode = 1;
});
