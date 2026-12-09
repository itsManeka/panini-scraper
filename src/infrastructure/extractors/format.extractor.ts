import * as cheerio from 'cheerio';
import { Logger } from '../../domain/logger';
import { consoleLogger } from '../logger';
import { warnDiscarded } from './fieldGuard';

/** Teto do formato (real ate 11 chars). Acima disso o candidato e descartado. */
const MAX_FORMAT_LENGTH = 100;

/**
 * Devolve o candidato se couber no teto; senao registra o warn (1 por valor, a celula primaria
 * tambem aparece na tabela do fallback) e devolve null.
 */
function acceptFormat(value: string, logger: Logger, warned: Set<string>): string | null {
	if (!value) {
		return null;
	}
	if (value.length > MAX_FORMAT_LENGTH) {
		if (!warned.has(value)) {
			warned.add(value);
			warnDiscarded(logger, 'format', value);
		}
		return null;
	}
	return value;
}

/**
 * Extracts the product format (e.g., "Capa dura", "Brochura", "Digital")
 * Looks for the "Encadernação" field in the product details table
 */
export function extractFormat($: cheerio.CheerioAPI, logger: Logger = consoleLogger): string {
	const warned = new Set<string>();

	// Try to find format in the product details table using data-th attribute
	const formatCell = $('td[data-th="Encadernação"]');
	if (formatCell.length > 0) {
		const format = acceptFormat(formatCell.text().trim(), logger, warned);
		if (format) {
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
				const value = acceptFormat(cell.text().trim(), logger, warned);
				if (value) {
					return value;
				}
			}
		}
	}

	// Default format if not found
	return 'Formato não especificado';
}
