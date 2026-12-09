import * as cheerio from 'cheerio';

type StockSignal = boolean | null;

const OUT_OF_STOCK_AVAILABILITY = ['outofstock', 'discontinued', 'soldout'];
const IN_STOCK_AVAILABILITY = ['instock', 'preorder', 'limitedavailability', 'onlineonly', 'instoreonly'];

/**
 * Sinal 1: classes dentro de `.product-info-main`, o bloco do produto da PDP.
 *
 * O escopo e obrigatorio: o bloco de volumes relacionados (`.volume-container-wrapper`) traz
 * `div.stock.unavailable` ("Fora de estoque") de OUTROS produtos, e ler o texto do `body` marcava como
 * esgotado produtos em estoque. `#product-addtocart-button` nao serve: vem `disabled` mesmo em estoque.
 */
function readStockFromProductBlock($: cheerio.CheerioAPI): StockSignal {
	const main = $('.product-info-main');
	if (main.length === 0) {
		return null;
	}

	// `.product-info-main .product-info-stock-sku .stock.unavailable` ("Fora de estoque")
	if (main.find('.stock.unavailable').length > 0) {
		return false;
	}
	if (main.find('.stock.available').length > 0) {
		return true;
	}
	// Produto esgotado com formulario de aviso: `.product.alert.stock > h5` ("Produto Indisponivel")
	if (main.find('.product.alert.stock h5').length > 0) {
		return false;
	}
	return null;
}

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

function availabilityToSignal(value: unknown): StockSignal {
	if (typeof value !== 'string') {
		return null;
	}
	const normalized = value.toLowerCase();
	if (OUT_OF_STOCK_AVAILABILITY.some(token => normalized.includes(token))) {
		return false;
	}
	if (IN_STOCK_AVAILABILITY.some(token => normalized.includes(token))) {
		return true;
	}
	return null;
}

/**
 * Sinal 2: JSON-LD `Product` -> `offers.availability`. A pagina traz varios blocos `ld+json`
 * (nem todos Product, e um pode vir malformado): cada um e lido isolado, sem lancar.
 */
function readStockFromJsonLd($: cheerio.CheerioAPI): StockSignal {
	const scripts = $('script[type="application/ld+json"]').toArray();
	for (const script of scripts) {
		let data: unknown;
		try {
			data = JSON.parse($(script).html() ?? '');
		} catch {
			continue;
		}
		const product = findProduct(data);
		if (!product) {
			continue;
		}
		const offers = Array.isArray(product['offers']) ? product['offers'] : [product['offers']];
		const signals = offers.map(offer =>
			typeof offer === 'object' && offer !== null
				? availabilityToSignal((offer as Record<string, unknown>)['availability'])
				: null
		);
		if (signals.includes(true)) {
			return true;
		}
		if (signals.includes(false)) {
			return false;
		}
	}
	return null;
}

/**
 * Determines if the product is in stock.
 * Classes do bloco do produto primeiro, JSON-LD de produto depois; sem nenhum sinal, em estoque
 * (contrato antigo mantido). Nunca le o texto do `body`.
 */
export function extractStockStatus($: cheerio.CheerioAPI): boolean {
	const fromBlock = readStockFromProductBlock($);
	if (fromBlock !== null) {
		return fromBlock;
	}
	return readStockFromJsonLd($) ?? true;
}
