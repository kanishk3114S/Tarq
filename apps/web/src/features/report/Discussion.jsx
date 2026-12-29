import { AgainstMark, ForMark } from '../../components/icons.jsx';
import { fill } from '../../lib/format.js';
import messages from '../../messages/room.en.json';
import { sideOf, speakerName } from '../room/speakers.js';
import { Part } from './Notes.jsx';

const { report: copy } = messages;

/** "How the discussion moved because of you" (PRD 11.1): the person's words, and the messages that answered them. */
export function Moved({ discussion, lang }) {
  return (
    <Part title={copy.moved}>
      <p className="text-16 text-muted">{discussion.moved.length ? copy.movedText : copy.movedNone}</p>
      <ol className="mt-2 divide-y divide-hairline">
        {discussion.moved.map(({ turn_id: id, text, responses }) => (
          <li key={id} className="py-4">
            <p lang={lang} className="border-l-2 border-text pl-4 text-16">
              “{text}”
            </p>
            <ul className="mt-3 flex flex-col gap-3 pl-6">
              {responses.map((response) => {
                const Mark = sideOf(response.participant, '') === 'for' ? ForMark : AgainstMark;
                return (
                  <li key={response.turn_id} className="text-16">
                    <span className="flex items-center gap-2 text-14 font-medium">
                      <Mark
                        className={
                          sideOf(response.participant, '') === 'for' ? 'size-3 text-for' : 'size-3 text-against'
                        }
                      />
                      {fill(copy.answered, { name: speakerName(response.participant) })}
                    </span>
                    <span lang={lang} className="text-muted">
                      {response.text}
                    </span>
                  </li>
                );
              })}
            </ul>
          </li>
        ))}
      </ol>
    </Part>
  );
}
