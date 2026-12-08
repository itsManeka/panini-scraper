import * as cheerio from 'cheerio';
import { ProductNotFoundError } from '../../domain/product.repository';

/**
 * Extracts the product title from the page
 */
export function extractTitle($: cheerio.CheerioAPI): string {
	// Try multiple selectors that might contain the product title
	const selectors = [
		'.product-title',
		'.product-name',
		'h1.title',
		'h1',
		'.page-title',
		'[data-testid="product-title"]'
	];

	for (const selector of selectors) {
		const title = $(selector).first().text().trim();
		if (title) {
			return title;
		}
	}

	throw new ProductNotFoundError('Could not find product title');
}
