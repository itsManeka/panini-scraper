import * as cheerio from 'cheerio';

/**
 * Extracts or generates a product ID (Reference/SKU)
 * Looks for the "Referência" field in the product details table
 */
export function extractProductId($: cheerio.CheerioAPI, url: string): string {
	// Primary method: Try to find reference in the product details table using data-th attribute
	const referenceCell = $('td[data-th="Referência"]');
	if (referenceCell.length > 0) {
		const reference = referenceCell.text().trim();
		if (reference && reference.length > 0) {
			return reference;
		}
	}

	// Fallback 1: Try to find product ID in various places
	const idSelectors = [
		'[data-product-id]',
		'[data-sku]',
		'.product-sku',
		'.sku',
		'.product-code',
		'.reference',
		'.codigo-produto'
	];

	for (const selector of idSelectors) {
		const element = $(selector).first();
		const id = element.attr('data-product-id') ||
			element.attr('data-sku') ||
			element.text().trim();

		if (id) {
			return id;
		}
	}

	// Fallback 2: Try to find in product details table by label
	const detailsTable = $('table.additional-attributes, #product-attribute-specs-table');
	if (detailsTable.length > 0) {
		const rows = detailsTable.find('tr');
		for (let i = 0; i < rows.length; i++) {
			const row = rows.eq(i);
			const cell = row.find('td[data-th]');
			const dataThValue = cell.attr('data-th');

			if (dataThValue &&
				(dataThValue.toLowerCase().includes('referência') ||
					dataThValue.toLowerCase().includes('código') ||
					dataThValue.toLowerCase().includes('sku'))) {
				const value = cell.text().trim();
				if (value && value.length > 0) {
					return value;
				}
			}
		}
	}

	// Fallback 3: Try a broader search for reference in page text
	const allText = $('body').text();
	const globalReferenceMatch = allText.match(/referência[:\s]*([A-Z0-9-_]+)/i);
	if (globalReferenceMatch && globalReferenceMatch[1]) {
		return globalReferenceMatch[1];
	}

	// Fallback 4: Extract from URL
	const urlParts = url.split('/');
	const lastPart = urlParts[urlParts.length - 1];

	// Remove query parameters and file extensions
	const cleanId = lastPart.split('?')[0].split('.')[0];

	return cleanId || `panini-${Date.now()}`;
}
