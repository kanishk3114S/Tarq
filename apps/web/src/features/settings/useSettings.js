import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from '../../app/session-context.js';
import { useToast } from '../../components/ui/Toast.jsx';
import { errorText } from '../../lib/errors.js';
import { saveLook } from '../../lib/look.js';
import messages from '../../messages/app.en.json';

const KEY = ['settings'];

/** One group of settings with some values replaced. */
const merge = (settings, { confirm_deletes: _confirmed, ...changes }) =>
  Object.entries(changes).reduce(
    (all, [group, values]) => ({ ...all, [group]: { ...all[group], ...values } }),
    settings,
  );

/** The values these changes replaced, to put back exactly those and nothing else. */
const before = (settings, { confirm_deletes: _confirmed, ...changes }) =>
  Object.fromEntries(
    Object.entries(changes).map(([group, values]) => [
      group,
      Object.fromEntries(Object.keys(values).map((name) => [name, settings[group][name]])),
    ]),
  );

/** The settings of this account. */
export function useSettings() {
  const { session } = useSession();
  return useQuery({
    queryKey: KEY,
    queryFn: async ({ signal }) => {
      const { data } = await session.request('/users/me/settings', { signal });
      saveLook(data.accessibility);
      return data;
    },
  });
}

/**
 * Change settings. The new value shows at once and the old one comes back when saving fails (SET-01). Changes are sent
 * one after the other, so the last one always wins.
 */
export function useChangeSettings() {
  const { session } = useSession();
  const queries = useQueryClient();
  const toast = useToast();
  const show = (changes) => {
    const next = merge(queries.getQueryData(KEY), changes);
    queries.setQueryData(KEY, next);
    if (changes.accessibility) saveLook(next.accessibility);
  };
  const { mutate, isPending, isSuccess } = useMutation({
    mutationFn: async ({ changes }) =>
      (await session.request('/users/me/settings', { method: 'PATCH', body: changes })).data,
    scope: { id: 'settings' },
    onMutate: () => queries.cancelQueries({ queryKey: KEY }),
    onError: (error, { old }) => {
      show(old);
      // This one is a question, not a failure. The page asks it.
      if (/** @type {any} */ (error).code !== 'CONSENT_REQUIRED')
        toast({ tone: 'bad', title: messages.settings.failed, text: errorText(error) });
    },
  });
  return {
    isPending,
    /** For the sign next to the controls. */
    state: /** @type {'' | 'saving' | 'saved'} */ (isPending ? 'saving' : isSuccess ? 'saved' : ''),
    /** @param {Record<string, any>} changes @param {{onSuccess?: () => void, onError?: (error: any) => void}} [then] */
    mutate(changes, then) {
      const old = before(queries.getQueryData(KEY), changes);
      show(changes);
      mutate({ changes, old }, then);
    },
  };
}
