import * as cheerio from 'cheerio';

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

/**
 * Nos `script[type="application/ld+json"]` da pagina, devolve o `offers[].availability` (string) de cada
 * `Product`, um array por bloco com Product. A pagina traz varios blocos (nem todos Product, e um pode vir
 * malformado ou acima de `MAX_BLOCK_BYTES`): cada um e lido isolado, sem lancar.
 */
export function readProductAvailabilities($: cheerio.CheerioAPI): unknown[][] {
	const result: unknown[][] = [];
	for (const script of $('script[type="application/ld+json"]').toArray()) {
		const text = $(script).html() ?? '';
		if (Buffer.byteLength(text, 'utf8') > MAX_BLOCK_BYTES) {
			continue;
		}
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
