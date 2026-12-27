import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useSession } from './session-context.js';

/** Read something as this person. @param {unknown[]} key @param {string} path @param {Record<string, any>} [options] */
export function useRead(key, path, options) {
  const { session } = useSession();
  return useQuery({
    queryKey: key,
    queryFn: async ({ signal }) => (await session.request(path, { signal })).data,
    ...options,
  });
}

/** A list that comes in pages. @param {unknown[]} key @param {string} path @param {URLSearchParams} filters @param {string} name Where the items are in the answer. */
export function usePages(key, path, filters, name) {
  const { session } = useSession();
  const search = filters.toString();
  const query = useInfiniteQuery({
    queryKey: [...key, search],
    queryFn: async ({ signal, pageParam }) => {
      const asked = new URLSearchParams(search);
      if (pageParam) asked.set('cursor', pageParam);
      const { data, nextCursor } = await session.request(`${path}?${asked}`, { signal });
      return { items: data[name], nextCursor };
    },
    initialPageParam: '',
    getNextPageParam: ({ nextCursor }) => nextCursor,
    // The old list stays until the new one is there, so changing a filter does not make the page jump.
    placeholderData: keepPreviousData,
  });
  return { ...query, items: query.data?.pages.flatMap(({ items }) => items) };
}
