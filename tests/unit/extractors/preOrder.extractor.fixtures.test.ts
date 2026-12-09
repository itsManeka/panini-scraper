import * as fs from 'fs';
import * as path from 'path';
import * as cheerio from 'cheerio';
import { extractPreOrderStatus } from '../../../src/infrastructure/extractors/preOrder.extractor';

const FIXTURES_DIR = path.join(__dirname, '..', '..', 'fixtures');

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

	it('pagina vazia, sem label nem JSON-LD -> false', () => {
		expect(extractPreOrderStatus(cheerio.load('<html><body></body></html>'))).toBe(false);
	});
});
