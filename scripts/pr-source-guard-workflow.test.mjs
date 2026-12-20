import { test } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const WORKFLOW = join(here, '..', '.github', 'workflows', 'pr-source-guard.yml');

const readLines = () => readFileSync(WORKFLOW, 'utf8').split(/\r?\n/);

/** Linhas sem comentario de linha inteira e sem linhas em branco. */
const code = (lines) => lines.filter((l) => l.trim() !== '' && !/^\s*#/.test(l));

/** Filhos (indentacao maior) do bloco `<key>:` de nivel de workflow. */
function topBlock(key) {
  const lines = code(readLines());
  const i = lines.findIndex((l) => l === `${key}:`);
  assert.ok(i >= 0, `bloco ${key}: ausente`);
  const out = [];
  for (const l of lines.slice(i + 1)) {
    if (/^\S/.test(l)) break;
    out.push(l);
  }
  return out;
}

/** Passos do job: `{ name, body }` por item de lista com 6 espacos de indentacao. */
function parseSteps() {
  const lines = code(readLines());
  const start = lines.indexOf('jobs:');
  assert.ok(start >= 0, 'secao jobs: ausente');
  const steps = [];
  for (const l of lines.slice(start + 1)) {
    const header = /^ {6}- name:\s*(.+?)\s*$/.exec(l);
    if (header) steps.push({ name: header[1], lines: [l] });
    else if (steps.length > 0) steps[steps.length - 1].lines.push(l);
  }
  return steps.map((s) => ({ name: s.name, body: s.lines.join('\n') }));
}

/** Corpo de `run:` de um passo (so a linha `run:` e o que vem depois dela). */
function runBody(step) {
  const lines = step.body.split('\n');
  const i = lines.findIndex((l) => /^ {8}run:/.test(l));
  return i < 0 ? '' : lines.slice(i).join('\n');
}

test('C2547 on has only the pull_request_target trigger (no pull_request key)', () => {
  const keys = topBlock('on')
    .filter((l) => /^ {2}\S/.test(l))
    .map((l) => /^ {2}([A-Za-z_]+):/.exec(l)?.[1]);
  assert.deepStrictEqual(keys, ['pull_request_target']);
});

test('C2548 checkout has no ref and nothing references the pull request head', () => {
  const checkouts = parseSteps().filter((s) => /uses:\s*actions\/checkout@/.test(s.body));
  assert.ok(checkouts.length >= 1, 'passo actions/checkout ausente');
  for (const s of checkouts) {
    assert.doesNotMatch(s.body, /^\s*ref:/m, `checkout "${s.name}" tem ref:`);
    assert.doesNotMatch(s.body, /github\.event\.pull_request\.head/, `checkout "${s.name}" usa o head do PR`);
  }
});

test('checkout does not persist the token (persist-credentials: false)', () => {
  const checkouts = parseSteps().filter((s) => /uses:\s*actions\/checkout@/.test(s.body));
  assert.ok(checkouts.length >= 1, 'passo actions/checkout ausente');
  for (const s of checkouts) {
    assert.match(s.body, /^\s*persist-credentials:\s*false\s*$/m, `checkout "${s.name}" sem persist-credentials: false`);
  }
});

test('C2549 no step installs dependencies or runs npx', () => {
  for (const s of parseSteps()) {
    assert.doesNotMatch(
      runBody(s),
      /\b(npm\s+(ci|install|i|add)|npx|yarn|pnpm|bun\s+(install|add))\b/,
      `passo "${s.name}" instala dependencias ou roda npx`,
    );
  }
});

test('C2550 permissions is exactly contents: read, at workflow level only', () => {
  assert.deepStrictEqual(topBlock('permissions'), ['  contents: read']);
  const jobsText = code(readLines())
    .slice(code(readLines()).indexOf('jobs:'))
    .join('\n');
  assert.doesNotMatch(jobsText, /^ {4}permissions:/m, 'job nao deve elevar permissions');
});

test('C2551 no run interpolates the head; HEAD_REF, BASE_REF, HEAD_REPO and BASE_REPO arrive through env', () => {
  const steps = parseSteps();
  for (const s of steps) {
    const body = runBody(s);
    assert.doesNotMatch(body, /github\.head_ref/, `passo "${s.name}" interpola github.head_ref no run`);
    assert.doesNotMatch(body, /github\.event\.pull_request\.head/, `passo "${s.name}" interpola o head no run`);
  }
  const validate = steps.find((s) => s.name === 'Validate PR source');
  assert.ok(validate, 'passo Validate PR source ausente');
  for (const name of ['HEAD_REF', 'BASE_REF', 'HEAD_REPO', 'BASE_REPO']) {
    assert.match(validate.body, new RegExp(`^ {10}${name}: \\$\\{\\{ .+ \\}\\}$`, 'm'), `env ${name} ausente`);
  }
});

test('C2552 the job is named pr-source-guard and runs exactly node scripts/check-pr-source.mjs', () => {
  const lines = code(readLines());
  const jobsIdx = lines.indexOf('jobs:');
  const jobKeys = lines.slice(jobsIdx + 1).filter((l) => /^ {2}[A-Za-z0-9_-]+:\s*$/.test(l));
  assert.deepStrictEqual(jobKeys, ['  pr-source-guard:']);
  assert.ok(lines.includes('    name: pr-source-guard'), 'name do job diferente de pr-source-guard');
  const runs = parseSteps()
    .map((s) => s.body.split('\n').find((l) => /^ {8}run:/.test(l)))
    .filter(Boolean);
  assert.deepStrictEqual(runs, ['        run: node scripts/check-pr-source.mjs']);
});

test('C2553 trigger filters branches to main and covers opened, synchronize, reopened and edited', () => {
  const on = topBlock('on').join('\n');
  assert.match(on, /^ {4}branches: \[main\]$/m);
  const types = /^ {4}types: \[(.+)\]$/m.exec(on);
  assert.ok(types, 'types: ausente');
  assert.deepStrictEqual(
    types[1].split(',').map((t) => t.trim()).sort(),
    ['edited', 'opened', 'reopened', 'synchronize'],
  );
});

test('C2554 every action is pinned by a 40-hex SHA, never a movable tag', () => {
  const uses = code(readLines()).filter((l) => /^\s*(- )?uses:/.test(l));
  assert.ok(uses.length >= 2, 'actions ausentes');
  for (const l of uses) {
    assert.match(l, /uses:\s*[\w./-]+@[0-9a-f]{40}(\s|$)/, `action sem pin por SHA: ${l.trim()}`);
  }
});
