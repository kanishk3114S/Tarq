import { useRead } from '../../app/useRead.js';
import messages from '../../messages/app.en.json';
import { speakerName } from '../room/speakers.js';
import { Loaded } from '../settings/parts.jsx';

const { debate: copy } = messages;

/** What a discussion covered, where there was too little for a score (GROUP-11). */
export function Points({ debate }) {
  const query = useRead(['debates', debate.id, 'evaluation'], `/debates/${debate.id}/evaluation`);
  return (
    <Loaded query={query}>
      {({ discussion }) =>
        discussion?.points.length ? (
          <section>
            <h2 className="display text-20">{copy.points}</h2>
            <dl className="mt-4 flex flex-col gap-4">
              {discussion.points.map(({ participant, turn_id: id, text }) => (
                <div key={id}>
                  <dt className="text-14 text-muted">{speakerName(participant)}</dt>
                  <dd lang={debate.language} className="mt-1 text-16">
                    {text}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ) : null
      }
    </Loaded>
  );
}
