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
 * Nos `script[type="application/ld+json"]` da pagina, devolve o `offers[].availability` de cada
 * `Product`, um array por bloco com Product. A pagina traz varios blocos (nem todos Product, e um pode vir
 * malformado ou acima de `MAX_BLOCK_BYTES`): cada um e lido isolado, sem lancar. Estourado o orcamento
 * (`MAX_BLOCKS` blocos ou `MAX_TOTAL_BYTES` somados), os blocos restantes sao ignorados com 1 warn.
 * O orcamento vale por chamada: `extractStockStatus` e `extractPreOrderStatus` chamam cada um, entao uma pagina
 * hostil custa ate 2x o orcamento de `JSON.parse` e gera ate 2 warns.
 */
export function readProductAvailabilities($: cheerio.CheerioAPI, logger: Logger = consoleLogger): unknown[][] {
	const result: unknown[][] = [];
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
		result.push(
			offers.map(offer =>
				typeof offer === 'object' && offer !== null ? (offer as Record<string, unknown>)['availability'] : undefined
			)
		);
	}
	return result;
}
