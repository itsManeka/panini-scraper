import * as cheerio from 'cheerio';
import { readProductAvailabilities } from '../../../src/infrastructure/extractors/jsonLdProduct';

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
