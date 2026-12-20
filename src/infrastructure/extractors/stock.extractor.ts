import * as cheerio from 'cheerio';
import { Logger } from '../../domain/logger';
import { consoleLogger } from '../logger';
import { createJsonLdReader } from './jsonLdProduct';

type StockSignal = boolean | null;

const OUT_OF_STOCK_AVAILABILITY = ['outofstock', 'discontinued', 'soldout'];
const IN_STOCK_AVAILABILITY = ['instock', 'preorder', 'limitedavailability', 'onlineonly', 'instoreonly'];

/**
 * Sinal 1: classes dentro de `.product-info-main`, o bloco do produto da PDP.
 *
 * O escopo e obrigatorio: o bloco de volumes relacionados (`.volume-container-wrapper`) traz
 * `div.stock.unavailable` ("Fora de estoque") de OUTROS produtos, e ler o texto do `body` marcava como
 * esgotado produtos em estoque. `#product-addtocart-button` nao serve: vem `disabled` mesmo em estoque.
 */
function readStockFromProductBlock($: cheerio.CheerioAPI): StockSignal {
	const main = $('.product-info-main');
	if (main.length === 0) {
		return null;
	}

	// `.product-info-main .product-info-stock-sku .stock.unavailable` ("Fora de estoque")
	if (main.find('.stock.unavailable').length > 0) {
		return false;
	}
	if (main.find('.stock.available').length > 0) {
		return true;
	}
	// Produto esgotado com formulario de aviso: `.product.alert.stock > h5` ("Produto Indisponivel")
	if (main.find('.product.alert.stock h5').length > 0) {
		return false;
	}
	return null;
}

function availabilityToSignal(value: unknown): StockSignal {
	if (typeof value !== 'string') {
		return null;
	}
	const normalized = value.toLowerCase();
	if (OUT_OF_STOCK_AVAILABILITY.some(token => normalized.includes(token))) {
		return false;
	}
	if (IN_STOCK_AVAILABILITY.some(token => normalized.includes(token))) {
		return true;
	}
	return null;
}

/**
 * Sinal 2: JSON-LD `Product` -> `offers.availability`. A pagina traz varios blocos `ld+json`
 * (nem todos Product, e um pode vir malformado): cada um e lido isolado, sem lancar.
 */
function readStockFromJsonLd(readJsonLd: () => unknown[][]): StockSignal {
	for (const availabilities of readJsonLd()) {
		const signals = availabilities.map(availabilityToSignal);
		if (signals.includes(true)) {
			return true;
		}
		if (signals.includes(false)) {
			return false;
		}
	}
	return null;
}

/** Resultado do estoque: `determined=false` = nenhum sinal, `inStock` caiu no default `true`. */
export interface StockResult {
	inStock: boolean;
	determined: boolean;
}

/**
 * Estoque com a informacao de qual sinal decidiu. Classes do bloco do produto primeiro, JSON-LD de produto
 * depois; sem nenhum sinal, `{ inStock: true, determined: false }` (contrato antigo mantido). Nunca le o texto do `body`.
 * `readJsonLd` e o leitor da pagina (ver `createJsonLdReader`); so e invocado quando as classes nao decidem.
 */
export function extractStockSignal(
	$: cheerio.CheerioAPI,
	logger: Logger = consoleLogger,
	readJsonLd: () => unknown[][] = createJsonLdReader($, logger)
): StockResult {
	const fromBlock = readStockFromProductBlock($);
	if (fromBlock !== null) {
		return { inStock: fromBlock, determined: true };
	}
	const fromJsonLd = readStockFromJsonLd(readJsonLd);
	if (fromJsonLd !== null) {
		return { inStock: fromJsonLd, determined: true };
	}
	return { inStock: true, determined: false };
}

/**
 * Determines if the product is in stock (sem nenhum sinal, `true`). Ver `extractStockSignal` para saber se o
 * resultado foi determinado por um sinal.
 */
export function extractStockStatus(
	$: cheerio.CheerioAPI,
	logger: Logger = consoleLogger,
	readJsonLd: () => unknown[][] = createJsonLdReader($, logger)
): boolean {
	return extractStockSignal($, logger, readJsonLd).inStock;
}
