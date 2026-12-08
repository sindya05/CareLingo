/**
 * API base for all /api calls. Empty string on localhost (Vite dev proxy
 * forwards to the Express server); the Vercel backend URL in production.
 * Set via VITE_API_BASE at build time (no trailing slash).
 */
export const API_BASE = (import.meta.env.VITE_API_BASE || '').replace(/\/$/, '');

export function apiUrl(path) {
  return API_BASE + path;
}
