import { readFileSync } from 'node:fs';
import { open, seal } from '../../platform/crypto.js';
import { decodeCursor, toPage } from '../../platform/cursor.js';
import { AppError } from '../../platform/errors.js';
import { userRef } from '../../platform/user-ref.js';
import { CATEGORIES } from './model.js';
import { presentTopic } from './present.js';

const STARTERS = JSON.parse(readFileSync(new URL('starter-topics.json', import.meta.url), 'utf8'));
const DAY_MS = 24 * 60 * 60 * 1000;
const CHECK_TIMEOUT_MS = 20_000;
const CHECK_KIND = 'topic-check';
const MIN_CHARACTERS = 15;
const ALTERNATIVES = 3;
const missing = () => new AppError('NOT_FOUND', "We couldn't find that topic.");
const spaces = (text) => text.normalize('NFC').trim().replace(/\s+/g, ' ');

/**
 * The topic catalogue and the check for topics people write themselves (PRD 17).
 * @param {{topics: ReturnType<typeof import('./repository.js').createTopicRepository>, quotas: any, ai: any, secret: string, refSecret: string, limits: any, switches: any, spend: any,
 *   recentTopicIds: (userId: any, since: Date) => Promise<string[]>, isProduction: boolean, logger: import('pino').Logger}} dependencies
 */
export function createTopicService({
  topics,
  quotas,
  ai,
  secret,
  refSecret,
  limits,
  recentTopicIds,
  isProduction,
  switches,
  spend,
  logger,
}) {
  return {
    /** Nobody has reviewed the starter topics yet, so in production they wait as drafts (TOPIC-02, TOPIC-05). */
    addStarters: () => topics.addMissing(STARTERS, isProduction ? 'draft' : 'active'),

    /** @param {{category?: string, difficulty?: string, cursor?: string, limit?: string}} query */
    async list({ category, difficulty, cursor, limit }) {
      const size = Math.min(Math.max(1, Number(limit ?? limits.api.page_size)), limits.api.page_size_max);
      const [slug] = decodeCursor(cursor, ['string']) ?? [];
      const rows = await topics.list({ status: 'active', category, difficulty, after: slug, limit: size + 1 });
      const { items, nextCursor } = toPage(rows, size, (topic) => [topic.slug]);
      return { topics: items.map(presentTopic), nextCursor };
    },

    async categories() {
      const counts = new Map((await topics.countByCategory()).map((row) => [row._id, row]));
      return {
        categories: CATEGORIES.map((category) => ({
          category,
          count: counts.get(category)?.count ?? 0,
          sensitivity: counts.get(category)?.careful ? 'careful' : 'standard',
        })),
      };
    },

    /** @param {string} id */
    async get(id) {
      const topic = await topics.findActive(id);
      if (!topic) throw missing();
      return presentTopic(topic);
    },

    /** TOPIC-04. Somebody who has argued every topic gets an old one again, not an error. @param {any} userId @param {{difficulty: string, category?: string, except?: string}} query */
    async random(userId, { difficulty, category, except }) {
      const filter = { difficulty, ...(category ? { category } : {}) };
      const recent = await recentTopicIds(userId, new Date(Date.now() - limits.lifecycle.topic_rest_days * DAY_MS));
      const shown = except ? [except] : [];
      const [topic] = await topics.sample({ ...filter, except: [...recent, ...shown] }, 1);
      const [again] = topic ? [topic] : await topics.sample({ ...filter, except: shown }, 1);
      if (!again) throw missing();
      return presentTopic(again);
    },

    /** TOPIC-07. Costs one of today's checks, unless the check itself failed. @param {any} user @param {{text: string, language: string}} body @param {string} requestId */
    async check(user, { text, language }, requestId) {
      await switches.fresh();
      switches.assertOn('custom_topics', 'Own topics are taking a break. Pick one of ours.');
      await spend.assertRoom();
      const cleaned = spaces(text);
      if (cleaned.length < MIN_CHARACTERS) {
        throw new AppError('VALIDATION_ERROR', 'Write a full sentence of at least 15 characters.', {
          details: [{ field: 'text', issue: 'minLength' }],
        });
      }
      const day = await quotas.reserve(user._id, 'topic_checks');
      let answer;
      try {
        answer = await ai.ask({
          path: '/internal/v1/topic/check',
          body: { text: cleaned, language, user_ref: userRef(String(user._id), refSecret) },
          contract: 'topic-check-output',
          requestId,
          signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
        });
      } catch (error) {
        await quotas.release(user._id, 'topic_checks', day);
        throw error;
      }
      const { result, proposition, category, reason } = answer;
      const sensitivity =
        result === 'reject' ? null : result === 'careful' || category === 'public_policy' ? 'careful' : 'standard';
      logger.info({ event: 'topic.checked', user_id: String(user._id), result, reason, request_id: requestId });
      const { topic_checks: left } = await quotas.today(user._id);
      return {
        result,
        proposition,
        category,
        sensitivity,
        reason,
        check_token: proposition
          ? seal(
              {
                kind: CHECK_KIND,
                user: String(user._id),
                proposition,
                category,
                sensitivity,
                language,
                until: Date.now() + DAY_MS,
              },
              secret,
            )
          : null,
        // From the catalogue and not from the model, so what we offer instead is always something we chose.
        alternatives:
          result === 'reject' ? (await topics.sample({ sensitivity: 'standard' }, ALTERNATIVES)).map(presentTopic) : [],
        checks_left: left.left,
      };
    },

    /**
     * The part of a topic that is frozen into a debate (SETUP-04).
     * @param {any} user @param {{topic_id?: string, check_token?: string}} choice @param {string} language
     */
    async snapshot(user, { topic_id: id, check_token: token }, language) {
      if (id) {
        const topic = await topics.findActive(id);
        if (!topic) {
          throw new AppError('TOPIC_NOT_ALLOWED', 'That topic is no longer available. Pick another one.');
        }
        const title = topic.titles[language] ?? topic.titles.en;
        const { category, sensitivity, evidence_pack: evidence } = topic;
        return {
          topic_id: id,
          title,
          proposition: title,
          category,
          sensitivity,
          is_custom: false,
          evidence_pack: evidence,
        };
      }
      const checked = readToken(token, secret);
      if (checked?.kind !== CHECK_KIND || checked.user !== String(user._id) || checked.until < Date.now()) {
        throw new AppError('TOPIC_NOT_ALLOWED', 'Check your topic again before you save it.');
      }
      const { proposition, category, sensitivity } = checked;
      return {
        topic_id: null,
        title: proposition,
        proposition,
        category,
        sensitivity,
        is_custom: true,
        evidence_pack: [],
      };
    },
  };
}

function readToken(token, secret) {
  try {
    return open(token, secret);
  } catch {
    return null;
  }
}
