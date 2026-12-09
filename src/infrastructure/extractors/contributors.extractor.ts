import * as cheerio from 'cheerio';
import { Logger } from '../../domain/logger';
import { consoleLogger } from '../logger';
import { warnDiscarded } from './fieldGuard';

/** Teto do texto bruto da celula (real ate 55 chars). Acima disso descarta tudo. */
const MAX_RAW_LENGTH = 2000;

/** Teto por nome (o corte `< 100` ja existia, agora com warn). */
const MAX_NAME_LENGTH = 99;

/** Teto de nomes na lista (real ate 4). */
const MAX_NAMES = 30;

/**
 * Quebra o texto bruto em nomes aplicando os tetos; cada violacao gera 1 warn.
 * `seen` evita warn repetido quando a mesma celula e lida de novo pelo fallback.
 */
function parseNames(raw: string, logger: Logger, seen: Set<string>): string[] {
	if (raw.length > MAX_RAW_LENGTH) {
		if (!seen.has(raw)) {
			warnDiscarded(logger, 'contributors', raw);
		}
		return [];
	}

	if (seen.has(raw)) {
		return [];
	}

	const names: string[] = [];
	for (const part of raw.split(',')) {
		const name = part.trim();
		if (name.length === 0) {
			continue;
		}
		if (name.length > MAX_NAME_LENGTH) {
			warnDiscarded(logger, 'contributors.name', name);
			continue;
		}
		names.push(name);
	}

	if (names.length > MAX_NAMES) {
		warnDiscarded(logger, 'contributors.count', raw, names.length);
		return names.slice(0, MAX_NAMES);
	}
	return names;
}

/**
 * Extracts the list of contributors (authors, artists, translators, etc.)
 * Looks for the "Autores" field in the product details table
 */
export function extractContributors($: cheerio.CheerioAPI, logger: Logger = consoleLogger): string[] {
	const contributors: string[] = [];
	const seen = new Set<string>();

	// Try to find authors in the product details table using data-th attribute
	const authorsCell = $('td[data-th="Autores"]');
	if (authorsCell.length > 0) {
		const authorsText = authorsCell.text().trim();
		if (authorsText && authorsText.length > 0) {
			contributors.push(...parseNames(authorsText, logger, seen));
			seen.add(authorsText);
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
						contributors.push(...parseNames(value, logger, seen));
						seen.add(value);
						break; // Found contributors, no need to continue
					}
				}
			}
		}
	}

	// Remove duplicates
	return Array.from(new Set(contributors));
}
