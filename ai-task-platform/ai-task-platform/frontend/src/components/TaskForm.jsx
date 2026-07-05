import { useState } from 'react';
import api from '../api/axios';

const OPERATIONS = [
  { value: 'UPPERCASE', label: 'Uppercase' },
  { value: 'LOWERCASE', label: 'Lowercase' },
  { value: 'REVERSE_STRING', label: 'Reverse String' },
  { value: 'WORD_COUNT', label: 'Word Count' },
];

export default function TaskForm({ onCreated }) {
  const [title, setTitle] = useState('');
  const [inputText, setInputText] = useState('');
  const [operation, setOperation] = useState(OPERATIONS[0].value);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const { data } = await api.post('/tasks', { title, inputText, operation });
      setTitle('');
      setInputText('');
      onCreated?.(data.task);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to create task');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="card">
      <h2>New AI Task</h2>
      <form onSubmit={handleSubmit}>
        <input placeholder="Task title" value={title} onChange={(e) => setTitle(e.target.value)} required />
        <textarea placeholder="Input text" rows={4} value={inputText} onChange={(e) => setInputText(e.target.value)} required />
        <select value={operation} onChange={(e) => setOperation(e.target.value)}>
          {OPERATIONS.map((op) => (
            <option key={op.value} value={op.value}>{op.label}</option>
          ))}
        </select>
        {error && <p className="error-text">{error}</p>}
        <button type="submit" disabled={loading}>{loading ? 'Running...' : 'Run Task'}</button>
      </form>
    </div>
  );
}
