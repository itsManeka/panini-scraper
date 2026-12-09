import * as cheerio from 'cheerio';
import { Logger } from '../../domain/logger';
import { ProductNotFoundError } from '../../domain/product.repository';
import { consoleLogger } from '../logger';
import { warnDiscarded } from './fieldGuard';

/** Teto do titulo (real ate 36 chars). Acima disso o titulo e truncado, nao descartado. */
const MAX_TITLE_LENGTH = 300;

/**
 * Extracts the product title from the page.
 * A title above the cap is truncated (the field is required) and logged.
 */
export function extractTitle($: cheerio.CheerioAPI, logger: Logger = consoleLogger): string {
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
			if (title.length > MAX_TITLE_LENGTH) {
				warnDiscarded(logger, 'title', title);
				return title.slice(0, MAX_TITLE_LENGTH);
			}
			return title;
		}
	}

	throw new ProductNotFoundError('Could not find product title');
}
