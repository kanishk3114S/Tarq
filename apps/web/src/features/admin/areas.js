const EDITOR = ['topics', 'daily'];
const ADMIN = [...EDITOR, 'users', 'reviews', 'jobs', 'spend', 'switches', 'evaluator'];

/** What each role finds behind the code (PRD 26). The server decides about every request. @param {string} role */
export const areasFor = (role) => (role === 'admin' ? ADMIN : role === 'content_editor' ? EDITOR : []);
