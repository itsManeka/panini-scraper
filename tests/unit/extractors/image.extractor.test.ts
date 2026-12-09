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
