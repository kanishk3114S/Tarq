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
  const { subject, code, lines } = TEMPLATES[template](data);
  const text = [...(code ? [code] : []), ...lines, 'TARQ'].join('\n\n');
  const paragraph = (line) => `<p style="margin:0 0 16px">${escape(line)}</p>`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escape(subject)}</title></head>
<body style="margin:0;padding:32px 16px;background:#f4f5f7;color:#16181d;font:16px/1.5 system-ui,sans-serif">
<div style="max-width:480px;margin:0 auto;padding:32px;background:#ffffff;border-radius:12px">
<p style="margin:0 0 24px;font-weight:700">TARQ</p>
${code ? `<p style="margin:0 0 24px;font-size:32px;font-weight:700;letter-spacing:6px">${escape(code)}</p>` : ''}
${lines.map(paragraph).join('\n')}
</div></body></html>`;
  return { subject, text, html };
}
