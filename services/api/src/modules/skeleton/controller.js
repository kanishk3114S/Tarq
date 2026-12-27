import { sendData } from '../../platform/envelope.js';

/** @param {{service: ReturnType<typeof import('./service.js').createSkeletonService>, sse: ReturnType<typeof import('../../platform/sse.js').createSse>}} dependencies */
export const createSkeletonController = ({ service, sse }) => ({
  /** @type {import('express').RequestHandler} */
  async create(req, res) {
    const { job, replayed } = await service.create({
      idempotencyKey: req.get('idempotency-key'),
      body: req.body,
      requestId: res.locals.requestId,
    });
    sendData(res, job, { status: replayed ? 200 : 201 });
  },
  /** @type {import('express').RequestHandler} */
  async get(req, res) {
    sendData(res, await service.get(req.params.id));
  },
  /** @type {import('express').RequestHandler} */
  async events(req, res) {
    const { id } = req.params;
    await service.get(id);
    await sse.serve(req, res, { topic: id, snapshot: () => service.snapshot(id) });
  },
});
