import * as cheerio from 'cheerio';

/**
 * Extracts the list of contributors (authors, artists, translators, etc.)
 * Looks for the "Autores" field in the product details table
 */
export function extractContributors($: cheerio.CheerioAPI): string[] {
	const contributors: string[] = [];

	// Try to find authors in the product details table using data-th attribute
	const authorsCell = $('td[data-th="Autores"]');
	if (authorsCell.length > 0) {
		const authorsText = authorsCell.text().trim();
		if (authorsText && authorsText.length > 0) {
			// Split by comma and trim each name
			const names = authorsText
				.split(',')
				.map(name => name.trim())
				.filter(name => name.length > 0 && name.length < 100);

			contributors.push(...names);
		}
	}

	// Fallback: Try to find in table rows by label if primary method failed
	if (contributors.length === 0) {
		const detailsTable = $('table.additional-attributes, #product-attribute-specs-table');
		if (detailsTable.length > 0) {
			const rows = detailsTable.find('tr');
			for (let i = 0; i < rows.length; i++) {
				const row = rows.eq(i);
				const cell = row.find('td[data-th]');
				const dataThValue = cell.attr('data-th');

				if (dataThValue &&
					(dataThValue.toLowerCase().includes('autor') ||
						dataThValue.toLowerCase().includes('roteiro') ||
						dataThValue.toLowerCase().includes('arte'))) {
					const value = cell.text().trim();
					if (value && value.length > 0) {
						// Split by comma and trim each name
						const names = value
							.split(',')
							.map(name => name.trim())
							.filter(name => name.length > 0 && name.length < 100);

						contributors.push(...names);
						break; // Found contributors, no need to continue
					}
				}
			}
		}
	}

	// Remove duplicates
	return Array.from(new Set(contributors));
}
