import * as fs from 'fs';
import * as path from 'path';
import * as cheerio from 'cheerio';
import { extractTitle } from '../../../src/infrastructure/extractors/title.extractor';
import { ProductNotFoundError } from '../../../src/domain/product.repository';

const FIXTURES = [
	'panini-em-estoque.html',
	'panini-esgotado.html',
	'panini-pre-venda.html',
	'panini-falso-positivo.html',
	'panini-falso-positivo-2.html'
];

function h1(text: string): cheerio.CheerioAPI {
	return cheerio.load(`<html><body><h1>${text}</h1></body></html>`);
}

describe('extractTitle (teto de 300 chars)', () => {
	it('C2501 title com 300 chars passa intacto; com 301 sai truncado em 300 com 1 warn, sem ProductNotFoundError', () => {
		const logger = { warn: jest.fn() };

		expect(extractTitle(h1('t'.repeat(300)), logger)).toBe('t'.repeat(300));
		expect(logger.warn).toHaveBeenCalledTimes(0);

		const truncated = extractTitle(h1('t'.repeat(301)), logger);

		expect(truncated).toBe('t'.repeat(300));
		expect(logger.warn).toHaveBeenCalledTimes(1);
		expect(logger.warn.mock.calls[0][1]).toMatchObject({ field: 'title', length: 301 });
	});

	it('titulo ausente continua lancando ProductNotFoundError', () => {
		expect(() => extractTitle(cheerio.load('<html><body></body></html>'), { warn: jest.fn() })).toThrow(ProductNotFoundError);
	});

	it.each(FIXTURES)('fixture %s -> titulo curto sem warn', (name) => {
		const logger = { warn: jest.fn() };
		const $ = cheerio.load(fs.readFileSync(path.join(__dirname, '..', '..', 'fixtures', name), 'utf8'));

		const title = extractTitle($, logger);

		expect(title.length).toBeGreaterThan(0);
		expect(title.length).toBeLessThanOrEqual(40);
		expect(logger.warn).toHaveBeenCalledTimes(0);
	});
});
