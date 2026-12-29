# ADR-0028: Accounts and sessions

Status: accepted

## Decisions

- **An address that already has an account takes the same path at sign-up**: same answer, same limits, a pending record and a code that is never sent. The owner gets an email that they already have an account. Unknown addresses at sign-in and reset get an email job that is thrown away. So nothing says who is registered.
- **Refresh tokens are `family.random.stamp`.** The stamp proves we made it. Any old token of a family is then recognised, not only the one before, and a made-up token cannot end somebody's session (AUTH-11).
- **One document per sign-in.** Refreshing changes it. The token before works for 10 seconds and only gives an access token, never a second cookie (AUTH-12).
- **The session is read from MongoDB on every request.** One extra read by id, and in return "sign out everywhere" works at once and not after ten minutes.
- **After five wrong passwords one try every 30 seconds counts, right or wrong.** A try counts before the password is looked at, so many at once do not slip through. Nobody is locked out: a code always works (AUTH-08). Known cost: somebody can slow down password sign-in for an address they know.
- **Email jobs carry one encrypted message.** Sent ones are deleted at once, failed ones lose the message (JOB-02).
- **Deletion**: seven days, cancelled by signing in. Every module registers how it deletes its part. The user goes last, so a crash resumes. What stays is one row with a pseudonym, so a restored backup can have the deletion applied again (PRD 53.5).
- The cookie has `Secure` whenever the API address is https, and is then called `__Secure-tarq_refresh`. Staging and production refuse to start with http.

## Limits to know

- The list of common passwords (`common-passwords.txt`) was written by hand, about 540 entries, plus rules for repeats, runs, years at the end and look-alike letters. A breach list is much longer, but most of its first 10,000 entries are shorter than our minimum of 10 characters and are refused by length already. Phase 8 kept the list, and added that a common word said twice (`monkeymonkey`) counts as that word. No file was downloaded.
- The new-device email names the device, not the place: that needs a location database (PRD 18.4 asks for an approximate place).
