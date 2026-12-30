import { Router } from 'express';
import { requireUser } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { decodeCursor, toPage } from '../../platform/cursor.js';
import { sendData } from '../../platform/envelope.js';
import { presentDebate } from '../debates/present.js';

const TURNS_PER_PAGE = 50;
const ENDS = new Set(['evaluation.ready']);

/**
 * What happens inside a debate. Everything is looked up with its owner, so a stranger gets 404 (PRD 27).
 * @param {{services: any, sse: any, modes: string[]}} dependencies
 */
export function roomRoutes({ services, sse, modes }) {
  const {
    turns,
    room,
    replyAudio,
    transcripts,
    evaluations,
    recordings,
    debates,
    easier,
    discussion,
    notifications,
    repairs,
    maps,
  } = services;
  const router = Router();
  const idOf = (res) => res.locals.user._id;

  // Before the session check: an <audio> element cannot send a header, so the address itself is signed (FLOW-02).
  router.get('/:id/turns/:turnId/audio/:index', async (req, res) => {
    const { id: debateId, turnId, index } = req.params;
    const { body, mime } = await replyAudio.open({ debateId, turnId, index, token: req.query.token });
    res.set({ 'Cache-Control': 'private, max-age=300', 'Cross-Origin-Resource-Policy': 'cross-origin' });
    res.type(mime).send(body);
  });
  router.use(requireUser(services.auth.sessions));

  router.get('/:id/room', async (req, res) => sendData(res, (await room.snapshot(idOf(res), req.params.id)).data));
  router.get('/:id/events', async (req, res) => {
    const { id } = req.params;
    const snapshot = () => room.snapshot(idOf(res), id);
    await room.assertOwn(idOf(res), id); // Somebody else's debate answers 404 before anything is opened.
    const quietly = (work) => void work.catch(() => {});
    // PRD 25: whoever watches this line sees the report arrive and needs no message about it.
    await notifications.here(idOf(res), id);
    res.on('close', () => quietly(notifications.gone(idOf(res), id)));
    const onBeat = () => {
      quietly(room.beat(id));
      quietly(notifications.here(idOf(res), id));
    };
    const { session } = res.locals;
    const isWelcome = () => services.auth.sessions.isLive(session);
    await sse.serve(req, res, { topic: id, snapshot, endsOn: ENDS, onBeat, owner: String(idOf(res)), isWelcome });
  });

  router.get('/:id/turns', async (req, res) => {
    const [after] = decodeCursor(req.query.cursor, ['number']) ?? [0];
    const rows = await turns.page(idOf(res), req.params.id, after, TURNS_PER_PAGE + 1);
    const { items, nextCursor } = toPage(rows, TURNS_PER_PAGE, (turn) => [turn.sequence_number]);
    sendData(res, { turns: items.map(room.presentTurn) }, { nextCursor });
  });
  router.post('/:id/turns', validateBody('turn-create-request'), async (req, res) => {
    const key = req.get('idempotency-key');
    const { turn, upload } = await turns.create(idOf(res), req.params.id, req.body, key, res.locals.requestId);
    sendData(res, { turn: room.presentTurn(turn), upload }, { status: 201 });
  });
  for (const action of ['submit', 'retry']) {
    router.post(`/:id/turns/:turnId/${action}`, async (req, res) => {
      const { id, turnId } = req.params;
      sendData(res, room.presentTurn(await turns[action](idOf(res), id, turnId, res.locals.requestId)));
    });
  }
  /** GROUP-06. What was heard goes out, as it is or corrected, or is thrown away. */
  router.post('/:id/turns/:turnId/send', validateBody('turn-send-request'), async (req, res) => {
    const { id, turnId } = req.params;
    sendData(res, room.presentTurn(await turns.send(idOf(res), id, turnId, req.body, res.locals.requestId)));
  });
  router.post('/:id/turns/:turnId/discard', async (req, res) => {
    sendData(res, room.presentTurn(await turns.discard(idOf(res), req.params.id, req.params.turnId)));
  });
  for (const action of ['hand', 'pass']) {
    router.post(`/:id/${action}`, validateBody(`debate-${action}-request`), async (req, res) => {
      const { id } = req.params;
      await discussion[action](idOf(res), id, req.body, res.locals.requestId);
      sendData(res, (await room.snapshot(idOf(res), id)).data);
    });
  }
  /** Playback finished. The next turn never waits for it (FLOW-04), so there is nothing to change. */
  router.post('/:id/turns/:turnId/ack', async (req, res) => {
    const { turn } = await turns.ownTurn(idOf(res), req.params.id, req.params.turnId);
    await room.beat(req.params.id);
    sendData(res, room.presentTurn(turn));
  });
  router.post('/:id/easier', async (req, res) => {
    sendData(res, presentDebate(await easier(idOf(res), req.params.id), modes));
  });

  router.get('/:id/transcript', async (req, res) => sendData(res, await transcripts.get(idOf(res), req.params.id)));
  router.patch('/:id/transcript', validateBody('transcript-update-request'), async (req, res) => {
    sendData(res, await transcripts.correct(idOf(res), req.params.id, req.body));
  });

  router.get('/:id/evaluation', async (req, res) => sendData(res, await evaluations.get(idOf(res), req.params.id)));
  router.post('/:id/evaluation', validateBody('evaluation-create-request'), async (req, res) => {
    const key = req.get('idempotency-key');
    sendData(res, await evaluations.request(idOf(res), req.params.id, req.body, key, res.locals.requestId), {
      status: 202,
    });
  });
  router.post('/:id/evaluation/retry', async (req, res) => {
    sendData(res, await evaluations.retry(idOf(res), req.params.id, res.locals.requestId), { status: 202 });
  });
  router.post('/:id/evaluation/feedback', validateBody('evaluation-feedback-request'), async (req, res) => {
    sendData(res, await evaluations.feedback(idOf(res), req.params.id, req.body));
  });

  /** What the last attempt at this topic said to work on (PRD 23.1). */
  router.get('/:id/focus', async (req, res) => sendData(res, await evaluations.focus(idOf(res), req.params.id)));

  /** The points of the debate and how they hang together (PRD 23.4). */
  router.get('/:id/argument-map', async (req, res) => sendData(res, await maps.get(idOf(res), req.params.id)));

  router.get('/:id/repairs', async (req, res) => sendData(res, await repairs.list(idOf(res), req.params.id)));
  router.post('/:id/repairs', validateBody('repair-create-request'), async (req, res) => {
    const { user, requestId } = res.locals;
    const made = await repairs.create(user, req.params.id, req.body, req.get('idempotency-key'), requestId);
    sendData(res, made, { status: 201 });
  });
  for (const action of ['submit', 'retry']) {
    router.post(`/:id/repairs/:repairId/${action}`, async (req, res) => {
      const { user, requestId } = res.locals;
      sendData(res, await repairs[action](user, req.params.id, req.params.repairId, requestId));
    });
  }

  router.get('/:id/recordings', async (req, res) => {
    await debates.get(idOf(res), req.params.id);
    sendData(res, { recordings: await recordings.list(idOf(res), req.params.id) });
  });
  return router;
}

/** @param {any} services */
export function recordingRoutes({ auth, recordings }) {
  const router = Router();
  router.use(requireUser(auth.sessions));
  router.get('/:id/access', async (req, res) => {
    sendData(res, await recordings.access(res.locals.user._id, req.params.id));
  });
  router.delete('/:id', async (req, res) => {
    sendData(res, await recordings.remove(res.locals.user._id, req.params.id));
  });
  return router;
}
