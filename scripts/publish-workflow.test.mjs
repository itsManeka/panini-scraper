import { test } from 'node:test';
import assert from 'node:assert';
import process from 'node:process';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const WORKFLOW = join(here, '..', '.github', 'workflows', 'publish.yml');

/** Texto do workflow antes da secao `jobs:` (permissoes de nivel de workflow). */
function topLevel(text) {
  const lines = text.split(/\r?\n/);
  const start = lines.indexOf('jobs:');
  assert.ok(start >= 0, 'secao jobs: ausente');
  return lines.slice(0, start).join('\n');
}

/** Divide `jobs:` em blocos por job (chave com 2 espacos de indentacao). */
function parseJobs(text) {
  const lines = text.split(/\r?\n/);
  const start = lines.indexOf('jobs:');
  assert.ok(start >= 0, 'secao jobs: ausente');
  const blocks = {};
  let current = null;
  for (const line of lines.slice(start + 1)) {
    if (/^\S/.test(line)) break;
    const header = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(line);
    if (header) {
      current = header[1];
      blocks[current] = [];
      continue;
    }
    if (current) blocks[current].push(line);
  }
  return Object.fromEntries(Object.entries(blocks).map(([name, body]) => [name, body.join('\n')]));
}

/** Bloco `permissions:` de um job (4 espacos, filhos com 6). Vazio se o job nao declara. */
function jobPermissions(job) {
  const lines = job.split('\n');
  const i = lines.findIndex((l) => /^ {4}permissions:\s*$/.test(l));
  if (i < 0) return '';
  const out = [];
  for (const line of lines.slice(i + 1)) {
    if (!/^ {6}\S/.test(line)) break;
    out.push(line);
  }
  return out.join('\n');
}

/** Passos do job: `{ name, body }` por item de lista com 4 espacos de indentacao. */
function parseSteps(job) {
  const steps = [];
  for (const line of job.split('\n')) {
    const header = /^ {4}- name:\s*(.+?)\s*$/.exec(line);
    if (header) {
      steps.push({ name: header[1], lines: [line] });
    } else if (steps.length > 0) {
      steps[steps.length - 1].lines.push(line);
    }
  }
  return steps.map((s) => ({ name: s.name, body: s.lines.join('\n') }));
}

const readWorkflow = () => readFileSync(WORKFLOW, 'utf8');

function stepIndex(steps, name) {
  const i = steps.findIndex((s) => s.name === name);
  assert.ok(i >= 0, `passo "${name}" ausente no job publish`);
  return i;
}

test('C2422 id-token write only in publish job; workflow level is contents read only', () => {
  const text = readWorkflow();
  const jobs = parseJobs(text);
  assert.match(jobPermissions(jobs.publish), /^ {6}id-token: write$/m);
  const top = topLevel(text);
  assert.doesNotMatch(top, /id-token/);
  assert.doesNotMatch(top, /packages:/);
  assert.doesNotMatch(top, /actions:/);
  assert.doesNotMatch(top, /contents: write/);
  assert.match(top, /^permissions:\n {2}contents: read\s*$/m);
  for (const [name, body] of Object.entries(jobs)) {
    if (name !== 'publish') assert.doesNotMatch(body, /id-token/, `job ${name} nao deve ter id-token`);
  }
});

test('C2423 file carries neither NPM_TOKEN nor NODE_AUTH_TOKEN', () => {
  const text = readWorkflow();
  const publishStep = parseSteps(parseJobs(text).publish).find((s) => s.name === 'Publish to npm');
  assert.ok(publishStep, 'passo Publish to npm ausente');
  assert.doesNotMatch(publishStep.body, /NPM_TOKEN/);
  assert.doesNotMatch(publishStep.body, /NODE_AUTH_TOKEN/);
  assert.doesNotMatch(text, /NPM_TOKEN/);
  assert.doesNotMatch(text, /NODE_AUTH_TOKEN/);
});

test('C2424 publish precedes tag precedes release; tag and release only when should_publish is true', () => {
  const steps = parseSteps(parseJobs(readWorkflow()).publish);
  const publish = stepIndex(steps, 'Publish to npm');
  const tag = stepIndex(steps, 'Create and push tag');
  const release = stepIndex(steps, 'Create GitHub Release');
  assert.ok(publish < tag, 'Publish to npm deve vir antes da tag');
  assert.ok(tag < release, 'tag deve vir antes do Create GitHub Release');

  const cond = "      if: steps.check_version.outputs.should_publish == 'true'";
  for (const i of [publish, tag, release]) {
    assert.ok(steps[i].body.split('\n').includes(cond), `passo "${steps[i].name}" sem a condicao should_publish == 'true'`);
  }

  assert.match(steps[release].body, /gh release view "\$TAG"/, 'Create GitHub Release sem gh release view (idempotencia)');
  assert.match(steps[tag].body, /already exists, skipping tag creation/, 'tag perdeu o "ja existe, pula"');
});

test('C2425 publish job keeps needs, push-on-main if, exact npm, ignore-scripts, provenance and environment', () => {
  const job = parseJobs(readWorkflow()).publish;
  const lines = job.split('\n');
  assert.ok(lines.includes('    needs: ci'), 'needs: ci alterado ou ausente');
  assert.ok(
    lines.includes("    if: github.event_name == 'push' && github.ref == 'refs/heads/main'"),
    'if: de push em main alterado ou ausente',
  );
  assert.ok(lines.includes('    environment: npm-publish'), 'environment: npm-publish ausente');
  assert.ok(lines.some((l) => /npm install -g npm@11\.21\.3\s*$/.test(l)), 'npm@11.21.3 exato ausente');
  assert.ok(lines.some((l) => /npm ci --ignore-scripts\s*$/.test(l)), 'npm ci --ignore-scripts ausente');
  const publishLine = lines.find((l) => /npm publish\b/.test(l));
  assert.ok(publishLine, 'npm publish ausente');
  assert.match(publishLine, /--provenance/);
  assert.match(publishLine, /--access public/);
});

test('publish job runs no repo scripts with id-token: no test re-run, publish and pack with --ignore-scripts', () => {
  const job = parseJobs(readWorkflow()).publish;
  assert.doesNotMatch(job, /npm run test/, 'job publish nao deve rodar testes (o job test ja e exigido por needs)');
  const lines = job.split('\n');
  const publishLine = lines.find((l) => /npm publish\b/.test(l));
  assert.match(publishLine, /--ignore-scripts/, 'npm publish sem --ignore-scripts');
  const packLines = lines.filter((l) => /\bnpm pack\b/.test(l));
  assert.ok(packLines.length > 0, 'npm pack ausente');
  for (const l of packLines) assert.match(l, /--ignore-scripts/, 'npm pack sem --ignore-scripts');
});

test('C2471 publish.yml has no npm view and the publish job keeps id-token, environment and provenance', () => {
  const text = readWorkflow();
  assert.doesNotMatch(text, /npm view/, 'npm view nao pode decidir o release');
  const jobs = parseJobs(text);
  const job = jobs.publish;
  assert.match(jobPermissions(job), /^ {6}id-token: write$/m);
  assert.match(jobPermissions(job), /^ {6}contents: write$/m);
  assert.ok(job.split('\n').includes('    environment: npm-publish'), 'environment: npm-publish ausente');
  assert.ok(
    job.split('\n').some((l) => /npm publish --provenance --access public --ignore-scripts\s*$/.test(l)),
    'npm publish --provenance --access public ausente',
  );
  const steps = parseSteps(job);
  const decide = steps[stepIndex(steps, 'Decide release by tag')];
  assert.match(decide.body, /id: check_version/);
  assert.match(decide.body, /read-changelog-version\.mjs CHANGELOG\.md --existing-tag-sha/);
  assert.match(decide.body, /\[ "\$ACTION" = "create" \]/);
  assert.match(decide.body, /git ls-remote --tags origin "refs\/tags\/\$\{TAG\}\^\{\}"/);
  assert.match(decide.body, /git ls-remote --tags origin "refs\/tags\/\$\{TAG\}"/);
});

test('C2472 publish runs only on push to main, gated by the ci job (needs: ci)', () => {
  const text = readWorkflow();
  const top = topLevel(text);
  assert.match(top, /^ {2}push:\n {4}branches: \[ main \]$/m, 'on.push.branches deve ser so main');
  assert.doesNotMatch(top, /pull_request/, 'publish.yml nao pode ter gatilho de pull_request');
  const jobs = parseJobs(text);
  const lines = jobs.publish.split('\n');
  assert.ok(
    lines.includes("    if: github.event_name == 'push' && github.ref == 'refs/heads/main'"),
    'if: de push em main alterado ou ausente',
  );
  assert.ok(lines.includes('    needs: ci'), 'needs do publish alterado');
});

test('C3210 publish.yml has only the ci (workflow_call) and publish jobs, no matrix, no pull_request; needs ci; environment npm-publish', () => {
  const text = readWorkflow();
  const jobs = parseJobs(text);
  assert.deepStrictEqual(Object.keys(jobs).sort(), ['ci', 'publish']);
  assert.ok(jobs.ci.split('\n').includes('    uses: ./.github/workflows/ci.yml'), 'job ci deve chamar ./.github/workflows/ci.yml');
  assert.doesNotMatch(text, /matrix/, 'publish.yml nao pode ter matriz');
  assert.doesNotMatch(topLevel(text), /pull_request/, 'publish.yml nao pode ter gatilho de pull_request');
  assert.ok(jobs.publish.split('\n').includes('    needs: ci'), 'publish sem needs: ci');
  assert.ok(jobs.publish.split('\n').includes('    environment: npm-publish'), 'environment: npm-publish ausente');
  assert.match(text, /Divergencia de R12/, 'divergencia de R12 sem comentario no workflow');
});

test('C2473 package.json x CHANGELOG mismatch fails citing both versions; tag is annotated; notes come from the CHANGELOG', () => {
  const steps = parseSteps(parseJobs(readWorkflow()).publish);
  const compare = steps[stepIndex(steps, 'Check package.json matches CHANGELOG')];
  assert.match(compare.body, /\[ "\$PKG_VERSION" != "\$CHANGELOG_VERSION" \]/);
  assert.match(compare.body, /::error::package\.json version \(\$PKG_VERSION\) differs from CHANGELOG version \(\$CHANGELOG_VERSION\)/);
  assert.match(compare.body, /exit 1/);
  assert.ok(
    stepIndex(steps, 'Read CHANGELOG version') < stepIndex(steps, 'Check package.json matches CHANGELOG') &&
      stepIndex(steps, 'Check package.json matches CHANGELOG') < stepIndex(steps, 'Decide release by tag') &&
      stepIndex(steps, 'Decide release by tag') < stepIndex(steps, 'Publish to npm'),
    'ordem: ler CHANGELOG, comparar, decidir, publicar',
  );

  const tag = steps[stepIndex(steps, 'Create and push tag')];
  assert.match(tag.body, /git tag -a "\$TAG" -m /);
  assert.doesNotMatch(tag.body, /git tag "\$TAG"/);

  const release = steps[stepIndex(steps, 'Create GitHub Release')];
  assert.match(release.body, /awk -v h="## \[\$VERSION_NUMBER\]"/);
  assert.match(release.body, /CHANGELOG\.md > "\$RUNNER_TEMP\/release-notes\.md"/);
  assert.doesNotMatch(release.body, /latest changes from the main branch/);
});

/** Linha `awk` das notas do Release, extraida do passo Create GitHub Release. */
function releaseAwkLine() {
  const steps = parseSteps(parseJobs(readWorkflow()).publish);
  const release = steps[stepIndex(steps, 'Create GitHub Release')];
  const line = release.body.split('\n').find((l) => /^\s*awk\b/.test(l));
  assert.ok(line, 'awk das notas ausente no passo Create GitHub Release');
  return line;
}

test('release notes awk fails (END guard) when the CHANGELOG section is missing', () => {
  assert.match(releaseAwkLine(), /END\s*\{\s*if\s*\(\s*!f\s*\)\s*exit 1\s*\}/, 'awk sem guard END{if(!f)exit 1}');
});

test('release notes awk exits non-zero on a CHANGELOG without the section and zero with it', () => {
  const probe = spawnSync('awk', ['BEGIN{exit 0}']);
  assert.ok(!probe.error, 'awk indisponivel no PATH (o runner do CI e o Git Bash tem)');
  const dir = mkdtempSync(join(tmpdir(), 'awk-notes-'));
  try {
    const run = (changelog) => {
      writeFileSync(join(dir, 'CHANGELOG.md'), changelog, 'utf8');
      const cmd = releaseAwkLine().trim().replace('> "$RUNNER_TEMP/release-notes.md"', '');
      return spawnSync('sh', ['-c', cmd], {
        cwd: dir,
        encoding: 'utf8',
        env: { ...process.env, VERSION_NUMBER: '9.9.9' },
      });
    };
    assert.notStrictEqual(run('## [Unreleased]\n\n## [1.0.0]\n- x\n').status, 0);
    const ok = run('## [Unreleased]\n\n## [9.9.9] - 2026-01-01\n- nota\n\n## [1.0.0]\n- x\n');
    assert.strictEqual(ok.status, 0);
    assert.match(ok.stdout, /- nota/);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test('publish job serializes runs with job-level concurrency group npm-publish, no cancel-in-progress', () => {
  const jobs = parseJobs(readWorkflow());
  assert.match(
    jobs.publish,
    /^ {4}concurrency:\n {6}group: npm-publish\n {6}cancel-in-progress: false$/m,
    'concurrency do job publish ausente ou alterado',
  );
  assert.doesNotMatch(topLevel(readWorkflow()), /concurrency/, 'concurrency nao pode ficar no nivel do workflow');
});

test('publish job never interpolates step outputs inside run scripts', () => {
  for (const step of parseSteps(parseJobs(readWorkflow()).publish)) {
    const lines = step.body.split('\n');
    const runIdx = lines.findIndex((l) => /^ {6}run:/.test(l));
    if (runIdx < 0) continue;
    const runBody = lines.slice(runIdx).join('\n');
    assert.doesNotMatch(runBody, /\$\{\{/, `passo "${step.name}" interpola \${{ }} no run`);
  }
});
