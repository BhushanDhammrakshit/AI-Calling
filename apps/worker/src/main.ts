import { PrismaClient } from '@prisma/client';
import IORedis from 'ioredis';
import { startAgentStreamServer } from './agent-stream';
import { createCallWorker } from './call-worker';

const connection = new IORedis(process.env.REDIS_URL ?? 'redis://localhost:6379', {
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
});

const prisma = new PrismaClient();
const worker = createCallWorker(connection, prisma);
const agentStream = startAgentStreamServer(connection, prisma);

worker.on('failed', (job, error) => {
  console.error(
    JSON.stringify({
      event: 'worker_job_failed',
      jobId: job?.id,
      error: error.message,
    }),
  );
});

worker.on('ready', () => {
  console.log(JSON.stringify({ event: 'worker_ready', queue: 'campaign-processing' }));
});

async function shutdown() {
  await worker.close();
  await new Promise<void>((resolve, reject) => {
    agentStream.close((error) => error ? reject(error) : resolve());
  });
  await prisma.$disconnect();
  await connection.quit();
}

process.on('SIGTERM', () => void shutdown());
process.on('SIGINT', () => void shutdown());
