import nodemailer from 'nodemailer';

/**
 * Outgoing email over SMTP. Locally this is the Mailpit catcher, so nothing leaves the machine.
 * @param {{smtpUrl: string, from: string}} options
 * @param {import('nodemailer').Transporter} [transport]
 */
export function createEmail(
  { smtpUrl, from },
  transport = nodemailer.createTransport(smtpUrl, { connectionTimeout: 10_000 }),
) {
  return {
    /** @param {{to: string, subject: string, text: string, html?: string}} message */
    send: ({ to, subject, text, html }) =>
      transport.sendMail({ from, to, subject, text, html, disableFileAccess: true, disableUrlAccess: true }),
    ping: () => transport.verify(),
    close: () => transport.close(),
  };
}
