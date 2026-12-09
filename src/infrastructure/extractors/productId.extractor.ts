import * as cheerio from 'cheerio';

/** Remove o rotulo "Referência" (com ou sem acento, com ou sem dois pontos) do inicio do texto. */
function stripReferenceLabel(text: string): string {
	return text.replace(/^\s*refer[êe]ncia\s*:?/i, '').trim();
}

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

	// Fallback 1: seletores estruturados de SKU. `[data-product-id]` nao entra: o Magento guarda ali o id
	// numerico do produto, que nao e a referencia (PK do GibiPromo). O texto de `.sku` vem com o rotulo
	// "Referência  <SKU>", tirado por stripReferenceLabel.
	const idSelectors = [
		'[data-sku]',
		'.product-sku',
		'.sku',
		'.product-code',
		'.reference',
		'.codigo-produto'
	];

	for (const selector of idSelectors) {
		const element = $(selector).first();
		const id = element.attr('data-sku') ||
			stripReferenceLabel(element.text());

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

	// Fallback 3 (leitura do texto do body) removido: o texto livre da pagina nao e fonte de id
	// (classe de falso positivo da f790). Sem seletor estruturado, a cadeia cai na URL.

	// Fallback 4: Extract from URL
	const urlParts = url.split('/');
	const lastPart = urlParts[urlParts.length - 1];

	// Remove query parameters and file extensions
	const cleanId = lastPart.split('?')[0].split('.')[0];

	return cleanId || `panini-${Date.now()}`;
}
