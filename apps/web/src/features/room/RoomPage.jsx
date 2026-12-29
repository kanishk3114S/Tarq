import { useCallback, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { ActionLink } from '../../app/AppShell.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { EmptyState, Loading, Skeleton } from '../../components/ui/display.jsx';
import { ConfirmDestructive, Dialog } from '../../components/ui/overlays.jsx';
import { errorText } from '../../lib/errors.js';
import app from '../../messages/app.en.json';
import messages from '../../messages/room.en.json';
import { FormError } from '../account/fields.jsx';
import { useRefreshDebates } from '../debates/useSetup.js';
import { DuoRoom } from '../duo/DuoRoom.jsx';
import { GroupRoom } from '../group/GroupRoom.jsx';
import { Failed } from '../settings/parts.jsx';
import { SoloRoom } from '../solo/SoloRoom.jsx';
import { Evaluating } from './Evaluating.jsx';
import { RoomFrame } from './RoomFrame.jsx';
import { useLeaveGuard } from './useLeave.js';
import { useRoom } from './useRoom.js';
import { useWork } from './useWork.js';

const { frame } = messages;
const ROOMS = { solo: SoloRoom, duo: DuoRoom, group: GroupRoom };

/** The debate waits. Nothing runs, and nothing is lost. */
function Paused({ room, work, act, onEnd, onLeave }) {
  const { debate } = room.data;
  const [discarding, setDiscarding] = useState(false);
  return (
    <RoomFrame debate={debate} line={room.line} mic="off" progress={frame.paused} onLeave={onLeave}>
      <div className="panel rim enter-page flex w-full max-w-measure flex-col items-start gap-4 p-6 sm:p-8">
        <h2 className="display text-title">{frame.paused}</h2>
        <p className="text-16 text-muted">{frame.pausedText}</p>
        <FormError>{work.error && errorText(work.error)}</FormError>
        <div className="flex flex-wrap gap-3">
          <Button loading={work.busy === 'resume'} loadingLabel={frame.goingOn} onClick={() => void act('resume')}>
            {frame.goOn}
          </Button>
          {debate.rounds_completed > 0 && (
            <Button variant="secondary" onClick={onEnd}>
              {frame.end}
            </Button>
          )}
          <Button variant="ghost" onClick={() => setDiscarding(true)}>
            {frame.discard}
          </Button>
        </div>
      </div>
      <ConfirmDestructive
        open={discarding}
        onOpenChange={setDiscarding}
        title={frame.discardTitle}
        description={frame.discardText}
        confirmLabel={frame.discard}
        cancelLabel={app.common.cancel}
        loading={work.busy === 'cancel'}
        loadingLabel={frame.discarding}
        onConfirm={async (event) => {
          event.preventDefault();
          await act('cancel');
          setDiscarding(false);
        }}
      />
    </RoomFrame>
  );
}

/** Asks before leaving or ending. Both keep everything; ending is final. */
function Question({ asking, work, onClose, onConfirm }) {
  if (asking === 'end')
    return (
      <ConfirmDestructive
        open
        onOpenChange={onClose}
        title={frame.endTitle}
        description={frame.endText}
        confirmLabel={frame.end}
        cancelLabel={app.common.cancel}
        loading={work.busy === 'end'}
        loadingLabel={frame.ending}
        onConfirm={(event) => {
          event.preventDefault();
          onConfirm();
        }}
      />
    );
  return (
    <Dialog open onOpenChange={onClose} title={frame.leaveTitle} description={frame.leaveText} closeLabel={frame.stay}>
      <FormError>{work.error && errorText(work.error)}</FormError>
      <div className="mt-6 flex flex-wrap gap-3">
        <Button loading={work.busy === 'pause'} loadingLabel={frame.leaving} onClick={onConfirm}>
          {frame.leaveConfirm}
        </Button>
        <Button variant="secondary" onClick={onClose}>
          {frame.stay}
        </Button>
      </div>
    </Dialog>
  );
}

/** A running debate, whatever its mode, until its report is on the way (PRD 29). */
function Room({ room }) {
  const navigate = useNavigate();
  const refresh = useRefreshDebates();
  const work = useWork();
  const [asking, setAsking] = useState(/** @type {'leave' | 'end' | null} */ (null));
  const [left, setLeft] = useState(false);
  const { debate } = room.data;
  const { status } = debate;
  const active = status === 'active';
  useLeaveGuard(active && !left, () => setAsking('leave'));

  /** The version moves with every turn, so it is asked for right before it is needed. */
  const act = async (action) => {
    const { debate: now } = await room.look().catch(() => room.data);
    const done = await work.post(action, `/debates/${debate.id}/${action}`, { body: { version: now.version } });
    if (!done) return false;
    await room.look().catch(() => {});
    void refresh();
    return true;
  };
  const leave = useCallback(() => {
    if (active) setAsking('leave');
    else navigate('/app');
  }, [active, navigate]);
  const confirm = async () => {
    if (asking === 'end') {
      if (await act('end')) setAsking(null);
      return;
    }
    if (!(await act('pause'))) return;
    setLeft(true);
    navigate('/app', { replace: true });
  };

  if (!active && status !== 'paused')
    return (
      <div className="page-x flex flex-col items-center py-12 sm:py-24">
        <Evaluating stage={room.data.evaluation?.stage} />
      </div>
    );
  const Mode = ROOMS[debate.mode];
  const end = () => setAsking('end');
  return (
    <>
      {active ? (
        <Mode room={room} onLeave={leave} onEnd={end} />
      ) : (
        <Paused room={room} work={work} act={act} onLeave={leave} onEnd={end} />
      )}
      {asking && (
        <Question
          asking={asking}
          work={work}
          onClose={() => {
            work.clear();
            setAsking(null);
          }}
          onConfirm={() => void confirm()}
        />
      )}
    </>
  );
}

export default function RoomPage() {
  const { id = '' } = useParams();
  const room = useRoom(id);
  if (room.data) return <Room room={room} />;
  if (room.gone)
    return (
      <div className="page-x py-12">
        {room.gone.status === 404 ? (
          <EmptyState
            as="h1"
            title={frame.gone}
            text={frame.goneText}
            action={<ActionLink to="/app/history">{app.debate.back}</ActionLink>}
          />
        ) : (
          <Failed error={room.gone} onRetry={() => window.location.reload()} retrying={false} />
        )}
      </div>
    );
  return (
    <div className="page-x py-12">
      <Loading label={app.common.loading}>
        <Skeleton className="h-6 w-full max-w-narrow" />
        <Skeleton className="mt-6 h-figure w-full" />
      </Loading>
    </div>
  );
}
