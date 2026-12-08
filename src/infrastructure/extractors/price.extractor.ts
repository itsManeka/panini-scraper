import * as cheerio from 'cheerio';
import { ProductNotFoundError } from '../../domain/product.repository';

/**
 * Extracts product prices from the page
 */
export function extractPrices($: cheerio.CheerioAPI): { fullPrice: number; currentPrice: number } {
	let fullPrice = 0;
	let currentPrice = 0;

	// Look for original/full price with Panini-specific selectors
	const fullPriceSelectors = [
		'.old-price',        // Panini specific class
		'.price-original',
		'.price-old',
		'.was-price',
		'.regular-price',
		'.price.old'
	];

	for (const selector of fullPriceSelectors) {
		const priceText = $(selector).first().text();
		const extracted = extractPriceFromText(priceText);
		if (extracted > 0) {
			fullPrice = extracted;
			break;
		}
	}

	// Look for current/sale price with Panini-specific selectors
	const currentPriceSelectors = [
		'.price-current',
		'.current-price',
		'.new-price',
		'.price-sale',
		'.sale-price',
		'.special-price',
		'.price.new',
		'.price'
	];

	for (const selector of currentPriceSelectors) {
		const priceText = $(selector).first().text();
		const extracted = extractPriceFromText(priceText);
		if (extracted > 0) {
			currentPrice = extracted;
			break;
		}
	}

	// Try general price selectors if nothing found
	if (currentPrice === 0) {
		const generalSelectors = [
			'.product-price',
			'[data-testid="price"]',
			'.value',
			'.amount',
			'.price-box .price'
		];

		for (const selector of generalSelectors) {
			const priceText = $(selector).first().text();
			const extracted = extractPriceFromText(priceText);
			if (extracted > 0) {
				currentPrice = extracted;
				break;
			}
		}
	}

	// If no full price found, assume current price is the full price
	if (fullPrice === 0) {
		fullPrice = currentPrice;
	}

	if (currentPrice === 0) {
		throw new ProductNotFoundError('Could not find product price');
	}

	return { fullPrice, currentPrice };
}

/**
 * Extracts numeric price from text
 */
export function extractPriceFromText(text: string): number {
	if (!text) return 0;

	// Remove currency symbols and extract number
	const priceMatch = text.match(/[\d.,]+/);
	if (!priceMatch) return 0;

	const priceString = priceMatch[0].replace(/\./g, '').replace(',', '.');
	return parseFloat(priceString) || 0;
}
