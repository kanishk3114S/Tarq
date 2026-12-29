/**
 * Names on the left, numbers on the right. Four short columns fit a small phone; anything wider moves in its own box.
 * @param {{caption: string, columns: string[], rows: {key: string, name: string, note?: string, values: (string | number)[]}[]}} props
 */
export const Table = ({ caption, columns, rows }) => (
  <div
    role="group"
    aria-label={caption}
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scrolling box must be reachable by keyboard
    tabIndex={0}
    className="panel rim overflow-x-auto px-4 py-3 sm:px-6"
  >
    <table className="w-full border-collapse text-left">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr className="border-b border-line-strong">
          {columns.map((name, index) => (
            <th
              key={name}
              scope="col"
              className={`py-3 text-14 font-medium text-muted ${index ? 'pl-3 text-right' : ''}`}
            >
              {name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map(({ key, name, note, values }) => (
          <tr key={key} className="border-b border-hairline last:border-0">
            <th scope="row" className="py-3 text-14 font-normal sm:text-16">
              {name}
              {note && <span className="block text-12 text-muted">{note}</span>}
            </th>
            {values.map((value, index) => (
              <td key={columns[index + 1]} className="tabular py-3 pl-3 text-right text-14 whitespace-nowrap">
                {value}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);
