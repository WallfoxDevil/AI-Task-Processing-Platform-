import { useCallback, useEffect, useState } from 'react';
import api from '../api/axios';
import TaskForm from '../components/TaskForm.jsx';
import TaskList from '../components/TaskList.jsx';
import { useAuth } from '../context/AuthContext.jsx';

export default function Dashboard() {
  const { user, logout } = useAuth();
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);

  const fetchTasks = useCallback(async () => {
    const { data } = await api.get('/tasks');
    setTasks(data.tasks);
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchTasks();
    // Poll every 3s so PENDING/RUNNING tasks update to SUCCESS/FAILED live.
    const interval = setInterval(fetchTasks, 3000);
    return () => clearInterval(interval);
  }, [fetchTasks]);

  return (
    <div className="container">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h1>AI Task Platform</h1>
        <div>
          <span style={{ marginRight: '1rem', color: 'var(--muted)' }}>{user?.name}</span>
          <button onClick={logout}>Log out</button>
        </div>
      </div>

      <TaskForm onCreated={(task) => setTasks((prev) => [task, ...prev])} />

      {loading ? <p>Loading tasks...</p> : <TaskList tasks={tasks} />}
    </div>
  );
}
