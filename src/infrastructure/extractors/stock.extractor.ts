import * as cheerio from 'cheerio';

/**
 * Determines if the product is in stock
 */
export function extractStockStatus($: cheerio.CheerioAPI): boolean {
	const outOfStockIndicators = [
		'produto indisponível',
		'fora de estoque',
		'esgotado',
		'sem estoque',
		'indisponível'
	];

	const pageText = $('body').text().toLowerCase();
	const isOutOfStock = outOfStockIndicators.some(indicator => pageText.includes(indicator));

	return !isOutOfStock;
}
