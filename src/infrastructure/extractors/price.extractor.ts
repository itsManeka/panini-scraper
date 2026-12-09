import * as cheerio from 'cheerio';
import { ProductNotFoundError } from '../../domain/product.repository';
import { Logger } from '../../domain/logger';
import { consoleLogger } from '../logger';
import { warnDiscarded } from './fieldGuard';

/** Maximo de chars do texto de preco lidos (apos trim). */
const MAX_PRICE_TEXT_LENGTH = 64;
/** Preco acima disto e descartado como lixo (D4). */
const MAX_PRICE = 1_000_000;

/**
 * Extracts product prices from the page
 */
export function extractPrices(
	$: cheerio.CheerioAPI,
	logger: Logger = consoleLogger
): { fullPrice: number; currentPrice: number } {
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
		const extracted = extractPriceFromText(priceText, logger);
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
		const extracted = extractPriceFromText(priceText, logger);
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
			const extracted = extractPriceFromText(priceText, logger);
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
function extractPriceFromText(text: string, logger: Logger): number {
	if (!text) return 0;

	// Le so o inicio do texto (apos trim): texto hostil gigante nunca chega ao regex inteiro
	const bounded = text.trim().slice(0, MAX_PRICE_TEXT_LENGTH);

	// Remove currency symbols and extract number
	const priceMatch = bounded.match(/[\d.,]+/);
	if (!priceMatch) return 0;

	const priceString = priceMatch[0].replace(/\./g, '').replace(',', '.');
	const value = parseFloat(priceString) || 0;

	if (!Number.isFinite(value) || value > MAX_PRICE) {
		// `length` e o comprimento real do texto (nao o corte de 64): diz no log o tamanho do que veio da pagina
		warnDiscarded(logger, 'price', text.trim(), text.length);
		return 0;
	}
	return value;
}
