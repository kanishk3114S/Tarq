/**
 * PRD 25. `app` and `email` name the switch in the settings. `true` cannot be switched off, and `null` does not exist.
 * Emails about security are sent where the change is made, so here they only appear in the app.
 */
export const RULES = {
  report_ready: { app: 'report_ready_app', email: 'report_ready' },
  report_not_scored: { app: 'report_ready_app', email: 'report_ready' },
  report_failed: { app: true, email: null },
  streak_reminder: { app: 'streak_reminder_app', email: 'streak_reminder' },
  weekly_progress: { app: 'weekly_progress_app', email: 'weekly_progress' },
  new_sign_in: { app: true, email: null },
  password_changed: { app: true, email: null },
  email_changed: { app: true, email: null },
  token_reuse: { app: true, email: null },
  export_ready: { app: true, email: null },
  deletion_cancelled: { app: true, email: null },
};
export const TYPES = Object.keys(RULES);
/** The emails somebody can say no to with one click (NOTIF-01). */
export const EMAIL_SWITCHES = ['report_ready', 'streak_reminder', 'weekly_progress', 'product_news'];

const DEFAULTS = { report_ready_app: true, streak_reminder_app: false, weekly_progress_app: true };
/** Accounts made before a switch existed have no value for it. @param {any} settings */
export const withNotificationDefaults = (settings) => ({
  ...settings,
  notifications: { ...DEFAULTS, ...settings.notifications },
});
/** @param {any} user @param {string} type @returns {{app: boolean, email: boolean}} */
export function channelsOf(user, type) {
  const { notifications: switches } = withNotificationDefaults(user.settings);
  const { app, email } = RULES[type];
  return { app: app === true || switches[app], email: email !== null && switches[email] };
}
