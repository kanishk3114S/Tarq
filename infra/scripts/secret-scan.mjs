/**
 * Looks for credentials in project files. CI also runs Gitleaks over the whole history: this is the quick local check.
 * Prints the file, line and kind only, never the value.
 */
import { projectFiles, read, size } from './files.mjs';

const RULES = {
  'private key': /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/,
  'AWS key': /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/,
  'provider key': /\b(?:sk|pk|rk)[-_](?:live|proj|ant|or|lf)[-_][\w-]{16,}/,
  'Google key': /\bAIza[\w-]{35}\b/,
  'GitHub token': /\b(?:gh[pousr]_\w{36,}|github_pat_\w{40,})/,
  'Slack token': /\bxox[abprs]-[\w-]{10,}/,
  'LangSmith key': /\blsv2_\w{2}_\w{20,}/,
  'signed token': /\beyJ[\w-]{15,}\.eyJ[\w-]{15,}\.[\w-]{15,}/,
  'password in an address': /\b(?:mongodb(?:\+srv)?|rediss?|smtps?|https?):\/\/[^\s:/@'"`<{$]+:[^\s:/@'"`<{$]{6,}@/,
};
const found = [];
let checked = 0;
for (const path of projectFiles()) {
  // The local .env is meant to hold local secrets and is ignored by git.
  if (/(^|\/)\.env$/.test(path) || /\.(woff2|png|webp|ico|pdf)$/.test(path) || size(path) > 5_000_000) continue;
  checked += 1;
  read(path)
    .split('\n')
    .forEach((line, index) => {
      if (line.includes('secret-scan: test value')) return;
      for (const [kind, pattern] of Object.entries(RULES))
        if (pattern.test(line)) found.push(`${path}:${index + 1}: looks like a ${kind}`);
    });
}
if (found.length) {
  console.error(found.join('\n'));
  process.exit(1);
}
console.log(`Secret check: ${checked} files, nothing found.`);
