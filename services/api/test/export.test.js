import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, inflateRawSync } from 'node:zlib';
import { expect, test } from 'vitest';
import { pageOf } from '../src/modules/exports/page.js';
import { createZip } from '../src/platform/zip.js';
import { unzip } from './unzip.js';

test('the archive is a real zip file: names, sizes and checksums are right', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'tarq-zip-'));
  try {
    const path = join(folder, 'a.zip');
    const zip = await createZip(path);
    const text = Buffer.from('नमस्ते '.repeat(500));
    await zip.add('data.json', text);
    await zip.add('recordings/one.webm', Buffer.from([1, 2, 3]), { compress: false });
    const size = await zip.finish();
    const bytes = await readFile(path);
    expect(bytes.length).toBe(size);
    expect(size).toBeLessThan(text.length);
    const files = unzip(bytes);
    expect(Array.from(files.keys())).toEqual(['data.json', 'recordings/one.webm']);
    expect(files.get('data.json').equals(text)).toBe(true);
    expect(files.get('recordings/one.webm')).toEqual(Buffer.from([1, 2, 3]));
    // The first entry, read by hand as any other program would.
    const packed = bytes.subarray(30 + 9, 30 + 9 + bytes.readUInt32LE(18));
    expect(crc32(inflateRawSync(packed))).toBe(bytes.readUInt32LE(14));
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test.each(['../up.txt', '/root.txt', 'a//b', 'C:\\x', '..', ''])(
  'the archive refuses the file name "%s"',
  async (name) => {
    const folder = await mkdtemp(join(tmpdir(), 'tarq-zip-'));
    const zip = await createZip(join(folder, 'a.zip'));
    await expect(zip.add(name, Buffer.from('x'))).rejects.toThrow('safe file name');
    await zip.abandon();
    await rm(folder, { recursive: true, force: true });
  },
);

test('nothing a person or a model wrote becomes part of the page (SEC-03)', () => {
  const evil = `"><script>alert(1)</script><img src=x onerror='a()'>\``;
  const id = 'dbt_1';
  const data = {
    profile: { name: evil, bio: evil, settings: { debate: { difficulty: evil } } },
    consents: [{ purpose: 'improvement', granted: false, created_at: new Date() }],
    sessions: [{ device: evil, country: evil, last_used_at: new Date() }],
    debates: [
      {
        id,
        mode: 'duo',
        language: evil,
        topic: { proposition: evil },
        user_position: evil,
        status: 'completed',
        difficulty: evil,
        created_at: new Date(),
      },
    ],
    turns: [{ id: 'trn_1', debate_id: id, sequence_number: 1, participant: evil, content: evil }],
    reports: [
      {
        debate_id: id,
        status: 'ready',
        evaluator_version: evil,
        result: {
          overall: 50,
          level_name: evil,
          criteria: [{ key: 'logic', name: evil, level: 3, score: 5 }],
          report: {
            verdict: evil,
            strongest: { quote: { text: evil }, why_it_worked: evil },
            next_step: { criterion: 'logic', instruction: evil },
            weakest: [{ quote: { text: evil }, weakness: evil, stronger_version: evil }],
          },
        },
      },
    ],
    repairs: [{ debate_id: id, text: evil, criterion: 'logic', level_before: 1, level_after: 2, comment: evil }],
    skill_scores: [],
    statistics: [],
    achievements: [],
    notifications: [{ type: 'report_ready', title: evil, created_at: new Date() }],
    recordings: [{ id: 'rec_1', turn_id: 'trn_1' }],
  };
  const page = pageOf(data, new Map([['rec_1', `recordings/${evil}`]]), { madeAt: new Date(), leftOut: 0 });
  expect(page).not.toMatch(/<script|<img|onerror='/i);
  expect(page).toContain('&#60;script&#62;');
  expect(page).toContain("default-src 'none'");
});
