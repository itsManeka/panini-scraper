import * as fs from 'fs';
import * as path from 'path';
import * as cheerio from 'cheerio';

const FIXTURES_DIR = path.join(__dirname, '..', 'fixtures');

const CAPTURAS = [
	'absolute-batman-01.html',
	'brasileirao-2026-album-capa-dura.html',
	'brasileirao-2026-kit-com-40-envelopes.html',
	'turma-da-monica-jovem-63-box.html'
];

function load(name: string): cheerio.CheerioAPI {
	return cheerio.load(fs.readFileSync(path.join(FIXTURES_DIR, name), 'utf8'));
}

describe('Fixtures de captura completa da Panini (sanidade estrutural)', () => {
	it.each(CAPTURAS)('C3235 %s: todo script e application/ld+json, 5 blocos, Product com image', name => {
		const $ = load(name);

		const types = $('script')
			.map((_i, el) => $(el).attr('type'))
			.get();
		expect(types).toEqual(Array(5).fill('application/ld+json'));

		const blocks = $('script')
			.toArray()
			.map(el => JSON.parse($(el).html() ?? 'null') as Record<string, unknown> | null);
		const product = blocks.find(block => block?.['@type'] === 'Product');
		expect(product).toBeDefined();
		expect(product?.['image']).toBeTruthy();
	});

	it.each(CAPTURAS)('C3235 %s: nao traz form_key, phpsessid nem csrf', name => {
		const html = fs.readFileSync(path.join(FIXTURES_DIR, name), 'utf8').toLowerCase();

		expect(html).not.toContain('form_key');
		expect(html).not.toContain('phpsessid');
		expect(html).not.toContain('csrf');
	});
});
