import * as cheerio from 'cheerio';
import { Logger } from '../../domain/logger';
import { consoleLogger } from '../logger';

/** Teto de tamanho do id (SKU real ate 10 chars, slug real ate ~34). */
const MAX_ID_LENGTH = 64;

/** Primeiro char alfanumerico; depois letras, digitos, `_` e `-`. */
const ID_FORMAT = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

/** Quantos chars do id aparecem no log (nunca o id inteiro). */
const LOG_PREFIX_LENGTH = 8;

type IdSource = 'primario' | 'data-sku' | 'sku-text' | 'tabela' | 'url';

/**
 * Remove um rotulo do inicio do texto. "Referência" (com ou sem acento) vale com separador opcional.
 * "SKU" e "Código"/"Codigo" exigem separador: `:` (com espacos) ou espaco seguido de digito;
 * sem separador ("SKU123") o texto fica intacto. Case-insensitive; um rotulo por chamada.
 */
function stripReferenceLabel(text: string): string {
	return text.replace(/^\s*(?:refer[êe]ncia\s*:?|(?:sku|c[óo]digo)(?:\s*:|\s+(?=\d)))/i, '').trim();
}

/**
 * Valida o candidato a id (formato e tamanho). Vazio/ausente devolve null sem log;
 * candidato invalido devolve null e registra 1 warn com fonte, tamanho e prefixo curto.
 */
function acceptId(candidate: string | undefined, source: IdSource, logger: Logger): string | null {
	if (!candidate) {
		return null;
	}

	if (candidate.length <= MAX_ID_LENGTH && ID_FORMAT.test(candidate)) {
		return candidate;
	}

	logger.warn('Id de produto descartado: formato ou tamanho invalido', {
		source,
		length: candidate.length,
		prefix: candidate.slice(0, LOG_PREFIX_LENGTH)
	});
	return null;
}

/**
 * Extracts or generates a product ID (Reference/SKU)
 * Looks for the "Referência" field in the product details table.
 * Every candidate is validated (format + max length); an invalid one is logged and the chain moves on.
 */
export function extractProductId($: cheerio.CheerioAPI, url: string, logger: Logger = consoleLogger): string {
	// Primary method: Try to find reference in the product details table using data-th attribute
	const referenceCell = $('td[data-th="Referência"]');
	if (referenceCell.length > 0) {
		const primary = acceptId(referenceCell.text().trim(), 'primario', logger);
		if (primary) {
			return primary;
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
		const dataSku = element.attr('data-sku');
		// Com data-sku presente, so ele vale: o texto do elemento nao e id (evita aceitar texto solto
		// quando o data-sku e invalido).
		const id = dataSku
			? acceptId(dataSku, 'data-sku', logger)
			: acceptId(stripReferenceLabel(element.text()), 'sku-text', logger);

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
				const value = acceptId(cell.text().trim(), 'tabela', logger);
				if (value) {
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

	return acceptId(cleanId, 'url', logger) ?? `panini-${Date.now()}`;
}
