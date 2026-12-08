import * as cheerio from 'cheerio';

/**
 * Extracts the product format (e.g., "Capa dura", "Brochura", "Digital")
 * Looks for the "Encadernação" field in the product details table
 */
export function extractFormat($: cheerio.CheerioAPI): string {
	// Try to find format in the product details table using data-th attribute
	const formatCell = $('td[data-th="Encadernação"]');
	if (formatCell.length > 0) {
		const format = formatCell.text().trim();
		if (format && format.length > 0) {
			return format;
		}
	}

	// Fallback: Try to find in table rows by label
	const detailsTable = $('table.additional-attributes, #product-attribute-specs-table');
	if (detailsTable.length > 0) {
		const rows = detailsTable.find('tr');
		for (let i = 0; i < rows.length; i++) {
			const row = rows.eq(i);
			const cell = row.find('td[data-th]');
			const dataThValue = cell.attr('data-th');

			if (dataThValue &&
				(dataThValue.toLowerCase().includes('encadernação') ||
					dataThValue.toLowerCase().includes('formato'))) {
				const value = cell.text().trim();
				if (value && value.length > 0) {
					return value;
				}
			}
		}
	}

	// Default format if not found
	return 'Formato não especificado';
}
