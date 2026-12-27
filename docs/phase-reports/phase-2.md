# Phase 2: Accounts

**State: built and tested on this computer.** Nothing is deployed. Email goes to a local mailbox, pictures to local storage.

## Gate (PRD 59, Phase 2)

| Item                                                         | State                                                                             |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| Journey 1, up to onboarding                                  | Passes in a real browser, desktop and phone size                                  |
| Journey 9, sign out everywhere                               | Passes with two browsers                                                          |
| Parallel code attempts, token reuse, two tabs refreshing     | Pass: api tests with real Redis and MongoDB, browser test with two tabs           |
| Registration does not tell whether an address has an account | Passes: same status, same body, similar time. The difference is only in the email |
| Deletion leaves nothing behind                               | Passes for every collection so far, and for pictures                              |

## What works

- **Register, sign in, reset** (AUTH-01 to 15): password or six-digit code. A user exists only after the code is right.
- **Sessions**: the access token lives in memory only, the refresh token in a cookie no script can read. Tabs share one session and take turns renewing it. A session that ends asks for a sign-in on top of the page, so nothing typed is lost.
- **First questions** (ONB-01, 02): four, all skippable, saved one by one. They end with a fitting debate.
- **Settings** (SET-01, 02, REC-02): changes show at once and go back if saving fails. Consents are separate and off.
- **Deleting an account**: a code, seven days to cancel by signing in, then everything goes.

Decisions are in [ADR-0028](../adr/ADR-0028-accounts.md). Pictures of every screen are in [screenshots/phase-2-3](screenshots/phase-2-3/).

## Found and fixed on the way

- The general request limit counted everyone behind one address together. Now it counts per user, as PRD 41.1 says.
- On phones the navigation sat at the top of the page instead of the bottom.
- Checkboxes were drawn round and looked like radio buttons.
- The privacy page still said that there are no accounts.

## Not done

- Sending real email: NOT DONE — BLOCKED ON an email provider account and a domain.
- Terms and privacy text: NOT DONE — BLOCKED ON a lawyer. Both pages say "Draft".
- Real phones and screen readers: NOT DONE — BLOCKED ON devices. Checked in Chromium at phone size, and with axe.
- Audio, notification, caption and talk settings, export, deleting recordings: they arrive with the features they control (Phase 4 and 7). The screens do not show them.
- The list of common passwords has about 540 entries, written by hand. Before release, check against a real breach list.
- The new-device email and the session list name the device, not a place.
