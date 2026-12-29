import { clock, longDate } from '../../lib/format.js';
import app from '../../messages/app.en.json';
import messages from '../../messages/room.en.json';
import { speakerName } from '../room/speakers.js';

const { report: copy } = messages;

/** @param {Blob} blob @param {string} name */
export function save(blob, name) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

export const nameFor = (debate, ending) =>
  `tarq-${debate.topic.title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .slice(0, 40)}.${ending}`;

/** The debate and its report as plain text, to keep or to send to somebody (HIST-03). @param {any} data @param {any[]} lines */
export function textOf({ debate, evaluation }, lines) {
  const { report } = evaluation;
  const said = lines.map(({ participant, seconds, text }) =>
    [
      seconds === null ? '' : `[${clock(seconds)}] `,
      debate.mode === 'solo' ? '' : `${speakerName(participant)}: `,
      text,
    ].join(''),
  );
  const head = [
    debate.topic.proposition,
    `${app.debate.side}: ${app.sides[debate.user_position]}`,
    longDate(debate.started_at),
  ];
  if (!report) return [...head, '', copy.transcript, ...said].join('\r\n');
  return [
    ...head,
    '',
    `${evaluation.overall} / 96, ${evaluation.level_name}`,
    report.verdict,
    '',
    copy.next,
    report.next_step.instruction,
    ...(report.strongest
      ? ['', copy.strongest, `"${report.strongest.quote.text}"`, report.strongest.why_it_worked]
      : []),
    ...(report.weakest.length ? ['', copy.weakest] : []),
    ...report.weakest.flatMap((weak) => [
      `"${weak.quote.text}"`,
      weak.weakness,
      weak.why_it_matters,
      `${copy.suggestion}: ${weak.stronger_version}`,
      '',
    ]),
    copy.criteria,
    ...evaluation.criteria.map(
      ({ name, level_name: level, reason }) => `${name}: ${level ?? copy.noScore}. ${reason ?? ''}`,
    ),
    '',
    copy.transcript,
    ...said,
    '',
    `${copy.evaluator} ${evaluation.evaluator_version}`,
  ].join('\r\n');
}
