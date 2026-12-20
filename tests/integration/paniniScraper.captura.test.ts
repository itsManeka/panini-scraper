import * as fs from 'fs';
import * as path from 'path';
import { PaniniScraperService } from '../../src/infrastructure/paniniScraper.service';
import { HttpClient } from '../../src/infrastructure/httpClient';
import { Logger } from '../../src/domain/logger';

jest.mock('../../src/infrastructure/httpClient');

const FIXTURES_DIR = path.join(__dirname, '..', 'fixtures');

const MEDIA = 'https://panini.com.br/media/catalog/product/m/o/';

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

async function scrapeFixture(name: string, url: string): Promise<{ imageUrl: string; warn: jest.Mock }> {
	mockGet(fs.readFileSync(path.join(FIXTURES_DIR, name), 'utf8'));
	const logger = spyLogger();
	const product = await new PaniniScraperService(undefined, logger).scrapeProduct(url);
	return { imageUrl: product.imageUrl, warn: logger.warn };
}

describe('PaniniScraperService com as capturas completas (imageUrl do JSON-LD)', () => {
	beforeEach(() => {
		jest.clearAllMocks();
	});

	it('C3219 album-capa-dura: imageUrl = primeiro image do JSON-LD (foto em /media)', async () => {
		const { imageUrl } = await scrapeFixture(
			'brasileirao-2026-album-capa-dura.html',
			'https://panini.com.br/brasileirao-2026-album-capa-dura'
		);

		expect(imageUrl).toBe(`${MEDIA}mockup_cb2026_capadura_depe.jpg`);
	});

	it('C3220 kit-com-40-envelopes: imageUrl = image do JSON-LD (foto em /media)', async () => {
		const { imageUrl } = await scrapeFixture(
			'brasileirao-2026-kit-com-40-envelopes.html',
			'https://panini.com.br/brasileirao-2026-kit-com-40-envelopes'
		);

		expect(imageUrl).toBe(`${MEDIA}mockup_cb2026_envelopes_40.jpg`);
	});

	it('C3221 absolute-batman-01: imageUrl segue o <img> cloudfront -S350-FWEBP, nao o -S897-f.webp do JSON-LD', async () => {
		const { imageUrl } = await scrapeFixture('absolute-batman-01.html', 'https://panini.com.br/absolute-batman-01');

		expect(imageUrl).toBe(
			'https://d14d9vp3wdof84.cloudfront.net/image/589816272436/image_5rbg6ugoe106t3hvmr1p15um5m/-S350-FWEBP'
		);
	});

	it('C3222 turma-da-monica-jovem-63-box: so placeholder no JSON-LD e nenhum <img> cloudfront = imageUrl vazio', async () => {
		const { imageUrl } = await scrapeFixture(
			'turma-da-monica-jovem-63-box.html',
			'https://panini.com.br/turma-da-monica-jovem-63-box'
		);

		expect(imageUrl).toBe('');
		expect(imageUrl).not.toContain('BANNER_');
		expect(imageUrl.toLowerCase()).not.toContain('logo');
		expect(imageUrl).not.toContain('/rest/');
	});

	it.each([
		'absolute-batman-01.html',
		'brasileirao-2026-album-capa-dura.html',
		'brasileirao-2026-kit-com-40-envelopes.html',
		'turma-da-monica-jovem-63-box.html'
	])('C3225 %s: imageUrl nunca e URL de pagina, logo nem /rest/', async (name) => {
		const { imageUrl, warn } = await scrapeFixture(name, `https://panini.com.br/${name.replace('.html', '')}`);

		expect(imageUrl).not.toBe('https://panini.com.br/');
		expect(imageUrl).not.toBe(`https://panini.com.br/${name.replace('.html', '')}`);
		expect(imageUrl.toLowerCase()).not.toContain('panini-logo');
		expect(imageUrl).not.toContain('/rest/');
		expect(warn).not.toHaveBeenCalled();
	});

	it('C3242 absolute-batman-01: isbn do JSON-LD = 9786525940205', async () => {
		mockGet(fs.readFileSync(path.join(FIXTURES_DIR, 'absolute-batman-01.html'), 'utf8'));

		const product = await new PaniniScraperService(undefined, spyLogger()).scrapeProduct(
			'https://panini.com.br/absolute-batman-01'
		);

		expect(product.isbn).toBe('9786525940205');
	});

	it.each([
		['panini-em-estoque.html', '9788542614732'],
		['panini-esgotado.html', '9786525917016'],
		['panini-pre-venda.html', '9786525912578'],
		['panini-falso-positivo.html', '9786525951102'],
		['panini-falso-positivo-2.html', '9786525935690'],
		['brasileirao-2026-album-capa-dura.html', undefined],
		['brasileirao-2026-kit-com-40-envelopes.html', undefined],
		['turma-da-monica-jovem-63-box.html', undefined]
	])('C3253 %s: isbn lido pelo service = %s', async (name, expected) => {
		mockGet(fs.readFileSync(path.join(FIXTURES_DIR, name), 'utf8'));

		const product = await new PaniniScraperService(undefined, spyLogger()).scrapeProduct(
			`https://panini.com.br/${name.replace('.html', '')}`
		);

		expect(product.isbn).toBe(expected);
	});

	it('C3233 pagina com mais de 10 blocos ld+json: estoque, pre-venda e imagem leem a pagina 1 vez e avisam 1 vez', async () => {
		const blocks = Array.from({ length: 12 }, (_, index) =>
			JSON.stringify({
				'@type': 'Product',
				name: `bloco-${index}`,
				image: [`${MEDIA}bloco_${index}.jpg`],
				isbn: '9786555129021',
				offers: { availability: 'https://schema.org/InStock' }
			})
		);
		const scripts = blocks.map(block => `<script type="application/ld+json">${block}</script>`).join('');
		mockGet(
			`<html><head>${scripts}</head><body><h1>Titulo</h1><span class="price-current">R$ 43,90</span></body></html>`
		);
		const logger = spyLogger();

		const product = await new PaniniScraperService(undefined, logger).scrapeProduct('https://panini.com.br/hostil');

		const budgetWarns = logger.warn.mock.calls.filter(
			call => typeof call[0] === 'string' && call[0].includes('Orcamento de blocos JSON-LD estourado')
		);
		expect(budgetWarns).toHaveLength(1);
		expect(product.imageUrl).toBe(`${MEDIA}bloco_0.jpg`);
		expect(product.inStock).toBe(true);
	});
});
