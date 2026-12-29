import { useEffect, useRef } from 'react';
import { NavLink } from 'react-router';
import { useSession } from '../../app/session-context.js';
import { cx } from '../../lib/cx.js';
import copy from '../../messages/admin.en.json';
import { AdminGate } from './StepUp.jsx';
import { areasFor } from './areas.js';

const LINK =
  'motion-press inline-flex min-h-touch items-center whitespace-nowrap rounded-full px-4 text-14 font-medium text-muted hover:text-text aria-[current=page]:bg-text aria-[current=page]:text-canvas';

/** One row of glass. On a phone it moves sideways, and the open area is always in view. */
function Areas({ role }) {
  const row = useRef(/** @type {HTMLUListElement | null} */ (null));
  useEffect(() => {
    const open = row.current?.querySelector('[aria-current="page"]');
    if (row.current && open instanceof HTMLElement) {
      row.current.scrollLeft = open.offsetLeft - (row.current.clientWidth - open.offsetWidth) / 2;
    }
  }, []);
  return (
    <nav aria-label={copy.areas.label} className="glass rim relative w-fit max-w-full overflow-hidden rounded-full p-1">
      {/* Only the names move, so the edge of the glass stays where it is. */}
      <ul ref={row} className="relative flex gap-1 overflow-x-auto overscroll-x-contain rounded-full">
        {areasFor(role).map((area) => (
          <li key={area}>
            <NavLink to={`/admin/${area}`} className={LINK}>
              {copy.areas[area]}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/**
 * The frame of every admin screen: the code first, then the areas, the name of this one, and its content.
 * @param {{area: string, title: string, text?: import('react').ReactNode, children: (access: any) => import('react').ReactNode, narrow?: boolean}} props
 */
export function AdminPage({ area, title, text, narrow = false, children }) {
  const { user } = useSession();
  return (
    <AdminGate area={area}>
      {(access) => (
        <div className="page-x py-6 md:py-8">
          <Areas role={user.role} />
          <h1 className="display mt-8 max-w-measure text-title">{title}</h1>
          {text && <p className="mt-2 max-w-measure text-16 text-muted">{text}</p>}
          <div className={cx('mt-6', narrow && 'max-w-measure')}>{children(access)}</div>
        </div>
      )}
    </AdminGate>
  );
}
