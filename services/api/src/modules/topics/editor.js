import { decodeCursor, toPage } from '../../platform/cursor.js';
import { inTransaction, isDuplicate } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { newResourceId } from '../../platform/ids.js';
import { presentAdminTopic } from './present.js';

const missing = () => new AppError('NOT_FOUND', "We couldn't find that topic.");
const invalid = (field, issue, message) => new AppError('VALIDATION_ERROR', message, { details: [{ field, issue }] });
const stale = () => new AppError('DEBATE_STATE_CONFLICT', 'Somebody changed this topic. Reload it first.');
const MAX_WORDS = 60;
/** A retired topic can come back, but only through a draft and a new review. */
const NEXT = { draft: ['active', 'retired'], active: ['draft', 'retired'], retired: ['draft'] };

/**
 * Topics for editors (PRD 26). Every change and its audit entry are one transaction (ADMIN-01).
 * @param {{db: any, topics: ReturnType<typeof import('./repository.js').createTopicRepository>, audit: ReturnType<typeof import('../audit/repository.js').createAuditRepository>, limits: any}} dependencies
 */
export function createTopicEditor({ db, topics, audit, limits }) {
  const record = (actor, action, before, after, requestId, session) =>
    audit.add(
      {
        actor_id: actor._id,
        action,
        target_type: 'topic',
        target_id: after._id,
        before: before && presentAdminTopic(before),
        after: presentAdminTopic(after),
        request_id: requestId,
      },
      session,
    );

  function assertShort({ background }) {
    for (const [language, text] of Object.entries(background)) {
      if (text.trim().split(/\s+/).length > MAX_WORDS) {
        throw invalid(`background.${language}`, 'maxWords', `Keep the background under ${MAX_WORDS} words.`);
      }
    }
  }
  async function saving(work) {
    try {
      return presentAdminTopic(await inTransaction(db, work));
    } catch (error) {
      if (isDuplicate(error, 'slug')) throw invalid('slug', 'taken', 'Another topic has this address. Change it.');
      throw error;
    }
  }

  return {
    /** @param {Record<string, string>} query */
    async list({ status, category, q, cursor, limit }) {
      const size = Math.min(Math.max(1, Number(limit ?? limits.page_size)), limits.page_size_max);
      const [slug] = decodeCursor(cursor, ['string']) ?? [];
      const rows = await topics.list({ status, category, q, after: slug, limit: size + 1 });
      const { items, nextCursor } = toPage(rows, size, (topic) => [topic.slug]);
      return { topics: items.map(presentAdminTopic), nextCursor };
    },
    /** @param {string} id */
    async get(id) {
      const topic = await topics.find(id);
      if (!topic) throw missing();
      return presentAdminTopic(topic);
    },
    /** @param {any} actor @param {any} body @param {string} requestId */
    async create(actor, { version: _version, ...body }, requestId) {
      assertShort(body);
      return saving(async (session) => {
        const row = { ...body, _id: newResourceId('top'), source: 'editor', status: 'draft' };
        const topic = await topics.create(row, session);
        await record(actor, 'topic.create', null, topic, requestId, session);
        return topic;
      });
    },
    /** New words need a new review, so the topic goes back to being a draft (TOPIC-02). @param {any} actor @param {string} id @param {any} body @param {string} requestId */
    async save(actor, id, { version, ...body }, requestId) {
      if (!version) throw invalid('version', 'required', 'Reload the topic and try again.');
      assertShort(body);
      return saving(async (session) => {
        const before = await topics.find(id);
        if (!before) throw missing();
        const changes = { ...body, status: 'draft', reviewed_by: null, reviewed_at: null };
        const after = await topics.change(id, version, changes, session);
        if (!after) throw stale();
        await record(actor, 'topic.save', before, after, requestId, session);
        return after;
      });
    },
    /** Publishing is the review: the person who does it says both sides are fair (TOPIC-05). @param {any} actor @param {string} id @param {{status: string, version: number}} body @param {string} requestId */
    async move(actor, id, { status, version }, requestId) {
      return saving(async (session) => {
        const before = await topics.find(id);
        if (!before) throw missing();
        if (!NEXT[before.status].includes(status)) throw stale();
        const review = status === 'active' ? { reviewed_by: actor._id, reviewed_at: new Date() } : {};
        const after = await topics.change(id, version, { status, ...review }, session);
        if (!after) throw stale();
        await record(actor, `topic.${status === 'active' ? 'publish' : status}`, before, after, requestId, session);
        return after;
      });
    },
  };
}
