const mongoose = require('mongoose');

const OPERATIONS = ['UPPERCASE', 'LOWERCASE', 'REVERSE_STRING', 'WORD_COUNT'];
const STATUSES = ['PENDING', 'RUNNING', 'SUCCESS', 'FAILED'];

const logEntrySchema = new mongoose.Schema(
  {
    timestamp: { type: Date, default: Date.now },
    message: { type: String, required: true },
  },
  { _id: false }
);

const taskSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    inputText: { type: String, required: true },
    operation: { type: String, required: true, enum: OPERATIONS },
    status: { type: String, required: true, enum: STATUSES, default: 'PENDING' },
    result: { type: String, default: null },
    error: { type: String, default: null },
    logs: { type: [logEntrySchema], default: [] },
    startedAt: { type: Date, default: null },
    finishedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

// Indexing strategy:
// 1. Compound index (user, createdAt desc) -> fast "my tasks, newest first" dashboard queries.
taskSchema.index({ user: 1, createdAt: -1 });
// 2. Compound index (status, createdAt) -> fast worker/monitoring queries & stuck-task sweeps.
taskSchema.index({ status: 1, createdAt: -1 });
// 3. TTL-friendly field could be added later for auto-archival of old finished tasks.

taskSchema.methods.addLog = function addLog(message) {
  this.logs.push({ message, timestamp: new Date() });
};

module.exports = mongoose.model('Task', taskSchema);
module.exports.OPERATIONS = OPERATIONS;
module.exports.STATUSES = STATUSES;
