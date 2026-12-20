import * as cheerio from 'cheerio';
import {
	createJsonLdProductsReader,
	createJsonLdReader,
	readJsonLdProducts,
	readProductAvailabilities,
} from '../../../src/infrastructure/extractors/jsonLdProduct';

const MAX_BLOCK_BYTES = 256 * 1024;

function page(data: unknown): cheerio.CheerioAPI {
	return cheerio.load(
		`<html><head><script type="application/ld+json">${JSON.stringify(data)}</script></head><body></body></html>`
	);
}

function pageRaw(blocks: string[]): cheerio.CheerioAPI {
	const scripts = blocks.map(block => `<script type="application/ld+json">${block}</script>`).join('');
	return cheerio.load(`<html><head>${scripts}</head><body></body></html>`);
}

function smallProduct(availability: string): string {
	return JSON.stringify({ '@type': 'Product', offers: { availability } });
}

// Product JSON-LD valido com `description` preenchida para que o texto do bloco tenha exatamente `bytes` caracteres ASCII.
function sizedProduct(bytes: number, availability: string): string {
	const base = JSON.stringify({ '@type': 'Product', offers: { availability }, description: '' });
	return JSON.stringify({ '@type': 'Product', offers: { availability }, description: 'x'.repeat(bytes - base.length) });
}

describe('readProductAvailabilities (formas do JSON-LD)', () => {
	it('array no topo: acha o Product entre blocos de outros tipos', () => {
		const $ = page([
			{ '@type': 'BreadcrumbList' },
			{ '@type': 'Product', offers: { availability: 'https://schema.org/InStock' } },
		]);

		expect(readProductAvailabilities($)).toEqual([['https://schema.org/InStock']]);
	});

	it('@graph: acha o Product dentro do grafo, com offers em array', () => {
		const $ = page({
			'@context': 'https://schema.org',
			'@graph': [
				{ '@type': 'WebPage' },
				{ '@type': 'Product', offers: [{ availability: 'https://schema.org/OutOfStock' }] },
			],
		});

		expect(readProductAvailabilities($)).toEqual([['https://schema.org/OutOfStock']]);
	});

	it('@type em array contendo Product: reconhece o Product', () => {
		const $ = page({ '@type': ['Product', 'Book'], offers: { availability: 'https://schema.org/PreOrder' } });

		expect(readProductAvailabilities($)).toEqual([['https://schema.org/PreOrder']]);
	});

	it('sem Product em nenhum lugar: devolve lista vazia', () => {
		const $ = page({ '@type': 'Organization' });

		expect(readProductAvailabilities($)).toEqual([]);
	});
});

describe('readProductAvailabilities (orcamento de 10 blocos e 1 MB por chamada)', () => {
	it('C2519 30 blocos Product validos pequenos: so os 10 primeiros contam e ha 1 warn', () => {
		const logger = { warn: jest.fn() };
		const $ = pageRaw(Array.from({ length: 30 }, () => smallProduct('https://schema.org/InStock')));

		const result = readProductAvailabilities($, logger);

		expect(result.length).toBe(10);
		expect(logger.warn).toHaveBeenCalledTimes(1);
	});

	it('C2519 10 blocos exatos: todos lidos e sem warn', () => {
		const logger = { warn: jest.fn() };
		const $ = pageRaw(Array.from({ length: 10 }, () => smallProduct('https://schema.org/InStock')));

		expect(readProductAvailabilities($, logger).length).toBe(10);
		expect(logger.warn).toHaveBeenCalledTimes(0);
	});

	it('C2520 5 blocos de 250 KB: o orcamento de 1 MB corta os blocos alem dele e ha 1 warn', () => {
		const logger = { warn: jest.fn() };
		const $ = pageRaw(Array.from({ length: 5 }, () => sizedProduct(250 * 1024, 'https://schema.org/InStock')));

		const result = readProductAvailabilities($, logger);

		expect(result.length).toBe(4);
		expect(logger.warn).toHaveBeenCalledTimes(1);
	});

	it('sem logger o estouro do orcamento nao lanca e avisa pelo logger padrao (console.warn)', () => {
		const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
		try {
			const $ = pageRaw(Array.from({ length: 30 }, () => smallProduct('https://schema.org/InStock')));

			expect(readProductAvailabilities($).length).toBe(10);
			expect(warnSpy).toHaveBeenCalledTimes(1);
			expect(warnSpy.mock.calls[0][1]).toMatchObject({ field: 'jsonLd', blocksRead: 10 });
		} finally {
			warnSpy.mockRestore();
		}
	});

	it('C2521 bloco de 256 KB + 1 byte e pulado antes do JSON.parse; bloco de exatamente 256 KB e lido', () => {
		const parseSpy = jest.spyOn(JSON, 'parse');
		const $ = pageRaw([
			sizedProduct(MAX_BLOCK_BYTES + 1, 'https://schema.org/OutOfStock'),
			sizedProduct(MAX_BLOCK_BYTES, 'https://schema.org/InStock'),
		]);

		const result = readProductAvailabilities($);
		parseSpy.mockRestore();

		expect(result).toEqual([['https://schema.org/InStock']]);
		expect(parseSpy.mock.calls.some(call => typeof call[0] === 'string' && call[0].length > MAX_BLOCK_BYTES)).toBe(false);
	});

	it('C2522 availability de 1 MB, objeto ou array: nao lanca e entrega os valores crus ao consumidor', () => {
		const huge = 'x'.repeat(1024 * 1024);
		const $ = pageRaw([
			JSON.stringify({ '@type': 'Product', offers: { availability: huge } }),
			JSON.stringify({ '@type': 'Product', offers: { availability: { a: 1 } } }),
			JSON.stringify({ '@type': 'Product', offers: { availability: ['https://schema.org/InStock'] } }),
		]);

		expect(() => readProductAvailabilities($)).not.toThrow();
		expect(readProductAvailabilities($)).toEqual([[{ a: 1 }], [['https://schema.org/InStock']]]);
	});
});

describe('readProductAvailabilities (teto de 256 KB por bloco)', () => {
	afterEach(() => {
		jest.restoreAllMocks();
	});

	it('C2454 bloco Product com texto acima de 256 KB e descartado; o bloco Product pequeno valido permanece, sem excecao', () => {
		const $ = pageRaw([
			sizedProduct(MAX_BLOCK_BYTES + 1000, 'https://schema.org/OutOfStock'),
			smallProduct('https://schema.org/InStock'),
		]);

		expect(() => readProductAvailabilities($)).not.toThrow();
		expect(readProductAvailabilities($)).toEqual([['https://schema.org/InStock']]);
	});

	it('C2454 bloco grande sozinho (acima de 256 KB) resulta em []', () => {
		const $ = pageRaw([sizedProduct(MAX_BLOCK_BYTES + 1000, 'https://schema.org/InStock')]);

		expect(readProductAvailabilities($)).toEqual([]);
	});

	it('C2455 JSON.parse nao e chamado com o texto do bloco acima de 256 KB (corte antes do parse)', () => {
		const parseSpy = jest.spyOn(JSON, 'parse');
		const $ = pageRaw([
			sizedProduct(MAX_BLOCK_BYTES + 1000, 'https://schema.org/OutOfStock'),
			smallProduct('https://schema.org/InStock'),
		]);

		readProductAvailabilities($);

		const parsedTexts = parseSpy.mock.calls.map(call => call[0]);
		expect(parsedTexts.some(text => typeof text === 'string' && text.length > MAX_BLOCK_BYTES)).toBe(false);
		expect(parseSpy).toHaveBeenCalledTimes(1);
	});

	it('C2456 bordas: bloco de ~1,3 KB e bloco logo abaixo de 256 KB sao lidos; logo acima e pulado', () => {
		const $ = pageRaw([
			sizedProduct(1300, 'https://schema.org/InStock'),
			sizedProduct(MAX_BLOCK_BYTES - 1, 'https://schema.org/OutOfStock'),
			sizedProduct(MAX_BLOCK_BYTES + 1, 'https://schema.org/PreOrder'),
		]);

		expect(readProductAvailabilities($)).toEqual([
			['https://schema.org/InStock'],
			['https://schema.org/OutOfStock'],
		]);
	});
});

describe('readJsonLdProducts (campos por bloco Product)', () => {
	it('C3234 devolve por bloco Product availabilities, image e isbn crus; availabilities segue unknown[][]', () => {
		const $ = pageRaw([
			JSON.stringify({ '@type': 'Organization' }),
			JSON.stringify({
				'@type': 'Product',
				image: ['https://panini.com.br/media/a.jpg'],
				isbn: '9786555129021',
				offers: { availability: 'https://schema.org/InStock' },
			}),
			JSON.stringify({ '@type': 'Product', offers: [{ availability: 'https://schema.org/OutOfStock' }] }),
		]);

		expect(readJsonLdProducts($)).toEqual([
			{
				availabilities: ['https://schema.org/InStock'],
				image: ['https://panini.com.br/media/a.jpg'],
				isbn: '9786555129021',
			},
			{ availabilities: ['https://schema.org/OutOfStock'], image: undefined, isbn: undefined },
		]);
		expect(readProductAvailabilities($)).toEqual([['https://schema.org/InStock'], ['https://schema.org/OutOfStock']]);
		expect(createJsonLdReader($)()).toEqual([['https://schema.org/InStock'], ['https://schema.org/OutOfStock']]);
	});

	it('leitor de produtos memoizado: 2 chamadas, 1 leitura e a mesma referencia', () => {
		const parseSpy = jest.spyOn(JSON, 'parse');
		const $ = pageRaw([markedProductBlock]);

		const read = createJsonLdProductsReader($);
		const first = read();
		const second = read();
		const parses = parseSpy.mock.calls.filter(call => typeof call[0] === 'string' && call[0].includes('bloco-unico'));
		parseSpy.mockRestore();

		expect(parses).toHaveLength(1);
		expect(second).toBe(first);
	});
});

const markedProductBlock = JSON.stringify({ '@type': 'Product', name: 'bloco-unico', offers: { availability: 'x' } });

describe('createJsonLdReader (leitor memoizado por pagina)', () => {
	function markedProduct(index: number): string {
		return JSON.stringify({
			'@type': 'Product',
			offers: { availability: 'https://schema.org/InStock' },
			name: `hostil-bloco-${index}`,
		});
	}

	afterEach(() => {
		jest.restoreAllMocks();
	});

	it('C2527 leitor invocado 2x sobre pagina acima do orcamento: 1 JSON.parse por bloco, 1 warn jsonLd e a mesma referencia', () => {
		const logger = { warn: jest.fn() };
		const $ = pageRaw(Array.from({ length: 11 }, (_, i) => markedProduct(i)));
		const parseSpy = jest.spyOn(JSON, 'parse');

		const readJsonLd = createJsonLdReader($, logger);
		const first = readJsonLd();
		const second = readJsonLd();

		const firstBlockParses = parseSpy.mock.calls.filter(
			call => typeof call[0] === 'string' && call[0].includes('hostil-bloco-0')
		);
		expect(firstBlockParses).toHaveLength(1);
		expect(logger.warn).toHaveBeenCalledTimes(1);
		expect(logger.warn.mock.calls[0][1]).toMatchObject({ field: 'jsonLd' });
		expect(second).toBe(first);
	});

	it('C2528 leitor criado e nunca invocado: 0 JSON.parse do texto do bloco e 0 warn', () => {
		const logger = { warn: jest.fn() };
		const $ = pageRaw(Array.from({ length: 11 }, (_, i) => markedProduct(i)));
		const parseSpy = jest.spyOn(JSON, 'parse');

		createJsonLdReader($, logger);

		const blockParses = parseSpy.mock.calls.filter(
			call => typeof call[0] === 'string' && call[0].includes('hostil-bloco-0')
		);
		expect(blockParses).toHaveLength(0);
		expect(logger.warn).toHaveBeenCalledTimes(0);
	});

	it('C2529 readProductAvailabilities 2x no mesmo $ hostil: 2 orcamentos independentes e 2 warns jsonLd', () => {
		const logger = { warn: jest.fn() };
		const $ = pageRaw(Array.from({ length: 11 }, (_, i) => markedProduct(i)));

		expect(readProductAvailabilities($, logger).length).toBe(10);
		expect(readProductAvailabilities($, logger).length).toBe(10);
		expect(logger.warn).toHaveBeenCalledTimes(2);
		expect(logger.warn.mock.calls[0][1]).toMatchObject({ field: 'jsonLd' });
		expect(logger.warn.mock.calls[1][1]).toMatchObject({ field: 'jsonLd' });
	});
});
