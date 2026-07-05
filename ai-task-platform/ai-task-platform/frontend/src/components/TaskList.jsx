import { Link } from 'react-router-dom';

const badgeClass = {
  PENDING: 'badge badge-pending',
  RUNNING: 'badge badge-running',
  SUCCESS: 'badge badge-success',
  FAILED: 'badge badge-failed',
};

export default function TaskList({ tasks }) {
  if (!tasks?.length) {
    return <p style={{ color: 'var(--muted)' }}>No tasks yet. Create one above.</p>;
  }

  return (
    <div className="card">
      <h2>Your Tasks</h2>
      {tasks.map((task) => (
        <div
          key={task._id}
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            padding: '0.6rem 0',
            borderBottom: '1px solid #334155',
          }}
        >
          <div>
            <Link to={`/tasks/${task._id}`}>{task.title}</Link>
            <div style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>{task.operation}</div>
          </div>
          <span className={badgeClass[task.status] || 'badge'}>{task.status}</span>
        </div>
      ))}
    </div>
  );
}
