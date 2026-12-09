import * as fs from 'fs';
import * as path from 'path';
import * as cheerio from 'cheerio';

const FIXTURES_DIR = path.join(__dirname, '..', 'fixtures');

function load(name: string): cheerio.CheerioAPI {
	return cheerio.load(fs.readFileSync(path.join(FIXTURES_DIR, name), 'utf8'));
}

const ALL = [
	'panini-em-estoque.html',
	'panini-esgotado.html',
	'panini-pre-venda.html',
	'panini-falso-positivo.html',
	'panini-falso-positivo-2.html'
];

describe('Fixtures HTML da Panini (sanidade estrutural)', () => {
	it.each(ALL)('%s tem titulo, bloco do produto e nenhum script alem de application/ld+json', (name) => {
		const $ = load(name);

		expect($('h1').first().text().trim()).not.toBe('');
		expect($('.product-info-main')).toHaveLength(1);
		expect($('.product-info-main .product-info-stock-sku')).toHaveLength(1);
		expect($('td[data-th="Referência"]').text().trim()).not.toBe('');
		expect($('.price').first().text()).toMatch(/R\$\s*\d/);
		expect($('img[src*="cloudfront"]').length).toBeGreaterThan(0);

		const types = $('script')
			.map((_i, el) => $(el).attr('type'))
			.get();
		expect(types).toEqual(['application/ld+json']);
		expect(() => JSON.parse($('script').html() ?? '')).not.toThrow();
	});

	it.each(ALL)('%s nao traz form_key, cookie nem token de sessao', (name) => {
		const html = fs.readFileSync(path.join(FIXTURES_DIR, name), 'utf8').toLowerCase();

		expect(html).not.toContain('form_key');
		expect(html).not.toContain('phpsessid');
		expect(html).not.toContain('csrf');
	});

	it('em estoque: .stock.available no bloco do produto e JSON-LD InStock', () => {
		const $ = load('panini-em-estoque.html');

		expect($('.product-info-main .stock.available')).toHaveLength(1);
		expect($('.stock.unavailable')).toHaveLength(0);
		expect(JSON.parse($('script').html() ?? '{}').offers.availability).toContain('InStock');
	});

	it('esgotado: .stock.unavailable no bloco do produto e JSON-LD OutOfStock', () => {
		const $ = load('panini-esgotado.html');

		expect($('.product-info-main .stock.unavailable')).toHaveLength(1);
		expect($('.product-info-main .stock.available')).toHaveLength(0);
		expect(JSON.parse($('script').html() ?? '{}').offers.availability).toContain('OutOfStock');
	});

	it('pre-venda: label infobase-label-presale fora de .product-info-main e JSON-LD PreOrder', () => {
		const $ = load('panini-pre-venda.html');
		const label = $('.infobase-label-presale');

		expect(label).toHaveLength(1);
		expect(label.text().toLowerCase()).toContain('pré-venda');
		expect(label.closest('.product-info-main')).toHaveLength(0);
		expect(JSON.parse($('script').html() ?? '{}').offers.availability).toContain('PreOrder');
	});

	it.each(['panini-falso-positivo.html', 'panini-falso-positivo-2.html'])(
		'%s: "Fora de estoque" so fora de .product-info-main, com .stock.available dentro',
		(name) => {
			const $ = load(name);
			const unavailable = $('.volume-container-wrapper div.stock.unavailable a.bt-stock-unavailable');

			expect(unavailable.length).toBeGreaterThan(0);
			expect(unavailable.text().toLowerCase()).toContain('fora de estoque');
			expect(unavailable.closest('.product-info-main')).toHaveLength(0);
			expect($('.product-info-main .stock.available')).toHaveLength(1);
			expect($('.product-info-main').text().toLowerCase()).not.toContain('fora de estoque');
			expect(JSON.parse($('script').html() ?? '{}').offers.availability).toContain('InStock');
		}
	);
});
