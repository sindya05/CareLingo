/** Admin portal client — endpoints require the admin custom claim. */
import { apiUrl } from '../utils/apiBase';
import { auth } from '../firebase/config';

async function adminFetch(path, options = {}) {
  if (!auth?.currentUser) throw new Error('Not signed in.');
  const token = await auth.currentUser.getIdToken();
  const res = await fetch(apiUrl(path), {
    ...options,
    headers: { Authorization: `Bearer ${token}`, ...(options.headers || {}) },
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.code = data.code;
    throw err;
  }
  return res.json();
}

export const getAdminStats = () => adminFetch('/api/admin/stats');
export const getAdminDoctors = () => adminFetch('/api/admin/doctors');
export const updateAdminDoctor = (id, patch) => adminFetch(`/api/admin/doctors/${encodeURIComponent(id)}`, {
  method: 'PUT',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(patch),
});
export const adminCallNext = () => adminFetch('/api/admin/queue/call-next', { method: 'POST' });
export const adminSkipAbsent = () => adminFetch('/api/admin/queue/skip-absent', { method: 'POST' });
