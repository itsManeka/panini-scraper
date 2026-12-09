import * as fs from 'fs';
import * as path from 'path';
import * as cheerio from 'cheerio';
import { extractContributors } from '../../../src/infrastructure/extractors/contributors.extractor';
import { extractFormat } from '../../../src/infrastructure/extractors/format.extractor';
import { extractTitle } from '../../../src/infrastructure/extractors/title.extractor';

const FIXTURES = [
	'panini-em-estoque.html',
	'panini-esgotado.html',
	'panini-pre-venda.html',
	'panini-falso-positivo.html',
	'panini-falso-positivo-2.html'
];

function authors(text: string): cheerio.CheerioAPI {
	return cheerio.load(`<html><body><table><tr><td data-th="Autores">${text}</td></tr></table></body></html>`);
}

function nameList(count: number): string {
	return Array.from({ length: count }, (_, i) => `Nome${i}`).join(', ');
}

describe('extractContributors (tetos de texto, nome e quantidade)', () => {
	it('C2504 texto bruto de 2000 chars aceito; 2001 descarta tudo ([]) com warn', () => {
		const logger = { warn: jest.fn() };
		const ok = 'a'.repeat(99);
		const text = (n: number): string => {
			const base = Array.from({ length: 19 }, () => ok).join(', ');
			return base + ', ' + 'b'.repeat(n - base.length - 2);
		};
		const exato = text(2000);
		const alem = text(2001);
		expect(exato).toHaveLength(2000);

		const aceito = extractContributors(authors(exato), logger);
		expect(aceito.length).toBeGreaterThan(0);
		expect(logger.warn.mock.calls.filter((c) => (c[1] as { field: string }).field === 'contributors')).toHaveLength(0);

		logger.warn.mockClear();
		expect(extractContributors(authors(alem), logger)).toEqual([]);
		expect(logger.warn).toHaveBeenCalledTimes(1);
		expect(logger.warn.mock.calls[0][1]).toMatchObject({ field: 'contributors', length: 2001 });
	});

	it('C2505 nome de 99 chars mantido; de 100 descartado com warn; demais nomes permanecem', () => {
		const logger = { warn: jest.fn() };
		const n99 = 'a'.repeat(99);
		const n100 = 'b'.repeat(100);

		const result = extractContributors(authors(`Alan Moore, ${n99}, ${n100}, Dave Gibbons`), logger);

		expect(result).toEqual(['Alan Moore', n99, 'Dave Gibbons']);
		expect(logger.warn).toHaveBeenCalledTimes(1);
		expect(logger.warn.mock.calls[0][1]).toMatchObject({ field: 'contributors.name', length: 100 });
	});

	it('C2506 30 nomes mantidos; 31 nomes cortam a lista em 30 com 1 warn', () => {
		const logger = { warn: jest.fn() };

		expect(extractContributors(authors(nameList(30)), logger)).toHaveLength(30);
		expect(logger.warn).toHaveBeenCalledTimes(0);

		const result = extractContributors(authors(nameList(31)), logger);

		expect(result).toHaveLength(30);
		expect(result[29]).toBe('Nome29');
		expect(logger.warn).toHaveBeenCalledTimes(1);
		expect(logger.warn.mock.calls[0][1]).toMatchObject({ field: 'contributors.count', length: 31 });
	});

	it('C2507 celula de Autores com 5 MB termina em menos de 1000 ms e devolve []', () => {
		const logger = { warn: jest.fn() };
		const $ = authors(`${'x,'.repeat(2.5 * 1024 * 1024)}`);

		const start = performance.now();
		const result = extractContributors($, logger);
		const elapsed = performance.now() - start;

		expect(result).toEqual([]);
		expect(elapsed).toBeLessThan(1000);
		expect(logger.warn).toHaveBeenCalledTimes(1);
	});

	it('C2508 5 fixtures: title, format e contribuidores (1 a 4 nomes) dentro dos tetos, sem nenhum warn', () => {
		const logger = { warn: jest.fn() };

		for (const name of FIXTURES) {
			const $ = cheerio.load(fs.readFileSync(path.join(__dirname, '..', '..', 'fixtures', name), 'utf8'));
			const result = extractContributors($, logger);
			expect(result.length).toBeGreaterThanOrEqual(1);
			expect(result.length).toBeLessThanOrEqual(4);
			const title = extractTitle($, logger);
			expect(title.length).toBeGreaterThanOrEqual(19);
			expect(title.length).toBeLessThanOrEqual(36);
			const format = extractFormat($, logger);
			expect(format.length).toBeGreaterThanOrEqual(9);
			expect(format.length).toBeLessThanOrEqual(11);
		}

		expect(logger.warn).toHaveBeenCalledTimes(0);
	});

	it('sem celula de autores -> [] sem warn', () => {
		const logger = { warn: jest.fn() };

		expect(extractContributors(cheerio.load('<html><body></body></html>'), logger)).toEqual([]);
		expect(logger.warn).toHaveBeenCalledTimes(0);
	});
});
