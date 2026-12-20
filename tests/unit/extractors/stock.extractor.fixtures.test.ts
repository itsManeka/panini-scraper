import * as fs from 'fs';
import * as path from 'path';
import * as cheerio from 'cheerio';
import { extractStockSignal, extractStockStatus } from '../../../src/infrastructure/extractors/stock.extractor';

const FIXTURES_DIR = path.join(__dirname, '..', '..', 'fixtures');

function loadFixture(name: string): cheerio.CheerioAPI {
	return cheerio.load(fs.readFileSync(path.join(FIXTURES_DIR, name), 'utf8'));
}

function ldJson(data: unknown): string {
	return `<script type="application/ld+json">${JSON.stringify(data)}</script>`;
}

function product(availability: string): unknown {
	return { '@type': 'Product', name: 'X', offers: { '@type': 'Offer', availability } };
}

describe('extractStockSignal (estoque determinado ou nao)', () => {
	it('C3236 pagina sem bloco do produto e sem JSON-LD de availability -> inStock true e determined false', () => {
		const $ = cheerio.load('<html><body><h1>X</h1></body></html>');

		expect(extractStockSignal($)).toEqual({ inStock: true, determined: false });
	});

	it('C3237 sinal pelo bloco do produto (.stock.available) -> determined true, inStock true', () => {
		const $ = cheerio.load(
			'<html><body><div class="product-info-main"><div class="stock available"></div></div></body></html>'
		);

		expect(extractStockSignal($)).toEqual({ inStock: true, determined: true });
	});

	it('C3238 sinal pelo bloco (.stock.unavailable) -> inStock false, determined true', () => {
		const $ = cheerio.load(
			'<html><body><div class="product-info-main"><div class="stock unavailable"></div></div></body></html>'
		);

		expect(extractStockSignal($)).toEqual({ inStock: false, determined: true });
	});

	it('C3239 sinal so pelo JSON-LD (OutOfStock) -> inStock false, determined true', () => {
		const $ = cheerio.load(`<html><head>${ldJson(product('https://schema.org/OutOfStock'))}</head><body></body></html>`);

		expect(extractStockSignal($)).toEqual({ inStock: false, determined: true });
	});

	it.each(['https://schema.org/InStock', 'https://schema.org/PreOrder'])(
		'C3240 sinal so pelo JSON-LD (%s) -> inStock true, determined true',
		availability => {
			const $ = cheerio.load(`<html><head>${ldJson(product(availability))}</head><body></body></html>`);

			expect(extractStockSignal($)).toEqual({ inStock: true, determined: true });
		}
	);

	it('C3241 availability de valor nao reconhecido ou nao string -> determined false', () => {
		for (const availability of ['https://schema.org/Foo', 42, null, { a: 1 }]) {
			const $ = cheerio.load(
				`<html><head>${ldJson({ '@type': 'Product', offers: { availability } })}</head><body></body></html>`
			);

			expect(() => extractStockSignal($)).not.toThrow();
			expect(extractStockSignal($)).toEqual({ inStock: true, determined: false });
		}
	});
});

describe('extractStockStatus (escopado em .product-info-main)', () => {
	it('C2426 falso positivo: "Fora de estoque" em .volume-container-wrapper div.stock.unavailable fora de .product-info-main e .stock.available dentro -> true', () => {
		const $ = loadFixture('panini-falso-positivo.html');

		expect($('.volume-container-wrapper div.stock.unavailable').length).toBeGreaterThan(0);
		expect(extractStockStatus($)).toBe(true);
	});

	it('C2426 falso positivo 2 (segunda PDP real) -> true', () => {
		expect(extractStockStatus(loadFixture('panini-falso-positivo-2.html'))).toBe(true);
	});

	it('C2427 esgotado: .product-info-main .product-info-stock-sku .stock.unavailable -> false', () => {
		expect(extractStockStatus(loadFixture('panini-esgotado.html'))).toBe(false);
	});

	it('C2428 em estoque: .product-info-main .stock.available -> true', () => {
		expect(extractStockStatus(loadFixture('panini-em-estoque.html'))).toBe(true);
	});

	it('C2428 pre-venda e vendavel: fixture panini-pre-venda.html -> true', () => {
		expect(extractStockStatus(loadFixture('panini-pre-venda.html'))).toBe(true);
	});

	it('C2429 esgotado so por .product-info-main .product.alert.stock > h5 ("Produto Indisponivel"), sem .stock.unavailable -> false', () => {
		const $ = cheerio.load(`
			<html><body><div class="product-info-main">
				<div class="product alert stock"><h5>Produto Indisponível</h5></div>
			</div></body></html>`);

		expect($('.stock.unavailable')).toHaveLength(0);
		expect(extractStockStatus($)).toBe(false);
	});

	it('C2430 sem .product-info-main e sem classes: JSON-LD Product OutOfStock -> false', () => {
		const $ = cheerio.load(`<html><head>${ldJson(product('https://schema.org/OutOfStock'))}</head><body></body></html>`);

		expect(extractStockStatus($)).toBe(false);
	});

	it('C2430 sem .product-info-main e sem classes: JSON-LD Product InStock -> true', () => {
		const $ = cheerio.load(`<html><head>${ldJson(product('https://schema.org/InStock'))}</head><body></body></html>`);

		expect(extractStockStatus($)).toBe(true);
	});

	it('C2430 5 blocos ld+json (um malformado, outros nao-Product): nao lanca e escolhe o de @type Product', () => {
		const $ = cheerio.load(`<html><head>
			${ldJson({ '@type': 'Organization', name: 'Panini' })}
			<script type="application/ld+json">{ "@type": "Product", </script>
			${ldJson({ '@type': 'BreadcrumbList', itemListElement: [] })}
			${ldJson(product('https://schema.org/OutOfStock'))}
			${ldJson({ '@type': 'WebSite', url: 'https://panini.com.br' })}
		</head><body></body></html>`);

		expect($('script[type="application/ld+json"]')).toHaveLength(5);
		expect(() => extractStockStatus($)).not.toThrow();
		expect(extractStockStatus($)).toBe(false);
	});

	it('C2431 classes e JSON-LD divergentes: .stock.available no bloco vence JSON-LD OutOfStock -> true', () => {
		const $ = cheerio.load(`<html><head>${ldJson(product('https://schema.org/OutOfStock'))}</head><body>
			<div class="product-info-main"><div class="product-info-stock-sku"><div class="stock available"><span>Em estoque</span></div></div></div>
		</body></html>`);

		expect(extractStockStatus($)).toBe(true);
	});

	it('C2432 texto "esgotado"/"indisponivel" solto no body fora de .product-info-main, sem sinal escopado -> true (default)', () => {
		const $ = cheerio.load(`<html><body>
			<div class="status">Produto indisponível</div>
			<p>esgotado</p>
			<div class="product-info-main"><h1>Titulo</h1></div>
		</body></html>`);

		expect(extractStockStatus($)).toBe(true);
	});

	it('C2432 sem .product-info-main e sem JSON-LD, texto "fora de estoque" no body -> true (default)', () => {
		const $ = cheerio.load('<html><body><div>Fora de estoque</div></body></html>');

		expect(extractStockStatus($)).toBe(true);
	});

	it('precedencia: .stock.unavailable e .stock.available ambos em .product-info-main -> false', () => {
		const $ = cheerio.load(`<html><body><div class="product-info-main">
			<div class="stock available"><span>Em estoque</span></div>
			<div class="stock unavailable"><span>Fora de estoque</span></div>
		</div></body></html>`);

		expect($('.product-info-main .stock.available')).toHaveLength(1);
		expect($('.product-info-main .stock.unavailable')).toHaveLength(1);
		expect(extractStockStatus($)).toBe(false);
	});

	it('C2522 availability de 1 MB, objeto ou array: nao lanca e retorna boolean estrito (default true)', () => {
		const hostile = [
			'x'.repeat(1024 * 1024),
			{ a: 1 },
			['https://schema.org/OutOfStock'],
			null,
			42
		];

		for (const availability of hostile) {
			const $ = cheerio.load(
				`<html><head><script type="application/ld+json">${JSON.stringify({
					'@type': 'Product',
					offers: { availability }
				})}</script></head><body></body></html>`
			);

			expect(() => extractStockStatus($)).not.toThrow();
			expect(typeof extractStockStatus($)).toBe('boolean');
			expect(extractStockStatus($)).toBe(true);
		}
	});

	it('C2519 30 blocos Product: o 11o em diante (OutOfStock) e ignorado e o warn vai ao logger', () => {
		const logger = { warn: jest.fn() };
		const inStock = ldJson(product('https://schema.org/InStock')).repeat(10);
		const outOfStock = ldJson(product('https://schema.org/OutOfStock')).repeat(20);
		const $ = cheerio.load(`<html><head>${inStock}${outOfStock}</head><body></body></html>`);

		expect(extractStockStatus($, logger)).toBe(true);
		expect(logger.warn).toHaveBeenCalledTimes(1);
	});

	it('C2433 #product-addtocart-button disabled em fixture em estoque nao altera o resultado -> true', () => {
		const $ = loadFixture('panini-em-estoque.html');

		expect($('#product-addtocart-button').attr('disabled')).toBeDefined();
		expect(extractStockStatus($)).toBe(true);
	});

	it('C2531 estoque decidido por .product-info-main nao invoca o leitor JSON-LD injetado (0 chamadas)', () => {
		const readJsonLd = jest.fn(() => [['https://schema.org/OutOfStock']]);
		const $ = cheerio.load(`<html><body><div class="product-info-main">
			<div class="stock available"><span>Em estoque</span></div>
		</div></body></html>`);

		expect(extractStockStatus($, { warn: jest.fn() }, readJsonLd)).toBe(true);
		expect(readJsonLd).toHaveBeenCalledTimes(0);
	});

	it('C2533 sem .product-info-main usa o leitor injetado exatamente 1x: InStock -> true, OutOfStock -> false', () => {
		const page = cheerio.load('<html><body><h1>X</h1></body></html>');
		const inStock = jest.fn(() => [['https://schema.org/InStock']]);
		const outOfStock = jest.fn(() => [['https://schema.org/OutOfStock']]);

		expect(extractStockStatus(page, { warn: jest.fn() }, inStock)).toBe(true);
		expect(inStock).toHaveBeenCalledTimes(1);
		expect(extractStockStatus(page, { warn: jest.fn() }, outOfStock)).toBe(false);
		expect(outOfStock).toHaveBeenCalledTimes(1);
	});

	it('C2535 formas ($) e ($, logger) de extractStockStatus seguem validas nas 5 fixtures com os resultados fixados', () => {
		const esperado: Record<string, boolean> = {
			'panini-em-estoque.html': true,
			'panini-esgotado.html': false,
			'panini-pre-venda.html': true,
			'panini-falso-positivo.html': true,
			'panini-falso-positivo-2.html': true
		};

		for (const [name, inStock] of Object.entries(esperado)) {
			expect(extractStockStatus(loadFixture(name))).toBe(inStock);
			expect(extractStockStatus(loadFixture(name), { warn: jest.fn() })).toBe(inStock);
		}
	});
});
