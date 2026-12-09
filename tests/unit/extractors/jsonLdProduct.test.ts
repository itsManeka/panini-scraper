import * as cheerio from 'cheerio';
import { readProductAvailabilities } from '../../../src/infrastructure/extractors/jsonLdProduct';

function page(data: unknown): cheerio.CheerioAPI {
	return cheerio.load(
		`<html><head><script type="application/ld+json">${JSON.stringify(data)}</script></head><body></body></html>`
	);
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
