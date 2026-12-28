import { Ambient } from '../../components/ui/InteractiveSurface.jsx';

/** The reading layout shared by the information pages: one column of text under a large title. */
export function InfoPage({ title, intro, children }) {
  return (
    <article className="page-x py-12 md:py-24">
      <Ambient />
      <h1 className="display text-hero">{title}</h1>
      {intro && <p className="mt-4 max-w-measure text-18 text-muted">{intro}</p>}
      {children}
    </article>
  );
}

/** Heading on the left and content on the right, once there is room. */
export function InfoSection({ id, title, children }) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className="mt-12 grid scroll-mt-16 gap-x-12 gap-y-4 border-t border-hairline pt-10 md:grid-cols-[18rem_1fr]"
    >
      <h2 id={`${id}-title`} className="display text-24 md:sticky md:top-24 md:self-start">
        {title}
      </h2>
      <div className="min-w-0 text-16">{children}</div>
    </section>
  );
}

export const Text = ({ children }) => <p className="max-w-measure not-first:mt-4">{children}</p>;

export const List = ({ items, ordered = false }) => {
  const Tag = ordered ? 'ol' : 'ul';
  return (
    <Tag
      className={`flex max-w-measure flex-col gap-3 pl-6 marker:text-muted ${ordered ? 'list-decimal' : 'list-disc'}`}
    >
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </Tag>
  );
};

/** A real table that scrolls inside its own box when it does not fit. */
export function InfoTable({ caption, columns, children }) {
  return (
    <div className="panel rim">
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scrolling box must be reachable by keyboard */}
      <div role="group" aria-label={caption} tabIndex={0} className="overflow-x-auto rounded-panel px-5 py-2 sm:px-6">
        <table className="w-full border-collapse text-left text-16">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              {columns.map((column) => (
                <th
                  key={column}
                  scope="col"
                  className="border-b border-hairline py-3 pr-4 align-bottom text-14 font-normal text-muted"
                >
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>{children}</tbody>
        </table>
      </div>
    </div>
  );
}
