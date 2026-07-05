const Task = require('../models/Task');
const { OPERATIONS } = require('../models/Task');
const { enqueueTask } = require('../queue/redisClient');

async function createTask(req, res, next) {
  try {
    const { title, inputText, operation } = req.body;

    if (!title || !inputText || !operation) {
      return res.status(400).json({ message: 'title, inputText and operation are required' });
    }
    if (!OPERATIONS.includes(operation)) {
      return res.status(400).json({ message: `operation must be one of: ${OPERATIONS.join(', ')}` });
    }

    const task = await Task.create({
      user: req.user.id,
      title,
      inputText,
      operation,
      status: 'PENDING',
      logs: [{ message: 'Task created and queued', timestamp: new Date() }],
    });

    // Push task id to Redis queue for the Python worker to consume.
    await enqueueTask(task._id.toString());

    return res.status(201).json({ task });
  } catch (err) {
    return next(err);
  }
}

async function listTasks(req, res, next) {
  try {
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(parseInt(req.query.limit, 10) || 20, 100);
    const skip = (page - 1) * limit;

    const filter = { user: req.user.id };
    if (req.query.status) filter.status = req.query.status;

    const [tasks, total] = await Promise.all([
      Task.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
      Task.countDocuments(filter),
    ]);

    return res.json({ tasks, page, limit, total, totalPages: Math.ceil(total / limit) });
  } catch (err) {
    return next(err);
  }
}

async function getTask(req, res, next) {
  try {
    const task = await Task.findOne({ _id: req.params.id, user: req.user.id });
    if (!task) return res.status(404).json({ message: 'Task not found' });
    return res.json({ task });
  } catch (err) {
    return next(err);
  }
}

module.exports = { createTask, listTasks, getTask };
