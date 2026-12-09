import * as fs from 'fs';
import * as path from 'path';
import * as cheerio from 'cheerio';
import { extractFormat } from '../../../src/infrastructure/extractors/format.extractor';

const FIXTURES = [
	'panini-em-estoque.html',
	'panini-esgotado.html',
	'panini-pre-venda.html',
	'panini-falso-positivo.html',
	'panini-falso-positivo-2.html'
];

function formatHtml(...cells: string[]): cheerio.CheerioAPI {
	const rows = cells.map((c) => `<tr>${c}</tr>`).join('');
	return cheerio.load(`<html><body><table class="additional-attributes">${rows}</table></body></html>`);
}

describe('extractFormat (teto de 100 chars)', () => {
	it('C2503 format com 100 chars aceito; 101 descartado + warn, cai no proximo candidato e por fim no default', () => {
		const logger = { warn: jest.fn() };

		expect(extractFormat(formatHtml(`<td data-th="Encadernação">${'f'.repeat(100)}</td>`), logger)).toBe('f'.repeat(100));
		expect(logger.warn).toHaveBeenCalledTimes(0);

		const comProximo = formatHtml(
			`<td data-th="Encadernação">${'f'.repeat(101)}</td>`,
			'<td data-th="Formato">Brochura</td>'
		);
		expect(extractFormat(comProximo, logger)).toBe('Brochura');
		expect(logger.warn).toHaveBeenCalledTimes(1);
		expect(logger.warn.mock.calls[0][1]).toMatchObject({ field: 'format', length: 101 });

		logger.warn.mockClear();
		const semProximo = formatHtml(`<td data-th="Encadernação">${'f'.repeat(101)}</td>`);
		expect(extractFormat(semProximo, logger)).toBe('Formato não especificado');
		expect(logger.warn).toHaveBeenCalledTimes(1);
	});

	it('sem candidato -> default sem warn', () => {
		const logger = { warn: jest.fn() };

		expect(extractFormat(cheerio.load('<html><body></body></html>'), logger)).toBe('Formato não especificado');
		expect(logger.warn).toHaveBeenCalledTimes(0);
	});

	it.each(FIXTURES)('fixture %s -> formato curto sem warn', (name) => {
		const logger = { warn: jest.fn() };
		const $ = cheerio.load(fs.readFileSync(path.join(__dirname, '..', '..', 'fixtures', name), 'utf8'));

		const format = extractFormat($, logger);

		expect(format.length).toBeGreaterThan(0);
		expect(format.length).toBeLessThanOrEqual(12);
		expect(logger.warn).toHaveBeenCalledTimes(0);
	});
});
