/** PRD 18.2 AUTH-05, PRD 25. Codes are shown, never linked. No email holds a transcript or a score. */

const PURPOSES = {
  register: { subject: 'is your TARQ sign-up code', does: 'finish creating your TARQ account' },
  login: { subject: 'is your TARQ sign-in code', does: 'sign in to TARQ' },
  reset_password: { subject: 'is your TARQ password code', does: 'choose a new password' },
  change_email: { subject: 'is your TARQ email code', does: 'use this address for your TARQ account' },
  delete_account: { subject: 'is your TARQ deletion code', does: 'delete your TARQ account' },
  admin_step_up: { subject: 'is your TARQ admin code', does: 'open the TARQ admin area' },
};
const NOT_YOU = "If this wasn't you, sign in, end every session in Settings, Security, and choose a new password.";

const when = (iso) => `${new Date(iso).toUTCString().replace('GMT', 'UTC')}`;

const TEMPLATES = {
  code: ({ purpose, code, minutes }) => {
    const { subject, does } = PURPOSES[purpose];
    return {
      subject: `${code} ${subject}`,
      code,
      lines: [
        `Type this code in TARQ to ${does}.`,
        `It works once and stops working after ${minutes} minutes.`,
        "If this wasn't you, ignore this email. Never give the code to anyone. We will not ask for it.",
      ],
    };
  },
  already_registered: ({ signInUrl }) => ({
    subject: 'You already have a TARQ account',
    lines: [
      'Somebody tried to create a TARQ account with this address. You already have one.',
      `Sign in here: ${signInUrl}`,
      'You can sign in with a code if you forgot your password.',
      "If this wasn't you, ignore this email. Nothing has changed.",
    ],
  }),
  new_sign_in: ({ device, at }) => ({
    subject: 'New sign-in to your TARQ account',
    lines: [`Your account was opened on ${device}, ${when(at)}.`, NOT_YOU],
  }),
  password_changed: ({ at }) => ({
    subject: 'Your TARQ password was changed',
    lines: [`This happened on ${when(at)}. Other devices were signed out.`, NOT_YOU],
  }),
  email_changed: ({ at }) => ({
    subject: 'Your TARQ email address was changed',
    lines: [
      `Your account uses a different address since ${when(at)}. This one no longer signs in.`,
      "If this wasn't you, reply to this email.",
    ],
  }),
  token_reuse: ({ device, at }) => ({
    subject: 'We signed out one of your TARQ devices',
    lines: [
      `On ${when(at)} an old sign-in from ${device} was used again. That can mean somebody copied it, so we ended it.`,
      'Sign in again on that device. If you see a device you do not know in Settings, Security, end every session and choose a new password.',
    ],
  }),
  deletion_scheduled: ({ at }) => ({
    subject: 'Your TARQ account will be deleted',
    lines: [
      `Everything in your account will be deleted after ${when(at)}. You are signed out everywhere.`,
      'Changed your mind? Sign in before then and nothing will be deleted.',
    ],
  }),
  deletion_cancelled: ({ at }) => ({
    subject: 'Your TARQ account stays',
    lines: [`You signed in on ${when(at)}, so nothing will be deleted.`, NOT_YOU],
  }),
  export_ready: ({ url, hours }) => ({
    subject: 'Your TARQ data is ready',
    lines: [
      'The copy of your data that you asked for is ready.',
      `Sign in and download it here: ${url}`,
      `It is deleted after ${hours} hours. If you did not ask for it, sign in, end every session in Settings, Security, and choose a new password.`,
    ],
  }),
  report_ready: ({ url, debate_id: id, stop }) => ({
    subject: 'Your TARQ report is ready',
    lines: ['Your debate was read, and the report is waiting for you.', `Open it here: ${url}/debate/${id}/report`],
    stop,
  }),
  report_not_scored: ({ url, debate_id: id, stop }) => ({
    subject: 'Your TARQ debate was read',
    lines: ['There is no score this time. The page says why.', `Open it here: ${url}/debate/${id}/report`],
    stop,
  }),
  streak_reminder: ({ url, stop }) => ({
    subject: "Today's topic is open",
    lines: ['One debate or one repair today keeps your streak going.', `Today's topic: ${url}/daily`],
    stop,
  }),
  weekly_progress: ({ url, count, stop }) => ({
    subject: 'Your week in TARQ',
    lines: [
      `You finished ${count === 1 ? 'one debate' : `${count} debates`} last week.`,
      `See how it went: ${url}/progress`,
    ],
    stop,
  }),
  /** To whoever looks after TARQ (PRD 55). Numbers only. */
  alert: ({ alert, state, value, over, unit, urgency }) => ({
    subject: `TARQ alert ${state === 'open' ? 'open' : 'over'}: ${alert}`,
    lines: [
      state === 'open'
        ? `${alert} is at ${value} (${unit}). The limit is ${over}.`
        : `${alert} is back within its limit of ${over} (${unit}).`,
      ...(state === 'open' ? [urgency === 'now' ? 'Look at it now.' : 'Look at it today.'] : []),
      `What to do: docs/runbooks/alerts.md, "${alert}".`,
    ],
  }),
  deletion_done: () => ({
    subject: 'Your TARQ account is deleted',
    lines: [
      'Your profile, settings and everything you made in TARQ are deleted.',
      'Encrypted backups are overwritten within 30 days.',
      'This is the last email you get from us.',
    ],
  }),
};

export const templateNames = Object.keys(TEMPLATES);

const escape = (text) =>
  text.replace(/[&<>"']/g, (character) => `&#${/** @type {number} */ (character.codePointAt(0))};`);

/**
 * @param {{template: string, data: any}} message
 * @returns {{subject: string, text: string, html: string}}
 */
export function renderEmail({ template, data }) {
  if (!Object.hasOwn(TEMPLATES, template)) throw new TypeError(`Unknown email template: ${template}`);
  const { subject, code, lines, stop } = TEMPLATES[template](data);
  const ending = stop ? [`Stop these emails: ${stop}`] : [];
  const text = [...(code ? [code] : []), ...lines, 'TARQ', ...ending].join('\n\n');
  const paragraph = (line) => `<p style="margin:0 0 16px">${escape(line)}</p>`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escape(subject)}</title></head>
<body style="margin:0;padding:32px 16px;background:#f4f5f7;color:#16181d;font:16px/1.5 system-ui,sans-serif">
<div style="max-width:480px;margin:0 auto;padding:32px;background:#ffffff;border-radius:12px">
<p style="margin:0 0 24px;font-weight:700">TARQ</p>
${code ? `<p style="margin:0 0 24px;font-size:32px;font-weight:700;letter-spacing:6px">${escape(code)}</p>` : ''}
${lines.map(paragraph).join('\n')}
</div>${stop ? `<p style="margin:16px auto 0;max-width:480px;font-size:13px"><a href="${escape(stop)}">Stop these emails</a></p>` : ''}</body></html>`;
  return { subject, text, html };
}
