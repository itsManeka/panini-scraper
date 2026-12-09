import * as fs from 'fs';
import * as path from 'path';
import * as cheerio from 'cheerio';
import { extractPrices } from '../../../src/infrastructure/extractors/price.extractor';
import { ProductNotFoundError } from '../../../src/domain/product.repository';

const FIXTURES = [
	'panini-em-estoque.html',
	'panini-esgotado.html',
	'panini-pre-venda.html',
	'panini-falso-positivo.html',
	'panini-falso-positivo-2.html'
];

function page(...prices: string[]): cheerio.CheerioAPI {
	return cheerio.load(`<html><body>${prices.join('')}</body></html>`);
}

describe('extractPrices (sanidade do texto de preco)', () => {
	it('C2515 texto de preco com 400 digitos nunca produz Infinity: descartado com warn e ProductNotFoundError sem outro seletor', () => {
		const logger = { warn: jest.fn() };
		const $ = page(`<span class="price">${'9'.repeat(400)}</span>`);

		expect(() => extractPrices($, logger)).toThrow(ProductNotFoundError);
		expect(logger.warn).toHaveBeenCalledTimes(1);
		expect(logger.warn.mock.calls[0][1]).toMatchObject({ field: 'price', length: 400 });
	});

	it('C2515 texto de 400 digitos em um seletor cai para o proximo seletor valido', () => {
		const logger = { warn: jest.fn() };
		const $ = page(`<span class="price-current">${'9'.repeat(400)}</span>`, '<span class="price">R$ 43,90</span>');

		expect(extractPrices($, logger)).toEqual({ fullPrice: 43.9, currentPrice: 43.9 });
		expect(logger.warn).toHaveBeenCalledTimes(1);
	});

	it('C2516 borda: R$ 1.000.000,00 aceito e R$ 1.000.000,01 descartado com warn, tentando o proximo seletor', () => {
		const logger = { warn: jest.fn() };

		expect(extractPrices(page('<span class="price">R$ 1.000.000,00</span>'), logger).currentPrice).toBe(1_000_000);
		expect(logger.warn).toHaveBeenCalledTimes(0);

		const $ = page('<span class="price-current">R$ 1.000.000,01</span>', '<span class="price">R$ 12,50</span>');

		expect(extractPrices($, logger).currentPrice).toBe(12.5);
		expect(logger.warn).toHaveBeenCalledTimes(1);
		expect(logger.warn.mock.calls[0][1]).toMatchObject({ field: 'price' });
	});

	it('C2517 texto acima de 64 chars e cortado antes do regex e espaco a frente nao descarta o preco', () => {
		const logger = { warn: jest.fn() };
		// 68 chars: lido inteiro seria 1234567 (> 1.000.000, descartado); cortado em 64 vira 123.
		const longText = `${'a'.repeat(60)} 1234567`;
		const cut = page(`<span class="price">${longText}</span>`);

		expect(extractPrices(cut, logger).currentPrice).toBe(123);
		expect(logger.warn).toHaveBeenCalledTimes(0);

		const padded = page(`<span class="price">${' '.repeat(100)}R$ 43,90</span>`);

		expect(extractPrices(padded, logger)).toEqual({ fullPrice: 43.9, currentPrice: 43.9 });
		expect(logger.warn).toHaveBeenCalledTimes(0);
	});

	it('C2518 precos de edge-cases inalterados e currentPrice maior que fullPrice segue sendo lido sem corte', () => {
		const logger = { warn: jest.fn() };

		expect(extractPrices(page('<span class="price">R$ 1.234,56</span>'), logger).currentPrice).toBe(1234.56);
		expect(extractPrices(page('<span class="price">R$ 999,99</span>'), logger).currentPrice).toBe(999.99);
		expect(extractPrices(page('<span class="price">R$ 45,67 BRL</span>'), logger).currentPrice).toBe(45.67);
		expect(logger.warn).toHaveBeenCalledTimes(0);
	});

	it.each(FIXTURES)('C2518 fixture %s -> precos validos sem warn', (name) => {
		const logger = { warn: jest.fn() };
		const $ = cheerio.load(fs.readFileSync(path.join(__dirname, '..', '..', 'fixtures', name), 'utf8'));

		const { fullPrice, currentPrice } = extractPrices($, logger);

		expect(currentPrice).toBeGreaterThan(0);
		expect(currentPrice).toBeLessThanOrEqual(fullPrice);
		expect(fullPrice).toBeLessThanOrEqual(1_000_000);
		expect(logger.warn).toHaveBeenCalledTimes(0);
	});
});
