import * as fs from 'fs';
import * as path from 'path';
import * as cheerio from 'cheerio';
import { extractPreOrderStatus } from '../../../src/infrastructure/extractors/preOrder.extractor';

const FIXTURES_DIR = path.join(__dirname, '..', '..', 'fixtures');

const PREORDER_FIXTURES = [
	'panini-em-estoque.html',
	'panini-esgotado.html',
	'panini-pre-venda.html',
	'panini-falso-positivo.html',
	'panini-falso-positivo-2.html'
];

function loadFixture(name: string): cheerio.CheerioAPI {
	return cheerio.load(fs.readFileSync(path.join(FIXTURES_DIR, name), 'utf8'));
}

function ldJson(availability: string): string {
	return `<script type="application/ld+json">${JSON.stringify({
		'@type': 'Product',
		name: 'X',
		offers: { '@type': 'Offer', availability }
	})}</script>`;
}

describe('extractPreOrderStatus (span.infobase-label-presale visivel + JSON-LD PreOrder)', () => {
	it('C2434 pre-venda: span.infobase-label-presale fora de .product-info-main -> true', () => {
		const $ = loadFixture('panini-pre-venda.html');

		expect($('span.infobase-label-presale')).toHaveLength(1);
		expect(extractPreOrderStatus($)).toBe(true);
	});

	it.each(['panini-em-estoque.html', 'panini-esgotado.html', 'panini-falso-positivo.html'])(
		'C2434 %s (sem label presale, JSON-LD nao PreOrder) -> false',
		(name) => {
			expect(extractPreOrderStatus(loadFixture(name))).toBe(false);
		}
	);

	it('C2435 span.infobase-label-presale com style="display:none" -> false', () => {
		const $ = cheerio.load(
			'<html><body><span class="infobase-label-presale" style="display:none">Pré-venda</span></body></html>'
		);

		expect(extractPreOrderStatus($)).toBe(false);
	});

	it('C2435 span.infobase-label-presale com style="display: none" (com espaco) -> false', () => {
		const $ = cheerio.load(
			'<html><body><span class="infobase-label-presale" style="display: none">Pré-venda</span></body></html>'
		);

		expect(extractPreOrderStatus($)).toBe(false);
	});

	it('C2436 JSON-LD Product PreOrder sem label -> true', () => {
		const $ = cheerio.load(
			`<html><head>${ldJson('https://schema.org/PreOrder')}</head><body><h1>X</h1></body></html>`
		);

		expect($('.infobase-label-presale')).toHaveLength(0);
		expect(extractPreOrderStatus($)).toBe(true);
	});

	it('C2436 JSON-LD Product InStock sem label -> false', () => {
		const $ = cheerio.load(
			`<html><head>${ldJson('https://schema.org/InStock')}</head><body><h1>X</h1></body></html>`
		);

		expect(extractPreOrderStatus($)).toBe(false);
	});

	it('C2436 JSON-LD malformado nao lanca e nao conta como PreOrder -> false', () => {
		const $ = cheerio.load(
			'<html><head><script type="application/ld+json">{ "@type": "Product", </script></head><body></body></html>'
		);

		expect(extractPreOrderStatus($)).toBe(false);
	});

	it('C2437 texto "pré-venda" solto no body e em .product-main, sem label nem JSON-LD -> false', () => {
		const $ = cheerio.load(`<html><body>
			<p>Este produto está em pré-venda</p>
			<div class="product-main">pré-venda pre-order pré-lançamento</div>
			<div class="product-status">pré-venda</div>
		</body></html>`);

		expect(extractPreOrderStatus($)).toBe(false);
	});

	it('C2438 pagina sem .product-info-main com span.infobase-label-presale visivel -> true', () => {
		const $ = cheerio.load(
			'<html><body><span class="infobase-label-presale">Pré-venda</span></body></html>'
		);

		expect($('.product-info-main')).toHaveLength(0);
		expect(extractPreOrderStatus($)).toBe(true);
	});

	it('C2522 availability de 1 MB, objeto ou array: nao lanca e retorna boolean estrito false', () => {
		const hostile = ['PreOrder'.repeat(128 * 1024), { a: 'PreOrder' }, ['https://schema.org/PreOrder'], null, 42];

		for (const availability of hostile) {
			const $ = cheerio.load(
				`<html><head><script type="application/ld+json">${JSON.stringify({
					'@type': 'Product',
					offers: { availability }
				})}</script></head><body></body></html>`
			);

			expect(() => extractPreOrderStatus($)).not.toThrow();
			expect(typeof extractPreOrderStatus($)).toBe('boolean');
		}
	});

	it('C2519 PreOrder so a partir do 11o bloco JSON-LD e ignorado (orcamento) -> false com 1 warn', () => {
		const logger = { warn: jest.fn() };
		const blocks = ldJson('https://schema.org/InStock').repeat(10) + ldJson('https://schema.org/PreOrder');
		const $ = cheerio.load(`<html><head>${blocks}</head><body></body></html>`);

		expect(extractPreOrderStatus($, logger)).toBe(false);
		expect(logger.warn).toHaveBeenCalledTimes(1);
	});

	it('pagina vazia, sem label nem JSON-LD -> false', () => {
		expect(extractPreOrderStatus(cheerio.load('<html><body></body></html>'))).toBe(false);
	});

	it('C2532 pre-venda decidida pela label nao invoca o leitor JSON-LD injetado (0 chamadas)', () => {
		const readJsonLd = jest.fn(() => [['https://schema.org/InStock']]);
		const $ = loadFixture('panini-pre-venda.html');

		expect(extractPreOrderStatus($, { warn: jest.fn() }, readJsonLd)).toBe(true);
		expect(readJsonLd).toHaveBeenCalledTimes(0);
	});

	it('C2534 sem label de pre-venda usa o leitor injetado exatamente 1x: PreOrder -> true, InStock -> false', () => {
		const page = cheerio.load('<html><body><h1>X</h1></body></html>');
		const preOrder = jest.fn(() => [['https://schema.org/PreOrder']]);
		const inStock = jest.fn(() => [['https://schema.org/InStock']]);

		expect(extractPreOrderStatus(page, { warn: jest.fn() }, preOrder)).toBe(true);
		expect(preOrder).toHaveBeenCalledTimes(1);
		expect(extractPreOrderStatus(page, { warn: jest.fn() }, inStock)).toBe(false);
		expect(inStock).toHaveBeenCalledTimes(1);
	});

	it('formas ($) e ($, logger) de extractPreOrderStatus seguem validas nas 5 fixtures com os resultados fixados', () => {
		const esperado: Record<string, boolean> = {
			'panini-em-estoque.html': false,
			'panini-esgotado.html': false,
			'panini-pre-venda.html': true,
			'panini-falso-positivo.html': false,
			'panini-falso-positivo-2.html': false
		};

		expect(Object.keys(esperado).sort()).toEqual([...PREORDER_FIXTURES].sort());
		for (const [name, isPreOrder] of Object.entries(esperado)) {
			expect(extractPreOrderStatus(loadFixture(name))).toBe(isPreOrder);
			expect(extractPreOrderStatus(loadFixture(name), { warn: jest.fn() })).toBe(isPreOrder);
		}
	});
});
