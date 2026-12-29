import { useQueryClient } from '@tanstack/react-query';
import { useSession } from '../../app/session-context.js';
import { useToast } from '../../components/ui/Toast.jsx';

/**
 * Send a change, put the answer where the screen reads it, and say that it worked. A failure is thrown, so the dialog
 * that asked can show it.
 * @param {unknown[]} key The query that the answer replaces.
 */
export function useChange(key) {
  const { session } = useSession();
  const queries = useQueryClient();
  const toast = useToast();
  /** @param {string} method @param {string} path @param {object} body @param {string} said */
  return async (method, path, body, said) => {
    const { data } = await session.request(path, { method, body });
    queries.setQueryData(key, data);
    toast({ tone: 'good', title: said });
    return data;
  };
}
