import * as cheerio from 'cheerio';
import { Logger } from '../../domain/logger';
import { consoleLogger } from '../logger';
import { readProductAvailabilities } from './jsonLdProduct';

/**
 * Sinal 1: `span.infobase-label-presale` visivel. Na PDP real ela fica FORA de `.product-info-main`
 * (irma da galeria) e so existe como elemento nas paginas de pre-venda, entao nao depende do bloco do produto.
 */
function hasVisiblePresaleLabel($: cheerio.CheerioAPI): boolean {
	const preOrderElement = $('.infobase-label-presale');
	if (preOrderElement.length === 0) {
		return false;
	}
	const preOrderText = preOrderElement.text().toLowerCase().trim();
	const display = preOrderElement.css('display');
	// Check if element exists and is not hidden
	return preOrderText.includes('pré-venda') && display !== 'none';
}

/** Sinal 2: JSON-LD `Product` com `offers.availability` PreOrder. */
function hasPreOrderJsonLd($: cheerio.CheerioAPI, logger: Logger): boolean {
	return readProductAvailabilities($, logger).some(availabilities =>
		availabilities.some(value => typeof value === 'string' && value.toLowerCase().includes('preorder'))
	);
}

/**
 * Determines if the product is available for pre-order.
 * Label de pre-venda visivel ou JSON-LD PreOrder. Nao le texto solto do body nem classes sem seletor real.
 */
export function extractPreOrderStatus($: cheerio.CheerioAPI, logger: Logger = consoleLogger): boolean {
	return hasVisiblePresaleLabel($) || hasPreOrderJsonLd($, logger);
}
