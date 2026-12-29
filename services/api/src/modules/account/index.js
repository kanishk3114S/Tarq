import { createAvatars } from '../users/avatars.js';
import { createUserRepository } from '../users/repository.js';
import { createUserService } from '../users/service.js';
import { createConsentRepository } from '../consents/repository.js';
import { createMailer } from '../email/service.js';
import { createOtp } from '../otp/service.js';
import { createRegistration } from '../auth/registration.js';
import { createSessionRepository } from '../auth/session-repository.js';
import { createSessions } from '../auth/sessions.js';
import { createSignIn } from '../auth/sign-in.js';
import { createTokens } from '../auth/tokens.js';
import { createExports } from '../exports/service.js';
import { createOrphans } from './orphans.js';
import { createLedger } from '../deletions/ledger.js';
import { createDataRequestRepository } from './repository.js';
import { createAccount } from './service.js';
import { createRecordingRepository } from '../recordings/repository.js';
import { createRecordings } from '../recordings/service.js';
import { createNotificationRepository } from '../notifications/repository.js';
import { createNotifications } from '../notifications/service.js';

/** Everything about who somebody is, wired together (PRD 18, 19). */
export function createAccounts(dependencies) {
  const { ai, db, redis, queues, outbox, idempotency, email, storage, config, product, logger, switches, signals } =
    dependencies;
  const { auth: limits, account: accountLimits } = product.limits;
  const secret = config.payloadSecret;
  const userRepository = createUserRepository(db);
  const sessionRepository = createSessionRepository(db);
  const consents = createConsentRepository(db);
  const requests = createDataRequestRepository(db);
  const mailer = createMailer({ queues, outbox, transport: email, secret, signals, logger });
  const notificationRepository = createNotificationRepository(db);
  const { quiet_from: from, quiet_until: until } = product.limits.notifications;
  const notifications = createNotifications({
    db,
    redis,
    notifications: notificationRepository,
    users: userRepository,
    mailer,
    secret,
    origins: { api: config.apiOrigin, web: config.webOrigins[0] },
    quiet: { from, until },
    logger,
  });
  const otp = createOtp({ redis, pepper: config.otpPepper, limits });
  const tokens = createTokens({
    secret: config.accessSecret,
    issuer: config.apiOrigin,
    minutes: limits.access_minutes,
  });
  const shared = { db, redis, signals, users: userRepository, otp, mailer, notifications, limits, logger };
  const sessions = createSessions({ ...shared, sessions: sessionRepository, requests, tokens });
  const avatars = createAvatars({ users: userRepository, storage, logger });

  const recordingRepository = createRecordingRepository(db);
  const recordings = createRecordings({
    recordings: recordingRepository,
    storage,
    consents,
    users: userRepository,
    ai,
    rules: product.limits.audio,
    logger,
  });

  const exports = createExports({
    ...shared,
    requests,
    idempotency,
    outbox,
    storage,
    limits: accountLimits,
    refSecret: config.userRefSecret,
    webOrigin: config.webOrigins[0],
  });

  /** Other modules add theirs. The user goes last, so a crash in between can still be resumed. */
  const erasers = [
    { name: 'avatars', erase: avatars.erase },
    { name: 'recordings', erase: (userId) => recordings.erase({ user_id: userId }) },
    { name: 'sessions', erase: sessionRepository.erase },
    { name: 'consents', erase: consents.erase },
    { name: 'exports', erase: exports.erase },
    { name: 'data_requests', erase: requests.forget },
    { name: 'notifications', erase: (userId) => notifications.erase({ user_id: userId }) },
    { name: 'user', erase: userRepository.erase },
  ];
  const account = createAccount({
    ...shared,
    sessionRepository,
    requests,
    outbox,
    queues,
    erasers,
    secret,
    refSecret: config.userRefSecret,
    auth: limits,
    limits: accountLimits,
  });
  const ledger = createLedger({
    storage,
    requests,
    users: userRepository,
    recordings: recordingRepository,
    account,
    refSecret: config.userRefSecret,
    logger,
  });
  return {
    dataRequests: requests,
    models: [
      userRepository.model,
      sessionRepository.model,
      consents.model,
      requests.model,
      recordingRepository.model,
      notificationRepository.model,
    ],
    userRepository,
    /** For the admin area, which is wired after everything else. */
    support: { sessionRepository, requests },
    services: {
      notifications,
      mailer,
      avatars,
      recordings,
      exports,
      orphans: createOrphans({ db, storage, logger }),
      auth: {
        sessions,
        registration: createRegistration({
          ...shared,
          switches,
          consents,
          sessions,
          secret,
          config: accountLimits,
          webOrigin: config.webOrigins[0],
        }),
        signIn: createSignIn({ ...shared, sessions, sessionRepository, pepper: config.otpPepper }),
      },
      users: createUserService({
        db,
        users: userRepository,
        consents,
        limits: accountLimits,
        voices: product.voices.voices.map(({ key }) => key),
        logger,
        recordings,
      }),
      account,
      ledger,
      /** Put before the user, who goes last. @param {{name: string, erase: (userId: any) => Promise<any>}} eraser */
      addEraser: (eraser) => erasers.unshift(eraser),
    },
  };
}
