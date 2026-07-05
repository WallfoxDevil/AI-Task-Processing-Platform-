const { createClient } = require('redis');

const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';
const QUEUE_NAME = process.env.TASK_QUEUE_NAME || 'ai_task_queue';

const redisClient = createClient({ url: REDIS_URL });

redisClient.on('error', (err) => console.error('[redis] client error:', err.message));
redisClient.on('connect', () => console.log(`[redis] connected -> ${REDIS_URL}`));
redisClient.on('reconnecting', () => console.warn('[redis] reconnecting...'));

let isConnected = false;

async function connectRedis() {
  if (isConnected) return;
  await redisClient.connect();
  isConnected = true;
}

/**
 * Push a task id onto the processing queue (Redis List used as a FIFO queue).
 * The worker uses BRPOP so this acts as a simple, durable job queue.
 */
async function enqueueTask(taskId) {
  await connectRedis();
  await redisClient.lPush(QUEUE_NAME, taskId);
}

async function getQueueLength() {
  await connectRedis();
  return redisClient.lLen(QUEUE_NAME);
}

module.exports = { redisClient, connectRedis, enqueueTask, getQueueLength, QUEUE_NAME };
