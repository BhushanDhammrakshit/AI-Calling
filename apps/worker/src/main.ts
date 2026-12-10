import { Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';

const connection = new IORedis(process.env.REDIS_URL ?? 'redis://localhost:6379', {
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
});

const campaignQueue = new Queue('campaign-processing', { connection });
const worker = new Worker(
  'campaign-processing',
  async (job) => {
    // Tenant and campaign execution will be implemented in the calling phase.
    if (typeof job.data.tenantId !== 'string') {
      throw new Error('Campaign jobs require tenantId');
    }
  },
  {
    connection,
    concurrency: Number(process.env.WORKER_CONCURRENT_JOBS ?? 5),
  },
);

worker.on('failed', (job, error) => {
  console.error(
    JSON.stringify({
      event: 'worker_job_failed',
      jobId: job?.id,
      tenantId: job?.data?.tenantId,
      error: error.message,
    }),
  );
});

worker.on('ready', () => {
  console.log(JSON.stringify({ event: 'worker_ready', queue: campaignQueue.name }));
});

process.on('SIGTERM', async () => {
  await worker.close();
  await campaignQueue.close();
  await connection.quit();
  process.exit(0);
});
