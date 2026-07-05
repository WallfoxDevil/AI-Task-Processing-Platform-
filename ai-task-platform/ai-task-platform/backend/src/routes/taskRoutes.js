const express = require('express');
const { createTask, listTasks, getTask } = require('../controllers/taskController');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

router.use(requireAuth);

router.post('/', createTask);
router.get('/', listTasks);
router.get('/:id', getTask);

module.exports = router;
