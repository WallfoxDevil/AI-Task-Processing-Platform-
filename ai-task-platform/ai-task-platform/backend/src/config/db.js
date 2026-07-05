const mongoose = require('mongoose');

const connectDB = async () => {
  const uri = process.env.MONGO_URI || 'mongodb://localhost:27017/ai_task_platform';

  mongoose.set('strictQuery', true);

  const connectWithRetry = async (retries = 10, delayMs = 3000) => {
    try {
      await mongoose.connect(uri, {
        maxPoolSize: 20,
        serverSelectionTimeoutMS: 5000,
      });
      console.log(`[mongo] connected -> ${uri}`);
    } catch (err) {
      if (retries === 0) {
        console.error('[mongo] connection failed permanently:', err.message);
        process.exit(1);
      }
      console.warn(`[mongo] connection failed, retrying in ${delayMs}ms... (${retries} left)`);
      setTimeout(() => connectWithRetry(retries - 1, delayMs), delayMs);
    }
  };

  await connectWithRetry();

  mongoose.connection.on('disconnected', () => {
    console.warn('[mongo] disconnected');
  });
};

module.exports = connectDB;
