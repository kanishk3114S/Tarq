import { useQuery } from '@tanstack/react-query';
import { useSession } from '../../app/session-context.js';
import { Avatar } from '../../components/ui/display.jsx';

/** The bytes as an address the page can show, so nothing has to be given back later. */
const asDataUrl = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

/**
 * Somebody's own picture, or their initial. It is private, so it is fetched like any other data and never has a public
 * address. `alt` only where the picture is content, not next to the name.
 */
export function UserAvatar({ user, size = 64, alt = '', className = 'size-touch', textClass = 'text-18' }) {
  const { session } = useSession();
  const { data: url } = useQuery({
    queryKey: ['avatar', size],
    queryFn: async ({ signal }) =>
      asDataUrl((await session.request(`/users/me/avatar?size=${size}`, { as: 'blob', signal })).data),
    enabled: user.has_avatar,
    staleTime: Number.POSITIVE_INFINITY,
  });
  if (!user.has_avatar || !url) return <Avatar name={user.display_name} className={`${className} ${textClass}`} />;
  return <img src={url} alt={alt} className={`${className} shrink-0 rounded-full border-2 border-text object-cover`} />;
}
