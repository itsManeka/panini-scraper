import * as fs from 'fs';
import * as path from 'path';
import * as cheerio from 'cheerio';
import { extractImageUrl } from '../../../src/infrastructure/extractors/image.extractor';

const FIXTURES = [
	'panini-em-estoque.html',
	'panini-esgotado.html',
	'panini-pre-venda.html',
	'panini-falso-positivo.html',
	'panini-falso-positivo-2.html'
];

const VALID_IMAGE = 'https://dab.cloudfront.net/products/ok.jpg';
const HOSTILE_LIMIT_MS = 1000;

function page(body: string): cheerio.CheerioAPI {
	return cheerio.load(`<html><body>${body}</body></html>`);
}

function cloudfrontUrlOfLength(length: number): string {
	const prefix = 'https://dab.cloudfront.net/';
	const suffix = '.jpg';
	return prefix + 'a'.repeat(length - prefix.length - suffix.length) + suffix;
}

function timed(run: () => string): { result: string; elapsedMs: number } {
	const start = Date.now();
	const result = run();
	return { result, elapsedMs: Date.now() - start };
}

describe('extractImageUrl (sanidade de imageUrl)', () => {
	it('C2509 imageUrl com javascript: e data: descartados com warn; a cadeia segue para o proximo candidato valido', () => {
		const logger = { warn: jest.fn() };
		const $ = page(
			'<img src="javascript:alert(1)//cloudfront">' +
				'<img data-src="data:image/svg+xml;base64,AAAA//cloudfront">' +
				`<img src="${VALID_IMAGE}">`
		);

		expect(extractImageUrl($, logger)).toBe(VALID_IMAGE);
		expect(logger.warn).toHaveBeenCalled();
		const fields = logger.warn.mock.calls.map((call) => (call[1] as { field: string }).field);
		expect(fields).toContain('imageUrl');
		expect(JSON.stringify(logger.warn.mock.calls)).not.toContain('alert(1)//cloudfront');
	});

	it('C2509 javascript: vindo de JSON em script e descartado e o proximo candidato do script vale', () => {
		const logger = { warn: jest.fn() };
		const $ = page(
			`<script>var a = {"image":"javascript:alert(1)http"}; var b = {"image":"${VALID_IMAGE}"};</script>`
		);

		expect(extractImageUrl($, logger)).toBe(VALID_IMAGE);
		expect(logger.warn).toHaveBeenCalledTimes(1);
	});

	it('C2510 URL de 2048 chars e aceita; 2049 e descartada com warn; sem candidato valido devolve vazio', () => {
		const logger = { warn: jest.fn() };
		const accepted = cloudfrontUrlOfLength(2048);
		const rejected = cloudfrontUrlOfLength(2049);

		expect(accepted).toHaveLength(2048);
		expect(extractImageUrl(page(`<img src="${accepted}">`), logger)).toBe(accepted);
		expect(logger.warn).toHaveBeenCalledTimes(0);

		expect(extractImageUrl(page(`<img src="${rejected}">`), logger)).toBe('');
		expect(logger.warn).toHaveBeenCalled();
		expect(logger.warn.mock.calls[0][1]).toMatchObject({ field: 'imageUrl', length: 2049 });
		expect(JSON.stringify(logger.warn.mock.calls)).not.toContain(rejected);
	});

	it('C2511 script de 5 MB com https:// repetido termina em menos de 1000 ms, sem lancar nem devolver URL do script', () => {
		const hostile = 'https://'.repeat((5 * 1024 * 1024) / 8);
		const $ = page(`<script>${hostile}</script>`);

		const { result, elapsedMs } = timed(() => extractImageUrl($, { warn: jest.fn() }));

		expect(result).toBe('');
		expect(elapsedMs).toBeLessThan(HOSTILE_LIMIT_MS);
	});

	it('C2512 script de 5 MB com https://dab.cloudfront.net/ repetido termina em menos de 1000 ms', () => {
		const hostile = 'https://dab.cloudfront.net/'.repeat(Math.floor((5 * 1024 * 1024) / 27));
		const $ = page(`<script>${hostile}</script>`);

		const { result, elapsedMs } = timed(() => extractImageUrl($, { warn: jest.fn() }));

		expect(result).toBe('');
		expect(elapsedMs).toBeLessThan(HOSTILE_LIMIT_MS);
	});

	it('C2513 script legitimo de ~1 KB continua lido; script acima de 64 KB com a imagem no final e ignorado e a cadeia segue', () => {
		const legit = `var data = {"image":"${VALID_IMAGE}"}; /*${' '.repeat(1000)}*/`;
		expect(extractImageUrl(page(`<script>${legit}</script>`), { warn: jest.fn() })).toBe(VALID_IMAGE);

		const oversized = `/*${' '.repeat(65 * 1024)}*/ var data = {"image":"${VALID_IMAGE}"};`;
		expect(extractImageUrl(page(`<script>${oversized}</script>`), { warn: jest.fn() })).toBe('');

		const other = 'https://dab.cloudfront.net/products/second.jpg';
		expect(
			extractImageUrl(page(`<script>${oversized}</script><script>var u = "${other}";</script>`), { warn: jest.fn() })
		).toBe(other);
	});

	it('C2513 orcamento total de scripts (256 KB) interrompe a leitura dos scripts seguintes', () => {
		const filler = `<script>/*${' '.repeat(60 * 1024)}*/</script>`;
		const $ = page(`${filler.repeat(5)}<script>var u = "${VALID_IMAGE}";</script>`);

		expect(extractImageUrl($, { warn: jest.fn() })).toBe('');
	});

	it('script acima de 64 KB ignorado avisa com o tamanho, sem o conteudo', () => {
		const logger = { warn: jest.fn() };
		const oversized = `/*${' '.repeat(65 * 1024)}*/ var segredo = 1;`;

		expect(extractImageUrl(page(`<script>${oversized}</script>`), logger)).toBe('');
		expect(logger.warn).toHaveBeenCalledTimes(1);
		expect(logger.warn.mock.calls[0][1]).toEqual({ field: 'imageUrl', length: oversized.length });
		expect(JSON.stringify(logger.warn.mock.calls)).not.toContain('segredo');
	});

	it('orcamento de scripts estourado avisa uma vez e para a leitura', () => {
		const logger = { warn: jest.fn() };
		const filler = `<script>/*${' '.repeat(60 * 1024)}*/</script>`;

		expect(extractImageUrl(page(`${filler.repeat(6)}<script>var u = "${VALID_IMAGE}";</script>`), logger)).toBe('');
		expect(logger.warn).toHaveBeenCalledTimes(1);
		expect(logger.warn.mock.calls[0][1]).toMatchObject({ field: 'imageUrl' });
		expect((logger.warn.mock.calls[0][1] as { analyzedLength: number }).analyzedLength).toBeGreaterThan(256 * 1024);
	});

	it('o mesmo candidato reprovado em varios estagios da cadeia avisa uma vez so', () => {
		const logger = { warn: jest.fn() };
		const bad = 'javascript:alert(1)//cloudfront.jpg';
		// casa no seletor externo, na varredura de img cloudfront, no seletor .product-image e no ultimo recurso
		const $ = page(`<div class="product-image"><img src="${bad}"></div>`);

		expect(extractImageUrl($, logger)).toBe('');
		expect(logger.warn).toHaveBeenCalledTimes(1);
	});

	it('candidatos reprovados diferentes avisam cada um', () => {
		const logger = { warn: jest.fn() };
		const $ = page(
			'<img src="javascript:a//cloudfront.jpg"><img src="data:b//cloudfront.jpg">'
		);

		expect(extractImageUrl($, logger)).toBe('');
		expect(logger.warn).toHaveBeenCalledTimes(2);
	});

	it('C2514 URL relativa continua virando absoluta', () => {
		const logger = { warn: jest.fn() };
		const $ = page('<div class="product-image"><img src="/media/catalog/a.jpg"></div>');

		expect(extractImageUrl($, logger)).toBe('https://panini.com.br/media/catalog/a.jpg');
		expect(logger.warn).toHaveBeenCalledTimes(0);
	});

	it('pagina sem imagem devolve string vazia sem warn', () => {
		const logger = { warn: jest.fn() };

		expect(extractImageUrl(page('<p>nada</p>'), logger)).toBe('');
		expect(logger.warn).toHaveBeenCalledTimes(0);
	});

	it.each(FIXTURES)('C2514 fixture %s -> imagem https curta sem warn', (name) => {
		const logger = { warn: jest.fn() };
		const $ = cheerio.load(fs.readFileSync(path.join(__dirname, '..', '..', 'fixtures', name), 'utf8'));

		const image = extractImageUrl($, logger);

		expect(image.startsWith('https://')).toBe(true);
		expect(image.length).toBeGreaterThan(50);
		expect(image.length).toBeLessThanOrEqual(150);
		expect(logger.warn).toHaveBeenCalledTimes(0);
	});
});

const MEDIA_URL = 'https://panini.com.br/media/catalog/product/m/o/foto.jpg';
const MEDIA_URL_2 = 'https://panini.com.br/media/catalog/product/m/o/foto_2.jpg';
const PLACEHOLDER_URL =
	'https://panini.com.br/media/catalog/product/placeholder/default/panini-placeholder.png?optimize=medium';
const CF_JSON_LD = 'https://d14d9vp3wdof84.cloudfront.net/image/1/image_a/-S897-f.webp';
const CF_IMG = 'https://d14d9vp3wdof84.cloudfront.net/image/1/image_a/-S350-FWEBP';
const NEIGHBOR_IMG = 'https://d14d9vp3wdof84.cloudfront.net/image/2/image_b/-S135-FWEBP';

function ldPage(image: unknown, body = ''): cheerio.CheerioAPI {
	const product = { '@type': 'Product', name: 'Produto', ...(image === undefined ? {} : { image }) };
	return cheerio.load(
		`<html><head><script type="application/ld+json">${JSON.stringify(product)}</script></head><body>${body}</body></html>`
	);
}

const NEIGHBOR_BLOCK = `<div class="volume-container-wrapper"><img alt="Proximo volume" src="${NEIGHBOR_IMG}"></div>`;

describe('extractImageUrl (image do JSON-LD Product)', () => {
	it('C3223 JSON-LD com foto em /media e volume vizinho cloudfront: o /media do JSON-LD vence', () => {
		const $ = ldPage([MEDIA_URL], NEIGHBOR_BLOCK);

		expect(extractImageUrl($, { warn: jest.fn() })).toBe(MEDIA_URL);
	});

	it('C3224 JSON-LD so com placeholder e volume vizinho cloudfront: imageUrl vazio', () => {
		const $ = ldPage([PLACEHOLDER_URL], NEIGHBOR_BLOCK);

		expect(extractImageUrl($, { warn: jest.fn() })).toBe('');
	});

	it('C3226 JSON-LD cloudfront e <img> cloudfront no corpo: o <img> vence', () => {
		const $ = ldPage([CF_JSON_LD], `<div class="gallery-placeholder"><img src="${CF_IMG}"></div>`);

		expect(extractImageUrl($, { warn: jest.fn() })).toBe(CF_IMG);
	});

	it('C3227 JSON-LD cloudfront sem <img> cloudfront e com <script> com -S350-FWEBP: o -S897-f.webp do JSON-LD vence', () => {
		const product = JSON.stringify({ '@type': 'Product', name: 'Produto', image: [CF_JSON_LD] });
		const $ = cheerio.load(
			`<html><head><script>var gallery = {"image":"${CF_IMG}"};</script>` +
				`<script type="application/ld+json">${product}</script></head><body></body></html>`
		);

		expect(extractImageUrl($, { warn: jest.fn() })).toBe(CF_JSON_LD);
	});

	it('C3228 image como string: devolve a propria URL', () => {
		expect(extractImageUrl(ldPage(MEDIA_URL), { warn: jest.fn() })).toBe(MEDIA_URL);
	});

	it('C3229 image em array com o 1o placeholder e o 2o em /media: devolve o 2o', () => {
		expect(extractImageUrl(ldPage([PLACEHOLDER_URL, MEDIA_URL_2]), { warn: jest.fn() })).toBe(MEDIA_URL_2);
	});

	it('C3230 image como ImageObject com url: devolve a url', () => {
		expect(extractImageUrl(ldPage({ '@type': 'ImageObject', url: MEDIA_URL }), { warn: jest.fn() })).toBe(MEDIA_URL);
		expect(
			extractImageUrl(ldPage([{ '@type': 'ImageObject', url: MEDIA_URL_2 }]), { warn: jest.fn() })
		).toBe(MEDIA_URL_2);
	});

	it('C3231 candidatos hostis (nao http, javascript:, acima de 2048) e depois um valido: o valido, 1 warn por descartado', () => {
		const logger = { warn: jest.fn() };
		const tooLong = `https://panini.com.br/media/${'a'.repeat(2048)}.jpg`;
		const $ = ldPage(['ftp://panini.com.br/foto.jpg', 'javascript:alert(1)', tooLong, MEDIA_URL]);

		expect(extractImageUrl($, logger)).toBe(MEDIA_URL);
		expect(logger.warn).toHaveBeenCalledTimes(3);
		const fields = logger.warn.mock.calls.map(call => (call[1] as { field: string }).field);
		expect(fields).toEqual(['imageUrl', 'imageUrl', 'imageUrl']);
		expect(JSON.stringify(logger.warn.mock.calls)).not.toContain(tooLong);
	});

	it('C3225 sem image no JSON-LD, so offers.url, Organization, logo e /rest/ em <script>: nunca devolve pagina, logo nem /rest/', () => {
		const logger = { warn: jest.fn() };
		const product = {
			'@type': 'Product',
			name: 'Produto',
			offers: { '@type': 'Offer', url: 'https://panini.com.br/produto', availability: 'https://schema.org/InStock' }
		};
		const organization = {
			'@type': 'Organization',
			url: 'https://panini.com.br/',
			logo: 'https://panini.com.br/media/logo/stores/1/panini-logo.png'
		};
		const $ = cheerio.load(
			`<html><head>
			<script type="application/ld+json">${JSON.stringify(product)}</script>
			<script type="application/ld+json">${JSON.stringify(organization)}</script>
			<script>var cfg = {"url":"/rest/default/V1/products-render-info?searchCriteria=1"};</script>
			<script>var site = {"url":"https://panini.com.br/rest/V1/products-render-info"};</script>
			</head><body><p>sem imagem</p></body></html>`
		);

		const image = extractImageUrl($, logger);

		expect(image).toBe('');
		expect(image).not.toBe('https://panini.com.br/');
		expect(image).not.toContain('panini-logo');
		expect(image).not.toContain('/rest/');
	});

	it('C3232 campo url de JSON generico em <script> so vale com extensao de imagem ou host de CDN, e sem logo', () => {
		const script = (json: string): cheerio.CheerioAPI => cheerio.load(`<html><body><script>var a = ${json};</script></body></html>`);

		expect(extractImageUrl(script('{"url":"https://panini.com.br/"}'), { warn: jest.fn() })).toBe('');
		expect(
			extractImageUrl(script('{"url":"https://panini.com.br/media/logo/panini-logo.png"}'), { warn: jest.fn() })
		).toBe('');
		expect(
			extractImageUrl(script('{"url":"https://example.cloudfront.net/image.png"}'), { warn: jest.fn() })
		).toBe('https://example.cloudfront.net/image.png');
		expect(
			extractImageUrl(script('{"url":"https://example.cloudfront.net/image/1/-S350-FWEBP"}'), { warn: jest.fn() })
		).toBe('https://example.cloudfront.net/image/1/-S350-FWEBP');
	});

	it('C3260 image do JSON-LD com /rest/ e logo do site antes da foto: devolve a foto; so com os dois e sem outra imagem: vazio', () => {
		const rest = 'https://panini.com.br/rest/default/V1/x.jpg';
		const logo = 'https://panini.com.br/media/logo/stores/1/panini-logo_2_2_1.png';
		const photo = 'https://panini.com.br/media/catalog/product/f/o/foto.jpg';

		expect(extractImageUrl(ldPage([rest, logo, photo]), { warn: jest.fn() })).toBe(photo);
		expect(extractImageUrl(ldPage([rest, logo]), { warn: jest.fn() })).toBe('');
	});

	it('C3261 foto com logo dentro de palavra (prologo.jpg) vale no JSON-LD e em <script>', () => {
		const photo = 'https://panini.com.br/media/catalog/product/p/r/prologo.jpg';

		expect(extractImageUrl(ldPage([photo]), { warn: jest.fn() })).toBe(photo);
		expect(extractImageUrl(page(`<script>var a = "${photo}";</script>`), { warn: jest.fn() })).toBe(photo);
		expect(
			extractImageUrl(page('<script>var a = "https://panini.com.br/media/logo/stores/1/panini-logo.png";</script>'), {
				warn: jest.fn()
			})
		).toBe('');
	});

	it('C3266 logo2.png, logo@2x.png e logoPanini.png sao descartados no JSON-LD, em <script> e em <img> local; prologo.jpg e catalogo.jpg valem', () => {
		const base = 'https://panini.com.br/media/catalog/product/x/y/';
		for (const name of ['logo2.png', 'logo@2x.png', 'logoPanini.png']) {
			expect(extractImageUrl(ldPage([base + name]), { warn: jest.fn() })).toBe('');
			expect(extractImageUrl(page(`<script>var a = "${base + name}";</script>`), { warn: jest.fn() })).toBe('');
			expect(extractImageUrl(page(`<img src="/media/catalog/product/x/y/${name}">`), { warn: jest.fn() })).toBe('');
		}
		for (const name of ['prologo.jpg', 'catalogo.jpg']) {
			expect(extractImageUrl(ldPage([base + name]), { warn: jest.fn() })).toBe(base + name);
			expect(extractImageUrl(page(`<script>var a = "${base + name}";</script>`), { warn: jest.fn() })).toBe(base + name);
			expect(extractImageUrl(page(`<img src="/media/catalog/product/x/y/${name}">`), { warn: jest.fn() })).toBe(base + name);
		}
	});

	it('C3263 image com 25 candidatos hostis: a foto da 21a posicao em diante nao e lida (teto 20); aninhado alem da profundidade 2 e ignorado; nada lanca', () => {
		const hostile = Array.from({ length: 20 }, (_unused, index) => `https://panini.com.br/rest/V1/${index}.jpg`);
		// sem extensao: as heuristicas de <script> (que leem o proprio bloco JSON-LD) nao a encontram sozinhas
		const photo = 'https://panini.com.br/media/catalog/product/f/o/foto-sem-extensao';
		const beyondCap = [...hostile, photo, ...hostile.slice(0, 4)];
		const atCap = [...hostile.slice(0, 19), photo, ...hostile.slice(0, 5)];

		expect(() => extractImageUrl(ldPage(beyondCap), { warn: jest.fn() })).not.toThrow();
		expect(extractImageUrl(ldPage(beyondCap), { warn: jest.fn() })).toBe('');
		expect(extractImageUrl(ldPage(atCap), { warn: jest.fn() })).toBe(photo);

		expect(() => extractImageUrl(ldPage([[[photo]]]), { warn: jest.fn() })).not.toThrow();
		expect(extractImageUrl(ldPage([[[photo]]]), { warn: jest.fn() })).toBe('');
		expect(extractImageUrl(ldPage([[photo]]), { warn: jest.fn() })).toBe(photo);
	});

	it('C3264 JSON-LD /media com "cloudfront" so na query e volume vizinho cloudfront: a foto do JSON-LD (o host decide)', () => {
		const withQuery = `${MEDIA_URL}?x=cloudfront`;
		const lookalikeHost = 'https://notcloudfront.net/product/foto.jpg';

		expect(extractImageUrl(ldPage([withQuery], NEIGHBOR_BLOCK), { warn: jest.fn() })).toBe(withQuery);
		expect(extractImageUrl(ldPage([lookalikeHost], NEIGHBOR_BLOCK), { warn: jest.fn() })).toBe(lookalikeHost);
	});

	it('C3265 20 candidatos de imagem invalidos distintos: exatamente 5 avisos de imageUrl; com 3 invalidos: 3 avisos', () => {
		const invalid = (count: number): string[] =>
			Array.from({ length: count }, (_unused, index) => `ftp://panini.com.br/${index}.jpg`);

		const many = { warn: jest.fn() };
		expect(extractImageUrl(ldPage(invalid(20)), many)).toBe('');
		expect(many.warn).toHaveBeenCalledTimes(5);
		const fields = many.warn.mock.calls.map(call => (call[1] as { field: string }).field);
		expect(fields).toEqual(['imageUrl', 'imageUrl', 'imageUrl', 'imageUrl', 'imageUrl']);

		const few = { warn: jest.fn() };
		expect(extractImageUrl(ldPage(invalid(3)), few)).toBe('');
		expect(few.warn).toHaveBeenCalledTimes(3);
	});

	it('C3258 pagina sem JSON-LD Product cuja unica imagem e BANNER_*.jpg em /media: imageUrl vazio (filtro ignora caixa)', () => {
		const $ = page('<img src="/media/panini/category/BANNER_225X293_MSP.jpg">');

		expect(extractImageUrl($, { warn: jest.fn() })).toBe('');
	});
});
