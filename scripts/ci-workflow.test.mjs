import { test } from 'node:test';
import assert from 'node:assert';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const WORKFLOWS = join(here, '..', '.github', 'workflows');
const readCi = () => readFileSync(join(WORKFLOWS, 'ci.yml'), 'utf8');

/** Texto do workflow antes da secao `jobs:`. */
function topLevel(text) {
  const lines = text.split(/\r?\n/);
  const start = lines.indexOf('jobs:');
  assert.ok(start >= 0, 'secao jobs: ausente');
  return lines.slice(0, start).join('\n');
}

test('C3211 ci.yml: push only on dev, pull_request on dev and main, workflow_call present', () => {
  const top = topLevel(readCi());
  assert.match(top, /^ {2}push:\n {4}branches: \[ dev \]$/m, 'on.push.branches deve ser so dev');
  assert.match(top, /^ {2}pull_request:\n {4}branches: \[ main, dev \]$/m, 'on.pull_request.branches deve cobrir main e dev');
  assert.match(top, /^ {2}workflow_call:\s*$/m, 'workflow_call ausente');
});

test('C3211 ci.yml: audit is runtime only (--omit=dev --audit-level=high) and no audit-ci anywhere in the workflows', () => {
  const text = readCi();
  assert.match(text, /npm audit --omit=dev --audit-level=high\s*$/m, 'audit de runtime ausente');
  assert.doesNotMatch(text, /npm audit (?!--omit=dev --audit-level=high)/, 'npm audit fora do padrao --omit=dev --audit-level=high');
  for (const f of readdirSync(WORKFLOWS).filter((n) => /\.ya?ml$/.test(n))) {
    assert.doesNotMatch(readFileSync(join(WORKFLOWS, f), 'utf8'), /audit-ci/, `${f} usa audit-ci`);
  }
});

test('ci.yml has concurrency, timeout-minutes in every job and persist-credentials: false on every checkout', () => {
  const text = readCi();
  assert.match(topLevel(text), /^concurrency:\n {2}group: ci-\$\{\{ github\.workflow \}\}-\$\{\{ github\.ref \}\}$/m);
  const jobsText = text.split(/\r?\n/).slice(text.split(/\r?\n/).indexOf('jobs:') + 1);
  const runsOn = jobsText.filter((l) => /^ {4}runs-on:/.test(l)).length;
  const timeouts = jobsText.filter((l) => /^ {4}timeout-minutes: \d+$/.test(l)).length;
  assert.ok(runsOn >= 3 && runsOn === timeouts, 'todo job precisa de timeout-minutes');
  const checkouts = text.split('actions/checkout@').length - 1;
  assert.strictEqual(text.split('persist-credentials: false').length - 1, checkouts, 'checkout sem persist-credentials: false');
});

/** Bloco de cada job (chave com 2 espacos de indentacao) sob `jobs:`. */
function jobBlocks(text) {
  const lines = text.split(/\r?\n/);
  const blocks = {};
  let current = null;
  for (const line of lines.slice(lines.indexOf('jobs:') + 1)) {
    if (/^\S/.test(line)) break;
    const header = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(line);
    if (header) {
      current = header[1];
      blocks[current] = [];
    } else if (current) {
      blocks[current].push(line);
    }
  }
  return Object.fromEntries(Object.entries(blocks).map(([name, body]) => [name, body.join('\n')]));
}

test('ci.yml cancels in-progress runs only on pull_request (never a literal true)', () => {
  const top = topLevel(readCi());
  assert.match(top, /^ {2}cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}$/m);
  assert.doesNotMatch(top, /cancel-in-progress: true/);
});

test('ci.yml weekly schedule runs only the audit job', () => {
  const jobs = jobBlocks(readCi());
  assert.deepEqual(Object.keys(jobs).sort(), ['audit', 'build', 'test']);
  for (const name of ['test', 'build']) {
    assert.match(jobs[name], /^ {4}if: github\.event_name != 'schedule'$/m, `job ${name} roda no cron`);
  }
  assert.doesNotMatch(jobs.audit, /^ {4}if:/m, 'audit precisa rodar no cron');
  assert.match(jobs.audit, /run: npm ci --ignore-scripts$/m, 'audit instala sem scripts de ciclo de vida');
});

test('ci.yml exists next to publish.yml', () => {
  assert.ok(existsSync(join(WORKFLOWS, 'ci.yml')));
  assert.ok(existsSync(join(WORKFLOWS, 'publish.yml')));
});
