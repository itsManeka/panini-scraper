import * as fs from 'fs';
import * as path from 'path';
import { PaniniScraperService } from '../../src/infrastructure/paniniScraper.service';
import { HttpClient } from '../../src/infrastructure/httpClient';
import { scrapePaniniProduct } from '../../src';
import { Logger } from '../../src/domain/logger';

jest.mock('../../src/infrastructure/httpClient');

const FIXTURES = [
	'panini-em-estoque.html',
	'panini-esgotado.html',
	'panini-pre-venda.html',
	'panini-falso-positivo.html',
	'panini-falso-positivo-2.html'
];

function spyLogger(): { warn: jest.Mock } & Logger {
	return { warn: jest.fn() };
}

function mockGet(html: string): void {
	jest.mocked(HttpClient).mockImplementation(
		() =>
			({
				get: jest.fn().mockResolvedValue({ data: html }),
				updateConfig: jest.fn()
			}) as Partial<HttpClient> as HttpClient
	);
}

function warnedFields(logger: { warn: jest.Mock }): string[] {
	return logger.warn.mock.calls.map(call => String((call[1] as { field?: string } | undefined)?.field));
}

function hostileHtml(): string {
	return `<html><body>
		<h1>${'T'.repeat(5000)}</h1>
		<table class="additional-attributes">
			<tr><td data-th="Encadernação">${'F'.repeat(500)}</td></tr>
			<tr><td data-th="Autores">${'A'.repeat(3000)}</td></tr>
		</table>
		<span class="price-current">${'9'.repeat(400)}</span>
		<span class="price">R$ 43,90</span>
		<img src="https://example.com/${'i'.repeat(3000)}.jpg" />
	</body></html>`;
}

describe('PaniniScraperService com HTML hostil e fixtures reais', () => {
	beforeEach(() => {
		jest.clearAllMocks();
	});

	it('C2524 HTML hostil devolve produto saneado e avisa por campo', async () => {
		mockGet(hostileHtml());
		const logger = spyLogger();
		const service = new PaniniScraperService(undefined, logger);

		const product = await service.scrapeProduct('https://panini.com.br/hostil');

		expect(product.title.length).toBeLessThanOrEqual(300);
		expect(product.title.length).toBe(300);
		expect(product.imageUrl).toBe('');
		expect(Number.isFinite(product.currentPrice)).toBe(true);
		expect(product.currentPrice).toBe(43.9);
		expect(product.format).toBe('Formato não especificado');
		expect(product.contributors).toEqual([]);
		const fields = warnedFields(logger);
		expect(fields).toEqual(expect.arrayContaining(['title', 'format', 'contributors', 'imageUrl', 'price']));
		for (const call of logger.warn.mock.calls) {
			expect(JSON.stringify(call)).not.toContain('TTTTTTTTTTTTTTTT');
		}
	});

	it('C2525 logger customizado recebe os warns e o consoleLogger nao', async () => {
		mockGet(hostileHtml());
		const logger = spyLogger();
		const consoleWarn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

		try {
			await scrapePaniniProduct('https://panini.com.br/hostil', undefined, logger);

			expect(logger.warn).toHaveBeenCalled();
			expect(warnedFields(logger)).toContain('title');
			expect(consoleWarn).not.toHaveBeenCalled();
		} finally {
			consoleWarn.mockRestore();
		}
	});

	it.each(FIXTURES)('C2526 fixture %s retorna o mesmo Product de antes, sem warn', async fixture => {
		const html = fs.readFileSync(path.join(__dirname, '..', 'fixtures', fixture), 'utf-8');
		mockGet(html);
		const logger = spyLogger();
		const service = new PaniniScraperService(undefined, logger);

		const product = await service.scrapeProduct(`https://panini.com.br/${fixture}`);

		expect(logger.warn).not.toHaveBeenCalled();
		expect({
			title: product.title,
			fullPrice: product.fullPrice,
			currentPrice: product.currentPrice,
			isPreOrder: product.isPreOrder,
			inStock: product.inStock,
			imageUrl: product.imageUrl,
			format: product.format,
			contributors: product.contributors
		}).toEqual(EXPECTED[fixture]);
	});
});

function jsonLdBlock(marker: string): string {
	return `<script type="application/ld+json">{"@type":"Product","name":"${marker}","offers":{"availability":"https://schema.org/InStock"}}</script>`;
}

function parseCallsWith(spy: jest.SpyInstance, marker: string): number {
	return spy.mock.calls.filter(call => typeof call[0] === 'string' && call[0].includes(marker)).length;
}

describe('PaniniScraperService le o JSON-LD uma vez por pagina', () => {
	let parseSpy: jest.SpyInstance;

	beforeEach(() => {
		jest.clearAllMocks();
		parseSpy = jest.spyOn(JSON, 'parse');
	});

	afterEach(() => {
		parseSpy.mockRestore();
	});

	it('C2536 pagina com 11 blocos JSON-LD e os dois extratores no JSON-LD gera 1 warn e 1 leitura', async () => {
		const blocks = Array.from({ length: 11 }, (_, i) => jsonLdBlock(`hostil-bloco-${i}`)).join('\n');
		mockGet(`<html><head>${blocks}</head><body><h1>Produto</h1><span class="price">R$ 43,90</span></body></html>`);
		const logger = spyLogger();
		const service = new PaniniScraperService(undefined, logger);

		await service.scrapeProduct('https://panini.com.br/hostil-json-ld');

		expect(warnedFields(logger).filter(f => f === 'jsonLd').length).toBe(1);
		expect(parseCallsWith(parseSpy, 'hostil-bloco-0')).toBe(1);
	});

	// pre-venda: label decide a pre-venda e .product-info-main o estoque; 0 leituras prova que o service nao le
	// o JSON-LD antecipadamente. em-estoque: so o extrator de pre-venda le o bloco, entao o caso so fixa 1 leitura e
	// 1 warn (nao distingue memoizacao, que e o C2536).
	it.each([
		['panini-pre-venda.html', 'sem leitura antecipada no service', 0],
		['panini-em-estoque.html', 'so o extrator de pre-venda le', 1]
	])(
		'C2537 fixture %s com 11 blocos JSON-LD (acima do orcamento), %s: %i leitura(s) e o mesmo numero de warn jsonLd',
		async (fixture, _motivo, expected) => {
			const blocks = Array.from({ length: 11 }, (_, i) => jsonLdBlock(`pesado-bloco-${i}`)).join('\n');
			const html = fs
				.readFileSync(path.join(__dirname, '..', 'fixtures', fixture), 'utf-8')
				.replace('</body>', `${blocks}</body>`);
			mockGet(html);
			const logger = spyLogger();
			const service = new PaniniScraperService(undefined, logger);

			await service.scrapeProduct(`https://panini.com.br/${fixture}`);

			expect(parseCallsWith(parseSpy, 'pesado-bloco-0')).toBe(expected);
			expect(warnedFields(logger).filter(f => f === 'jsonLd').length).toBe(expected);
		}
	);

	it('C2538 resultado do caso hostil de JSON-LD segue o do JSON-LD (em estoque, sem pre-venda)', async () => {
		const blocks = Array.from({ length: 11 }, (_, i) => jsonLdBlock(`hostil-bloco-${i}`)).join('\n');
		mockGet(`<html><head>${blocks}</head><body><h1>Produto</h1><span class="price">R$ 43,90</span></body></html>`);
		const service = new PaniniScraperService(undefined, spyLogger());

		const product = await service.scrapeProduct('https://panini.com.br/hostil-json-ld');

		expect(product.inStock).toBe(true);
		expect(product.isPreOrder).toBe(false);
	});
});

const IMG = 'https://d14d9vp3wdof84.cloudfront.net/image/589816272436/';

const EXPECTED: Record<string, unknown> = {
	'panini-em-estoque.html': {
		title: 'Naruto Gold Vol. 45',
		fullPrice: 43.9,
		currentPrice: 43.9,
		isPreOrder: false,
		inStock: true,
		imageUrl: `${IMG}image_a3ken9a5p517lbkmme88i8kc2c/-S265-FWEBP`,
		format: 'Capa Cartão',
		contributors: ['Masashi Kishimoto']
	},
	'panini-esgotado.html': {
		title: 'Guerras Secretas (Marvel Essenciais)',
		fullPrice: 154.9,
		currentPrice: 154.9,
		isPreOrder: false,
		inStock: false,
		imageUrl: `${IMG}image_lasisff5mt5v9d44othui3hi69/-S265-FWEBP`,
		format: 'Capa dura',
		contributors: ['Bob Layton', 'Jim Shooter', 'Mike Zeck']
	},
	'panini-pre-venda.html': {
		title: 'A Saga Dos X-Men Vol. 11',
		fullPrice: 47.9,
		currentPrice: 47.9,
		isPreOrder: true,
		inStock: true,
		imageUrl: `${IMG}image_u968glkbgd3q39c7pvh62fhs0m/-S265-FWEBP`,
		format: 'Capa Cartão',
		contributors: ['Arthur Adams', 'Chris Claremont', 'Dave Cockrum', 'John Byrne']
	},
	'panini-falso-positivo.html': {
		title: 'Ultimate X-Men Vol. 3',
		fullPrice: 47.9,
		currentPrice: 47.9,
		isPreOrder: false,
		inStock: true,
		imageUrl: `${IMG}image_94bm5tmpnd3l76205b3thmrv5g/-S265-FWEBP`,
		format: 'Capa Cartão',
		contributors: ['Peach Momoko']
	},
	'panini-falso-positivo-2.html': {
		title: 'Solo Leveling Novel 05',
		fullPrice: 74.9,
		currentPrice: 74.9,
		isPreOrder: false,
		inStock: true,
		imageUrl: `${IMG}image_bebvfpau7d0gdbp62m7ifhrh4p/-S265-FWEBP`,
		format: 'Capa Cartão',
		contributors: ['Chugong']
	}
};
