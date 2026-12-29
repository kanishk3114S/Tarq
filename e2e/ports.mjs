import { fileURLToPath } from 'node:url';

export const WEB_PORT = 5273;
export const API_PORT = 4100;
export const AI_PORT = 8100;
export const MAIL_PORT = 8125;
export const CONTROL_PORT = 8126;
export const STORAGE_PORT = 8127;
export const WEB_ORIGIN = `http://localhost:${WEB_PORT}`;
export const API_ORIGIN = `http://localhost:${API_PORT}`;
export const STORAGE_ORIGIN = `http://127.0.0.1:${STORAGE_PORT}`;
export const PID_FILE = fileURLToPath(new URL('./test-results.pids.json', import.meta.url));
/** Pages for signing in that need nothing from a page before them. */
export const AUTH_PATHS = ['/register', '/login', '/forgot-password'];
export const PUBLIC_PATHS = ['/', '/how-scoring-works', '/about', '/privacy', '/terms'];
