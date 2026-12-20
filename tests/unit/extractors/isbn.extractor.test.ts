import * as cheerio from 'cheerio';
import { extractIsbn, normalizeIsbn13 } from '../../../src/infrastructure/extractors/isbn.extractor';
import { createJsonLdProductsReader } from '../../../src/infrastructure/extractors/jsonLdProduct';

function readerFor(...isbns: unknown[]) {
	const scripts = isbns
		.map(isbn => `<script type="application/ld+json">${JSON.stringify({ '@type': 'Product', name: 'X', isbn })}</script>`)
		.join('');
	return createJsonLdProductsReader(cheerio.load(`<html><head>${scripts}</head><body></body></html>`));
}

describe('normalizeIsbn13', () => {
	it.each([
		['C3243', '9786525913735'],
		['C3244', '9786562524697'],
		['C3245', '9786525940205'],
		['C3246', '9786525948850'],
		['C3247', '9786562527360']
	])('%s validador aceita %s', (_id, isbn) => {
		expect(normalizeIsbn13(isbn)).toBe(isbn);
	});

	it('C3248 validador aceita ISBN-13 979 com digito correto (filtro 978 e da f879)', () => {
		expect(normalizeIsbn13('9791234567896')).toBe('9791234567896');
	});

	it('C3249 validador recusa digito verificador errado', () => {
		expect(normalizeIsbn13('9786525940204')).toBeUndefined();
		expect(normalizeIsbn13('9786525940206')).toBeUndefined();
	});

	it('C3250 validador recusa 12 e 14 digitos', () => {
		expect(normalizeIsbn13('978652594020')).toBeUndefined();
		expect(normalizeIsbn13('97865259402055')).toBeUndefined();
	});

	it('C3251 validador recusa nao numerico, "" e valor nao string (numero, null)', () => {
		expect(normalizeIsbn13('97865259402AB')).toBeUndefined();
		expect(normalizeIsbn13('')).toBeUndefined();
		expect(normalizeIsbn13(9786525940205)).toBeUndefined();
		expect(normalizeIsbn13(null)).toBeUndefined();
		expect(normalizeIsbn13(undefined)).toBeUndefined();
	});

	it('C3259 validador recusa codigo de 13 digitos com digito correto mas prefixo diferente de 978/979 (EAN, ISSN)', () => {
		expect(normalizeIsbn13('7891234567895')).toBeUndefined();
		expect(normalizeIsbn13('9771234567898')).toBeUndefined();
	});

	it('C3252 validador remove hifens e espacos antes de validar e devolve so digitos', () => {
		expect(normalizeIsbn13('978-65-259-4020-5')).toBe('9786525940205');
		expect(normalizeIsbn13(' 978 6525 940205 ')).toBe('9786525940205');
	});
});

describe('extractIsbn', () => {
	it('C3254 dois blocos Product: o 1o com isbn invalido e o 2o valido -> o valido', () => {
		expect(extractIsbn(readerFor('9786525940204', '9786525940205'))).toBe('9786525940205');
	});

	it('sem bloco Product, isbn vazio ou ausente -> undefined', () => {
		expect(extractIsbn(readerFor())).toBeUndefined();
		expect(extractIsbn(readerFor(''))).toBeUndefined();
		expect(extractIsbn(readerFor(undefined))).toBeUndefined();
	});
});
