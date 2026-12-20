import * as cheerio from 'cheerio';
import { Logger } from '../../domain/logger';
import { consoleLogger } from '../logger';

function findProduct(node: unknown): Record<string, unknown> | null {
	if (Array.isArray(node)) {
		for (const item of node) {
			const found = findProduct(item);
			if (found) {
				return found;
			}
		}
		return null;
	}
	if (typeof node !== 'object' || node === null) {
		return null;
	}
	const record = node as Record<string, unknown>;
	const type = record['@type'];
	const isProduct = type === 'Product' || (Array.isArray(type) && type.includes('Product'));
	if (isProduct) {
		return record;
	}
	return findProduct(record['@graph']);
}

/**
 * Teto por bloco (bytes UTF-8). Um bloco acima dele e pulado antes do `JSON.parse`: o teto protege o custo do
 * parse, nao a sintaxe. Constante interna, nao configuravel.
 */
const MAX_BLOCK_BYTES = 256 * 1024;

/** Orcamento por chamada: no maximo 10 blocos lidos (parseados) e 1 MB somados. Constantes internas. */
const MAX_BLOCKS = 10;
const MAX_TOTAL_BYTES = 1024 * 1024;

/**
 * Um bloco JSON-LD `Product`, com os campos crus (sem validar): `availabilities` = `offers[].availability`;
 * `image` e `isbn` = o valor de `Product.image` / `Product.isbn` como veio (cada consumidor valida o seu).
 */
export interface JsonLdProduct {
	availabilities: unknown[];
	image: unknown;
	isbn: unknown;
}

/** Leitor preguicoso e memoizado dos blocos `Product` de uma pagina (ver `createJsonLdProductsReader`). */
export type JsonLdProductsReader = () => JsonLdProduct[];

/**
 * Nos `script[type="application/ld+json"]` da pagina, devolve um item por bloco `Product` (`availabilities`,
 * `image`, `isbn`). A pagina traz varios blocos (nem todos Product, e um pode vir
 * malformado ou acima de `MAX_BLOCK_BYTES`): cada um e lido isolado, sem lancar. Estourado o orcamento
 * (`MAX_BLOCKS` blocos ou `MAX_TOTAL_BYTES` somados), os blocos restantes sao ignorados com 1 warn.
 * O orcamento vale por chamada. O service cria 1 leitor por pagina (`createJsonLdProductsReader`), entao a pagina
 * e lida 1 vez e gera no maximo 1 warn; chamadas diretas a esta funcao mantem orcamento proprio.
 */
export function readJsonLdProducts($: cheerio.CheerioAPI, logger: Logger = consoleLogger): JsonLdProduct[] {
	const result: JsonLdProduct[] = [];
	let blocksRead = 0;
	let bytesRead = 0;
	for (const script of $('script[type="application/ld+json"]').toArray()) {
		const text = $(script).html() ?? '';
		const bytes = Buffer.byteLength(text, 'utf8');
		if (bytes > MAX_BLOCK_BYTES) {
			continue;
		}
		if (blocksRead >= MAX_BLOCKS || bytesRead + bytes > MAX_TOTAL_BYTES) {
			logger.warn('Orcamento de blocos JSON-LD estourado; blocos restantes ignorados', {
				field: 'jsonLd',
				blocksRead,
				bytesRead
			});
			break;
		}
		blocksRead += 1;
		bytesRead += bytes;
		let data: unknown;
		try {
			data = JSON.parse(text);
		} catch {
			continue;
		}
		const product = findProduct(data);
		if (!product) {
			continue;
		}
		const offers = Array.isArray(product['offers']) ? product['offers'] : [product['offers']];
		result.push({
			availabilities: offers.map(offer =>
				typeof offer === 'object' && offer !== null ? (offer as Record<string, unknown>)['availability'] : undefined
			),
			image: product['image'],
			isbn: product['isbn']
		});
	}
	return result;
}

/**
 * Nos blocos `Product` da pagina, devolve o `offers[].availability` de cada um, um array por bloco.
 * Derivado de `readJsonLdProducts` (mesmo orcamento e mesmo warn).
 */
export function readProductAvailabilities($: cheerio.CheerioAPI, logger: Logger = consoleLogger): unknown[][] {
	return readJsonLdProducts($, logger).map(product => product.availabilities);
}

/**
 * Leitor preguicoso e memoizado para uma pagina: a 1a chamada faz `readJsonLdProducts` (com o orcamento
 * dela) e as seguintes devolvem o mesmo array. O estado fica na closure, nao no modulo; criar o leitor nao le a pagina.
 * Disponibilidade, pre-venda, imagem e isbn leem desse mesmo leitor: a pagina e parseada 1 vez e avisa 1 vez.
 */
export function createJsonLdProductsReader($: cheerio.CheerioAPI, logger: Logger = consoleLogger): JsonLdProductsReader {
	let cached: JsonLdProduct[] | undefined;
	return () => {
		if (cached === undefined) {
			cached = readJsonLdProducts($, logger);
		}
		return cached;
	};
}

/**
 * Leitor memoizado so de `availabilities` (`unknown[][]`), derivado do leitor de produtos da pagina.
 */
export function createJsonLdReader($: cheerio.CheerioAPI, logger: Logger = consoleLogger): () => unknown[][] {
	return createAvailabilitiesReader(createJsonLdProductsReader($, logger));
}

/**
 * Leitor memoizado de `availabilities` (`unknown[][]`, um array por bloco `Product`) derivado de um leitor de
 * produtos ja existente: nao le a pagina de novo, so reaproveita o que `readProducts` devolve.
 */
export function createAvailabilitiesReader(readProducts: JsonLdProductsReader): () => unknown[][] {
	let cached: unknown[][] | undefined;
	return () => {
		if (cached === undefined) {
			cached = readProducts().map(product => product.availabilities);
		}
		return cached;
	};
}
