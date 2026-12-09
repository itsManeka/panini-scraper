import * as fs from 'fs';
import * as path from 'path';
import * as cheerio from 'cheerio';
import { extractProductId } from '../../../src/infrastructure/extractors/productId.extractor';

const FIXTURES_DIR = path.join(__dirname, '..', '..', 'fixtures');

function loadFixture(name: string): cheerio.CheerioAPI {
	return cheerio.load(fs.readFileSync(path.join(FIXTURES_DIR, name), 'utf8'));
}

describe('extractProductId (sem leitura do texto do body)', () => {
	it('C2440 panini-em-estoque -> AMAXR045R2 pelo seletor primario', () => {
		const $ = loadFixture('panini-em-estoque.html');

		expect(extractProductId($, 'https://panini.com.br/produto-teste')).toBe('AMAXR045R2');
	});

	it('C2441 panini-esgotado -> AGUSS001 pelo seletor primario', () => {
		const $ = loadFixture('panini-esgotado.html');

		expect(extractProductId($, 'https://panini.com.br/produto-teste')).toBe('AGUSS001');
	});

	it('C2442 panini-pre-venda -> ASAXM011R pelo seletor primario', () => {
		const $ = loadFixture('panini-pre-venda.html');

		expect(extractProductId($, 'https://panini.com.br/produto-teste')).toBe('ASAXM011R');
	});

	it('C2443 panini-falso-positivo -> AULXM003 pelo seletor primario', () => {
		const $ = loadFixture('panini-falso-positivo.html');

		expect(extractProductId($, 'https://panini.com.br/produto-teste')).toBe('AULXM003');
	});

	it('C2444 panini-falso-positivo-2 -> ASOLN005 pelo seletor primario', () => {
		const $ = loadFixture('panini-falso-positivo-2.html');

		expect(extractProductId($, 'https://panini.com.br/produto-teste')).toBe('ASOLN005');
	});

	it('C2439 sem celula primaria, sem Fallback 1 e sem tabela do Fallback 2: "Referência: OUTRO123" em .volume-container-wrapper fora de .product-info-main nao e lido -> id da URL', () => {
		const $ = cheerio.load(`<html><body>
			<div class="product-info-main"><h1>Produto</h1></div>
			<div class="volume-container-wrapper"><p>Referência: OUTRO123</p></div>
		</body></html>`);

		expect(extractProductId($, 'https://panini.com.br/produto-url')).toBe('produto-url');
	});

	it('C2439 texto "Referência" solto no body sem seletor estruturado -> id da URL (nunca o texto)', () => {
		const $ = cheerio.load('<html><body><div>Referência: XYZ999</div></body></html>');

		expect(extractProductId($, 'https://panini.com.br/produto-solto')).toBe('produto-solto');
	});

	it('pagina vazia com URL sem segmento final -> id gerado por timestamp (default)', () => {
		const mockDate = 1640995200000;
		jest.spyOn(Date, 'now').mockReturnValue(mockDate);

		const $ = cheerio.load('<html><body></body></html>');

		expect(extractProductId($, 'https://panini.com.br/')).toBe(`panini-${mockDate}`);
	});

	it('C2457 sem celula primaria: [data-product-id="427475"] e .sku "Referência  AMAXR045R2" -> AMAXR045R2 (nao 427475, nem o texto com rotulo)', () => {
		const $ = cheerio.load(`<html><body>
			<div class="product-info-main">
				<div data-product-id="427475">Produto</div>
				<div class="sku">Referência  AMAXR045R2</div>
			</div>
		</body></html>`);

		expect(extractProductId($, 'https://panini.com.br/produto-sem-celula')).toBe('AMAXR045R2');
	});

	it('C2458 [data-sku] e .product-sku existentes seguem devolvendo o valor', () => {
		const comDataSku = cheerio.load('<html><body><div class="product-info" data-sku="SKU987XYZ">Info</div></body></html>');
		const comProductSku = cheerio.load('<html><body><span class="product-sku">PSKU55</span></body></html>');

		expect(extractProductId(comDataSku, 'https://panini.com.br/x')).toBe('SKU987XYZ');
		expect(extractProductId(comProductSku, 'https://panini.com.br/x')).toBe('PSKU55');
	});

	it.each([
		['panini-em-estoque.html', 'AMAXR045R2'],
		['panini-esgotado.html', 'AGUSS001'],
		['panini-pre-venda.html', 'ASAXM011R'],
		['panini-falso-positivo.html', 'AULXM003'],
		['panini-falso-positivo-2.html', 'ASOLN005']
	])('fixture %s sem celula primaria (td removida em memoria) -> %s pelo .sku sem rotulo', (name, expected) => {
		const $ = loadFixture(name);
		$('td[data-th="Referência"]').remove();

		expect(extractProductId($, 'https://panini.com.br/produto-teste')).toBe(expected);
	});
});
