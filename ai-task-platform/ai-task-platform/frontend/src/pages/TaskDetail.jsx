import { useEffect, useState, useCallback } from 'react';
import { useParams, Link } from 'react-router-dom';
import api from '../api/axios';

const badgeClass = {
  PENDING: 'badge badge-pending',
  RUNNING: 'badge badge-running',
  SUCCESS: 'badge badge-success',
  FAILED: 'badge badge-failed',
};

export default function TaskDetail() {
  const { id } = useParams();
  const [task, setTask] = useState(null);
  const [error, setError] = useState('');

  const fetchTask = useCallback(async () => {
    try {
      const { data } = await api.get(`/tasks/${id}`);
      setTask(data.task);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load task');
    }
  }, [id]);

  useEffect(() => {
    fetchTask();
    const interval = setInterval(() => {
      // Stop polling once task reaches a terminal state.
      if (task && ['SUCCESS', 'FAILED'].includes(task.status)) return;
      fetchTask();
    }, 2000);
    return () => clearInterval(interval);
  }, [fetchTask, task]);

  if (error) return <div className="container"><p className="error-text">{error}</p></div>;
  if (!task) return <div className="container"><p>Loading...</p></div>;

  return (
    <div className="container">
      <Link to="/">&larr; Back to dashboard</Link>
      <div className="card" style={{ marginTop: '1rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <h2>{task.title}</h2>
          <span className={badgeClass[task.status]}>{task.status}</span>
        </div>
        <p><strong>Operation:</strong> {task.operation}</p>
        <p><strong>Input:</strong> {task.inputText}</p>
        {task.result && <p><strong>Result:</strong> {task.result}</p>}
        {task.error && <p className="error-text"><strong>Error:</strong> {task.error}</p>}
      </div>

      <div className="card">
        <h3>Execution Logs</h3>
        {task.logs?.length ? (
          <ul>
            {task.logs.map((logEntry, i) => (
              <li key={i} style={{ marginBottom: '0.3rem' }}>
                <span style={{ color: 'var(--muted)' }}>{new Date(logEntry.timestamp).toLocaleTimeString()}</span>{' '}
                — {logEntry.message}
              </li>
            ))}
          </ul>
        ) : (
          <p style={{ color: 'var(--muted)' }}>No logs yet.</p>
        )}
      </div>
    </div>
  );
}
