import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '../../components/ui/Button.jsx';
import { Checkbox } from '../../components/ui/choices.jsx';
import { Textarea } from '../../components/ui/Field.jsx';
import { errorText } from '../../lib/errors.js';
import messages from '../../messages/room.en.json';
import { FormError } from '../account/fields.jsx';
import { useWork } from '../room/useWork.js';

const { fair: copy } = messages.report;

/** Was it fair, why not, and may somebody look (TRUST-05)? Nobody can read a debate without that last tick. */
export function Fairness({ debateId, feedback }) {
  const queries = useQueryClient();
  const work = useWork();
  const [fair, setFair] = useState(/** @type {boolean | null} */ (null));
  const [reason, setReason] = useState('');
  const [share, setShare] = useState(false);
  const send = async (body) => {
    const view = await work.post('feedback', `/debates/${debateId}/evaluation/feedback`, { body });
    if (view) void queries.invalidateQueries({ queryKey: ['debates', debateId, 'evaluation'] });
  };
  if (feedback)
    return (
      <p role="status" className="text-16 text-muted print:hidden">
        {feedback.shared ? copy.shared : copy.thanks}
      </p>
    );
  return (
    <section aria-label={copy.title} className="well flex flex-col items-start gap-4 p-5 print:hidden">
      <h2 className="text-18 font-medium">{copy.title}</h2>
      <div className="flex gap-3">
        <Button
          variant="secondary"
          loading={work.busy !== '' && fair === true}
          onClick={() => {
            setFair(true);
            void send({ fair: true });
          }}
        >
          {copy.yes}
        </Button>
        <Button variant="secondary" aria-expanded={fair === false} onClick={() => setFair(false)}>
          {copy.no}
        </Button>
      </div>
      {fair === false && (
        <form
          className="enter-rise flex w-full flex-col items-start gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void send({ fair: false, ...(reason.trim() && { reason: reason.trim() }), share });
          }}
        >
          <div className="w-full">
            <Textarea
              label={copy.reason}
              rows={3}
              maxLength={1000}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </div>
          <Checkbox checked={share} onChange={setShare}>
            {copy.share}
          </Checkbox>
          <Button type="submit" loading={work.busy !== ''} loadingLabel={copy.sending}>
            {copy.send}
          </Button>
        </form>
      )}
      <FormError>{work.error && errorText(work.error)}</FormError>
    </section>
  );
}
