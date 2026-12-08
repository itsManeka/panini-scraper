import * as cheerio from 'cheerio';

/**
 * Determines if the product is available for pre-order
 */
export function extractPreOrderStatus($: cheerio.CheerioAPI): boolean {
	// First, check for specific Panini pre-order class
	const preOrderElement = $('.infobase-label-presale');
	if (preOrderElement.length > 0) {
		const preOrderText = preOrderElement.text().toLowerCase().trim();
		const display = preOrderElement.css('display');
		// Check if element exists and is not hidden
		if (preOrderText.includes('pré-venda') && display !== 'none') {
			return true;
		}
	}

	// Check for other pre-order indicators in specific sections
	const preOrderSelectors = [
		'.product-availability',
		'.availability-info',
		'.product-status',
		'.status-info',
		'.preorder-info'
	];

	for (const selector of preOrderSelectors) {
		const element = $(selector);
		if (element.length > 0) {
			const text = element.text().toLowerCase();
			if (text.includes('pré-venda') || text.includes('pre-order') || text.includes('pré-lançamento')) {
				return true;
			}
		}
	}

	// As a fallback, check for pre-order indicators but be more specific
	// Only check in product-specific areas, not the entire page
	const productArea = $('.product-main, .product-info, .product-details').text().toLowerCase();
	if (productArea) {
		const preOrderIndicators = ['pré-venda', 'pre-order', 'pré-lançamento'];
		return preOrderIndicators.some(indicator => productArea.includes(indicator));
	}

	return false;
}
