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

describe('extractProductId (rotulos SKU e Codigo no .sku)', () => {
	const URL_OK = 'https://panini.com.br/slug-url';

	function skuHtml(text: string): cheerio.CheerioAPI {
		return cheerio.load(`<html><body><div class="sku">${text}</div></body></html>`);
	}

	it('C2488 .sku "SKU: ABC123" -> "ABC123"', () => {
		expect(extractProductId(skuHtml('SKU: ABC123'), URL_OK)).toBe('ABC123');
	});

	it('C2489 .sku "Código: ABC123" -> "ABC123"', () => {
		expect(extractProductId(skuHtml('Código: ABC123'), URL_OK)).toBe('ABC123');
	});

	it('C2490 .sku "Codigo: ABC123" (sem acento) -> "ABC123"', () => {
		expect(extractProductId(skuHtml('Codigo: ABC123'), URL_OK)).toBe('ABC123');
	});

	it('C2491 .sku "SKU 123" (espaco + digito) -> "123"', () => {
		expect(extractProductId(skuHtml('SKU 123'), URL_OK)).toBe('123');
	});

	it('C2492 .sku "SKU123" (sem separador) -> "SKU123" intacto (nao "123")', () => {
		expect(extractProductId(skuHtml('SKU123'), URL_OK)).toBe('SKU123');
	});

	it('C2493 .sku "Referência AMAXR045R2" -> "AMAXR045R2" (regressao; separador opcional preservado)', () => {
		expect(extractProductId(skuHtml('Referência AMAXR045R2'), URL_OK)).toBe('AMAXR045R2');
	});

	it('C2494 .sku "SKU ABC" (espaco + letra) -> rotulo nao removido, descartado por conter espaco, cai na URL', () => {
		const logger = { warn: jest.fn() };

		expect(extractProductId(skuHtml('SKU ABC'), URL_OK, logger)).toBe('slug-url');
		expect(logger.warn.mock.calls[0][1]).toMatchObject({ source: 'sku-text', prefix: 'SKU?ABC' });
	});

	it('C2495 rotulo case-insensitive: .sku "sku: ABC123" e "CÓDIGO: ABC123" -> "ABC123"', () => {
		expect(extractProductId(skuHtml('sku: ABC123'), URL_OK)).toBe('ABC123');
		expect(extractProductId(skuHtml('CÓDIGO: ABC123'), URL_OK)).toBe('ABC123');
	});
});

describe('extractProductId (validacao de formato e tamanho do id)', () => {
	const MOCK_NOW = 1640995200000;
	const URL_OK = 'https://panini.com.br/slug-url';

	function silentLogger(): { warn: jest.Mock } {
		return { warn: jest.fn() };
	}

	function primaryHtml(value: string, extra = ''): cheerio.CheerioAPI {
		return cheerio.load(`<html><body>${extra}<table><tr><td data-th="Referência">${value}</td></tr></table></body></html>`);
	}

	beforeEach(() => {
		jest.spyOn(Date, 'now').mockReturnValue(MOCK_NOW);
	});

	afterEach(() => {
		jest.restoreAllMocks();
	});

	it('C2474 primario com 65 chars -> descartado, cai no data-sku', () => {
		const $ = primaryHtml('A'.repeat(65), '<div data-sku="FALL123">x</div>');

		expect(extractProductId($, URL_OK, silentLogger())).toBe('FALL123');
	});

	it('C2475 .sku com texto > teto (apos strip do rotulo) -> descartado, cai na URL', () => {
		const $ = cheerio.load(`<html><body><div class="sku">Referência  ${'B'.repeat(65)}</div></body></html>`);

		expect(extractProductId($, URL_OK, silentLogger())).toBe('slug-url');
	});

	it('C2476 data-sku > teto -> descartado, cai no .sku seguinte', () => {
		const $ = cheerio.load(`<html><body><div data-sku="${'C'.repeat(65)}"></div><div class="sku">Referência  SKU2</div></body></html>`);

		expect(extractProductId($, URL_OK, silentLogger())).toBe('SKU2');
	});

	it('C2477 tabela do Fallback 2 com valor > teto -> descartada, cai na URL', () => {
		const $ = cheerio.load(`<html><body><table class="additional-attributes"><tr><td data-th="Código">${'D'.repeat(65)}</td></tr></table></body></html>`);

		expect(extractProductId($, URL_OK, silentLogger())).toBe('slug-url');
	});

	it('C2478 slug da URL > teto -> panini-<Date.now mockado>', () => {
		const $ = cheerio.load('<html><body></body></html>');

		expect(extractProductId($, `https://panini.com.br/${'e'.repeat(65)}`, silentLogger())).toBe(`panini-${MOCK_NOW}`);
	});

	it('C2479 primario com espaco interno ("AB CD") -> descartado, cai no data-sku', () => {
		const $ = primaryHtml('AB CD', '<div data-sku="OK1">x</div>');

		expect(extractProductId($, URL_OK, silentLogger())).toBe('OK1');
	});

	it('C2480 data-sku com "<" (A<script>) -> descartado, cai na URL', () => {
		const $ = cheerio.load('<html><body><div data-sku="A<script>"></div></body></html>');

		expect(extractProductId($, URL_OK, silentLogger())).toBe('slug-url');
	});

	it('C2481 tabela do Fallback 2 com "/" (AB/CD) -> descartada, cai na URL', () => {
		const $ = cheerio.load('<html><body><table class="additional-attributes"><tr><td data-th="Código">AB/CD</td></tr></table></body></html>');

		expect(extractProductId($, URL_OK, silentLogger())).toBe('slug-url');
	});

	it('C2482 .sku com aspas (A"B) -> descartado, cai na URL', () => {
		const $ = cheerio.load('<html><body><div class="sku">A"B</div></body></html>');

		expect(extractProductId($, URL_OK, silentLogger())).toBe('slug-url');
	});

	it('C2483 primario com Unicode (ÁBC123) -> descartado, cai no data-sku', () => {
		const $ = primaryHtml('ÁBC123', '<div data-sku="OK2">x</div>');

		expect(extractProductId($, URL_OK, silentLogger())).toBe('OK2');
	});

	it('C2484 borda: id valido com exatamente 64 chars no primario -> aceito integralmente', () => {
		const id = 'F'.repeat(64);
		const $ = primaryHtml(id);

		expect(extractProductId($, URL_OK, silentLogger())).toBe(id);
	});

	it('C2485 id iniciando com "-" ou "_" -> descartado (primeiro char alfanumerico)', () => {
		const hifen = primaryHtml('-ABC', '<div data-sku="OK3">x</div>');
		const sublinhado = primaryHtml('_ABC', '<div data-sku="OK4">x</div>');

		expect(extractProductId(hifen, URL_OK, silentLogger())).toBe('OK3');
		expect(extractProductId(sublinhado, URL_OK, silentLogger())).toBe('OK4');
	});

	it('C2486 slug de URL com caractere invalido (%20) e demais passos vazios -> panini-<Date.now mockado>, nunca o slug', () => {
		const $ = cheerio.load('<html><body></body></html>');

		expect(extractProductId($, 'https://panini.com.br/slug%20x', silentLogger())).toBe(`panini-${MOCK_NOW}`);
	});

	it('C2496 id descartado (65 chars no primario) -> 1 warn com fonte primario e tamanho 65 em meta', () => {
		const logger = silentLogger();
		const $ = primaryHtml('A'.repeat(65), '<div data-sku="FALL123">x</div>');

		extractProductId($, URL_OK, logger);

		expect(logger.warn).toHaveBeenCalledTimes(1);
		expect(logger.warn.mock.calls[0][1]).toMatchObject({ source: 'primario', length: 65 });
	});

	it('C2497 id invalido por formato (A<script> no data-sku) -> 1 warn com fonte data-sku e a cadeia segue', () => {
		const logger = silentLogger();
		const $ = cheerio.load('<html><body><div data-sku="A<script>"></div></body></html>');

		const id = extractProductId($, URL_OK, logger);

		expect(id).toBe('slug-url');
		expect(logger.warn).toHaveBeenCalledTimes(1);
		expect(logger.warn.mock.calls[0][1]).toMatchObject({ source: 'data-sku' });
	});

	it('C2498 id valido (AMAXR045R2 e 64 chars) -> logger sem nenhum warn', () => {
		const logger = silentLogger();

		extractProductId(loadFixture('panini-em-estoque.html'), URL_OK, logger);
		extractProductId(primaryHtml('G'.repeat(64)), URL_OK, logger);

		expect(logger.warn).toHaveBeenCalledTimes(0);
	});

	it('C2499 id de 5000 chars -> nenhum argumento do warn contem o id inteiro; prefixo <= 8 chars', () => {
		const logger = silentLogger();
		const id = `Z${'a'.repeat(4999)}`;
		const $ = primaryHtml(id);

		extractProductId($, URL_OK, logger);

		expect(logger.warn).toHaveBeenCalledTimes(1);
		const serializado = JSON.stringify(logger.warn.mock.calls[0]);
		expect(serializado).not.toContain(id);
		expect((logger.warn.mock.calls[0][1] as { prefix: string }).prefix.length).toBeLessThanOrEqual(8);
		expect((logger.warn.mock.calls[0][1] as { length: number }).length).toBe(5000);
	});

	it('C2500 slug da URL invalido -> warn com fonte url e retorno panini-<Date.now mockado>', () => {
		const logger = silentLogger();
		const $ = cheerio.load('<html><body></body></html>');

		const id = extractProductId($, 'https://panini.com.br/slug%20x', logger);

		expect(id).toBe(`panini-${MOCK_NOW}`);
		expect(logger.warn).toHaveBeenCalledTimes(1);
		expect(logger.warn.mock.calls[0][1]).toMatchObject({ source: 'url' });
	});

	it('data-sku invalido com texto valido no mesmo elemento -> warn data-sku e id e o texto', () => {
		const logger = silentLogger();
		const $ = cheerio.load('<html><body><div data-sku="A<script>">OK7</div></body></html>');

		expect(extractProductId($, URL_OK, logger)).toBe('OK7');
		expect(logger.warn).toHaveBeenCalledTimes(1);
		expect(logger.warn.mock.calls[0][1]).toMatchObject({ source: 'data-sku' });
	});

	it('data-sku e texto invalidos no mesmo elemento -> 2 warns (data-sku, sku-text) e cai na URL', () => {
		const logger = silentLogger();
		const $ = cheerio.load('<html><body><div data-sku="A<script>">AB CD</div></body></html>');

		expect(extractProductId($, URL_OK, logger)).toBe('slug-url');
		expect(logger.warn).toHaveBeenCalledTimes(2);
		expect(logger.warn.mock.calls[0][1]).toMatchObject({ source: 'data-sku' });
		expect(logger.warn.mock.calls[1][1]).toMatchObject({ source: 'sku-text' });
	});

	it('prefix do warn troca chars fora de [A-Za-z0-9_-] por "?" (sem quebra de linha nem "<")', () => {
		const logger = silentLogger();
		const $ = primaryHtml('A\n&lt;b&gt;xyz' + 'q'.repeat(10));

		extractProductId($, URL_OK, logger);

		expect(logger.warn.mock.calls[0][1]).toMatchObject({ prefix: 'A??b?xyz' });
	});
});
