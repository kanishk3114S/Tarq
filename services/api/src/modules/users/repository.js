import { userModel } from './model.js';

/** Turn {audio: {volume: 1}} into {'settings.audio.volume': 1}, so one switch never overwrites another tab's change. */
const paths = (prefix, value) =>
  Object.fromEntries(
    Object.entries(value).flatMap(([section, fields]) =>
      Object.entries(fields).map(([field, item]) => [`${prefix}.${section}.${field}`, item]),
    ),
  );

/** @param {import('mongoose').Connection} connection */
export function createUserRepository(connection) {
  const User = userModel(connection);
  const after = { returnDocument: 'after', runValidators: true };
  return {
    model: User,
    /** @param {object} user @param {import('mongoose').ClientSession} session */
    create: async (user, session) => (await User.create([user], { session }))[0].toObject(),
    /** Everybody, one after the other. For work that is done once. */
    each: () => User.find().lean().cursor(),
    /** @param {any} id */
    find: (id) => User.findById(id).lean(),
    /** @param {string} email */
    findByEmail: (email) => User.findOne({ email }).lean(),
    /** @param {string} username */
    findByUsername: (username) => User.findOne({ username }).lean(),
    /** The only query that reads a password hash. @param {string} email */
    findForSignIn: (email) => User.findOne({ email }).select('+password_hash').lean(),
    /** @param {any} id @param {object} changes @param {import('mongoose').ClientSession} [session] */
    update: (id, changes, session) => User.findByIdAndUpdate(id, { $set: changes }, { ...after, session }).lean(),
    /** Only from the expected status, so two requests cannot both move it. @param {any} id @param {string} from @param {string} to @param {import('mongoose').ClientSession} [session] */
    setStatus: (id, from, to, session) =>
      User.findOneAndUpdate({ _id: id, status: from }, { status: to }, { ...after, session }).lean(),
    /** @param {any} id @param {object} changes @param {import('mongoose').ClientSession} [session] */
    updateSettings: (id, changes, session) =>
      User.findByIdAndUpdate(id, { $set: paths('settings', changes) }, { ...after, session }).lean(),
    /** People who asked for a reminder, by either way. @param {string[]} switches */
    withSwitch: (switches) =>
      User.find({ status: 'active', $or: switches.map((name) => ({ [`settings.notifications.${name}`]: true })) })
        .lean()
        .cursor(),
    /** @param {any} id */
    erase: (id) => User.deleteOne({ _id: id }),
  };
}
