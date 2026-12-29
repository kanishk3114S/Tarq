const STYLE = `
body{margin:0 auto;max-width:46rem;padding:2rem 1.25rem 4rem;background:#fff;color:#16181d;font:1.0625rem/1.6 system-ui,sans-serif}
h1{font-size:2rem;line-height:1.2}h2{margin-top:3rem;font-size:1.5rem}h3{margin-top:2rem;font-size:1.15rem}
dl{display:grid;grid-template-columns:minmax(8rem,12rem) 1fr;gap:.25rem 1rem}dt{color:#555b66}dd{margin:0;overflow-wrap:anywhere}
blockquote{margin:.75rem 0;padding-left:1rem;border-left:3px solid #c3c8d1;white-space:pre-wrap;overflow-wrap:anywhere}
.who{margin:1rem 0 0;font-weight:600}.quiet{color:#555b66}audio{width:100%;margin-top:.5rem}
table{border-collapse:collapse;width:100%}th,td{padding:.35rem .75rem .35rem 0;text-align:left;border-bottom:1px solid #dfe2e8}
@media (max-width:30rem){dl{grid-template-columns:1fr}dd{margin-bottom:.5rem}}`;
const SPEAKERS = { user: 'You', opponent: 'Opponent', agent_a: 'Agent A', agent_b: 'Agent B', moderator: 'Moderator' };

/** Everything a person or a model wrote goes through here. @param {unknown} value */
const escape = (value) =>
  String(value).replace(/[&<>"'`]/g, (character) => `&#${/** @type {number} */ (character.codePointAt(0))};`);
const day = (value) => (value ? new Date(value).toISOString().slice(0, 16).replace('T', ' ') : 'Not set');
const shown = (value) => {
  if (value === null || value === undefined || value === '') return 'Not set';
  if (value instanceof Date) return day(value);
  if (value === true || value === false) return value ? 'Yes' : 'No';
  if (Array.isArray(value)) return value.length ? value.map(shown).join(', ') : 'None';
  return String(value);
};
const words = (key) => {
  const text = key.replaceAll('_', ' ');
  return text[0].toUpperCase() + text.slice(1);
};
const list = (values) =>
  `<dl>${Object.entries(values)
    .map(([key, value]) => `<dt>${escape(words(key))}</dt><dd>${escape(shown(value))}</dd>`)
    .join('')}</dl>`;
const table = (heads, rows) =>
  rows.length
    ? `<table><thead><tr>${heads.map((head) => `<th scope="col">${escape(head)}</th>`).join('')}</tr></thead><tbody>${rows
        .map((row) => `<tr>${row.map((cell) => `<td>${escape(shown(cell))}</td>`).join('')}</tr>`)
        .join('')}</tbody></table>`
    : '<p class="quiet">None.</p>';

function reportOf(report) {
  const { result } = report;
  if (!result?.report) return `<p class="quiet">Report: ${escape(words(report.status))}.</p>`;
  const { verdict, next_step: next, strongest, weakest = [] } = result.report;
  return `<h3>Report</h3>
<p>${escape(verdict ?? '')}</p>
${list({ score: result.overall, level: result.level_name, scored_by: report.evaluator_version })}
${table(
  ['Part', 'Level', 'Points'],
  (result.criteria ?? []).map(({ name, key, level, score }) => [name ?? words(key), level, score]),
)}
${strongest ? `<blockquote>${escape(strongest.quote.text)}</blockquote><p><b>What worked:</b> ${escape(strongest.why_it_worked)}</p>` : ''}
${weakest
  .map(
    (item) => `<blockquote>${escape(item.quote?.text ?? '')}</blockquote><p>${escape(item.weakness ?? '')}</p>
<p><b>Stronger:</b> ${escape(item.stronger_version ?? '')}</p>`,
  )
  .join('')}
${next ? `<p><b>Next step:</b> ${escape(next.instruction)}</p>` : ''}`;
}

function debateOf(debate, data, files) {
  const of = (rows) => rows.filter(({ debate_id: id }) => id === debate.id);
  const soundsOf = (turnId) => data.recordings.filter((row) => row.turn_id === turnId && files.has(row.id));
  const said = of(data.turns)
    .filter(({ content }) => content)
    .toSorted((a, b) => a.sequence_number - b.sequence_number)
    .map(
      (turn) => `<p class="who">${escape(SPEAKERS[turn.participant] ?? turn.participant)}</p>
<blockquote lang="${escape(debate.language)}">${escape(turn.content)}</blockquote>
${soundsOf(turn.id)
  .map((row) => `<audio controls preload="none" src="${escape(files.get(row.id))}"></audio>`)
  .join('')}`,
    )
    .join('');
  const repairs = of(data.repairs)
    .filter(({ text }) => text)
    .map(
      (row) => `<blockquote lang="${escape(debate.language)}">${escape(row.text)}</blockquote>
<p class="quiet">${escape(words(row.criterion))}: level ${escape(shown(row.level_before))} to ${escape(shown(row.level_after))}. ${escape(row.comment ?? '')}</p>`,
    )
    .join('');
  return `<section><h2 id="${escape(debate.id)}">${escape(debate.topic.proposition)}</h2>
${list({ mode: debate.mode.toUpperCase(), your_side: debate.user_position, status: debate.status, language: debate.language, difficulty: debate.difficulty, made: day(debate.created_at) })}
<h3>What was said</h3>${said || '<p class="quiet">Nothing was said.</p>'}
${of(data.reports).map(reportOf).join('')}
${repairs ? `<h3>Second tries</h3>${repairs}` : ''}</section>`;
}

/**
 * The same data as a page that opens anywhere, without a connection and without scripts.
 * @param {any} data @param {Map<string, string>} files Recording id to its file in the archive. @param {{madeAt: Date, leftOut: number}} about
 */
export function pageOf(data, files, { madeAt, leftOut }) {
  const profile = Object.fromEntries(
    Object.entries(data.profile).filter(([key]) => !['settings', 'onboarding'].includes(key)),
  );
  const { settings } = data.profile;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; media-src 'self' file:">
<meta name="referrer" content="no-referrer"><title>Your TARQ data</title><style>${STYLE}</style></head><body>
<h1>Your TARQ data</h1>
<p>Made on ${escape(day(madeAt))} UTC. Everything on this page is also in <code>data.json</code>, with more detail, for a computer to read.</p>
${leftOut ? `<p><b>${leftOut === 1 ? '1 recording' : `${leftOut} recordings`} did not fit in this file.</b> You can still play what is missing in TARQ.</p>` : ''}
<h2>Profile</h2>${list(profile)}
<h2>Settings</h2>${Object.entries(settings ?? {})
    .map(([name, values]) => `<h3>${escape(words(name))}</h3>${list(values)}`)
    .join('')}
<h2>What you agreed to</h2>${table(
    ['What', 'Answer', 'When'],
    data.consents.map((row) => [words(row.purpose), row.granted, day(row.created_at)]),
  )}
<h2>Progress</h2>${data.statistics.map((row) => list({ scored_debates: row.scored_debates, minutes_spoken: Math.round(row.speaking_ms / 60_000), arguments_repaired: row.repairs_landed, days_practised: row.days })).join('') || '<p class="quiet">None yet.</p>'}
${table(
  ['Skill', 'Score', 'Mode', 'When'],
  data.skill_scores.map((row) => [words(row.skill), row.score, row.mode.toUpperCase(), day(row.scored_at)]),
)}
<h3>Achievements</h3>${table(
    ['Which', 'When'],
    data.achievements.map((row) => [words(row.achievement_code), day(row.unlocked_at)]),
  )}
<h2>Messages</h2>${table(
    ['What', 'About', 'When'],
    data.notifications.map((row) => [words(row.type), row.title, day(row.created_at)]),
  )}
<h2>Where you signed in</h2>${table(
    ['Device', 'Country', 'Last used'],
    data.sessions.map((row) => [row.device, row.country, day(row.last_used_at)]),
  )}
${data.debates.map((debate) => debateOf(debate, data, files)).join('\n')}
</body></html>`;
}
