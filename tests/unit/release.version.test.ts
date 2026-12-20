import * as fs from 'fs';
import * as path from 'path';

const ROOT = path.join(__dirname, '..', '..');

interface PackageLock {
	version: unknown;
	packages: Record<string, { version: unknown }>;
}

function readRootFile(file: string): string {
	return fs.readFileSync(path.join(ROOT, file), 'utf8');
}

/** Primeiro `## [X.Y.Z]` do CHANGELOG; `## [Unreleased]` nao casa o padrao numerico e e ignorado. */
function firstChangelogVersion(changelog: string): string | undefined {
	const match = /^## \[(\d+\.\d+\.\d+)\]/m.exec(changelog);
	return match?.[1];
}

describe('guarda de versao de release', () => {
	it('C3257 primeiro ## [X.Y.Z] do CHANGELOG = package.json.version = version do package-lock.json (raiz e packages[""])', () => {
		const expected = firstChangelogVersion(readRootFile('CHANGELOG.md'));
		const pkg = JSON.parse(readRootFile('package.json')) as { version: unknown };
		const lock = JSON.parse(readRootFile('package-lock.json')) as PackageLock;

		expect(expected).toBeDefined();
		expect(pkg.version).toBe(expected);
		expect(lock.version).toBe(expected);
		expect(lock.packages['']?.version).toBe(expected);
	});

	it('ignora [Unreleased] e devolve o primeiro X.Y.Z que aparece', () => {
		const changelog = '## [Unreleased]\n\n## [3.1.0] - 2027-01-02\n\n## [3.0.0] - 2026-12-01\n';

		expect(firstChangelogVersion(changelog)).toBe('3.1.0');
	});

	it('CHANGELOG sem nenhum cabecalho de versao devolve undefined', () => {
		expect(firstChangelogVersion('')).toBeUndefined();
		expect(firstChangelogVersion('## [Unreleased]\n')).toBeUndefined();
	});

	it('cabecalho que nao e X.Y.Z puro nao conta como versao', () => {
		expect(firstChangelogVersion('## [v2.2.0]\n')).toBeUndefined();
		expect(firstChangelogVersion('## [2.2]\n')).toBeUndefined();
		expect(firstChangelogVersion('## [2.2.0-rc.1]\n')).toBeUndefined();
	});
});
