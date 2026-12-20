import * as cheerio from 'cheerio';
import { ProductEntity, Product } from '../domain/product.entity';
import {
	ProductRepository,
	HttpConfig,
	ProductScrapingError,
	InvalidUrlError
} from '../domain/product.repository';
import { Logger } from '../domain/logger';
import { consoleLogger } from './logger';
import { HttpClient, HttpRequestError } from './httpClient';
import { extractTitle } from './extractors/title.extractor';
import { extractPrices } from './extractors/price.extractor';
import { extractPreOrderStatus } from './extractors/preOrder.extractor';
import { extractStockSignal } from './extractors/stock.extractor';
import { extractIsbn } from './extractors/isbn.extractor';
import { createAvailabilitiesReader, createJsonLdProductsReader } from './extractors/jsonLdProduct';
import { extractImageUrl } from './extractors/image.extractor';
import { extractFormat } from './extractors/format.extractor';
import { extractContributors } from './extractors/contributors.extractor';
import { extractProductId } from './extractors/productId.extractor';

/**
 * Panini website scraper service that implements the ProductRepository interface
 */
export class PaniniScraperService implements ProductRepository {
	private readonly httpClient: HttpClient;

	private readonly logger: Logger;

	constructor(config?: HttpConfig, logger: Logger = consoleLogger) {
		this.httpClient = new HttpClient(config);
		this.logger = logger;
	}

	/**
	 * Scrapes product information from a Panini product page
	 * @param url - The product page URL
	 * @returns Promise that resolves to product information
	 */
	async scrapeProduct(url: string): Promise<Product> {
		this.validateUrl(url);

		try {
			const response = await this.httpClient.get(url);
			const html = response.data;
			const $ = cheerio.load(html);

			// Extract product information from the page
			const title = this.extractTitle($);
			const { fullPrice, currentPrice } = extractPrices($, this.logger);
			const readProducts = createJsonLdProductsReader($, this.logger);
			const readJsonLd = createAvailabilitiesReader(readProducts);
			const isPreOrder = extractPreOrderStatus($, this.logger, readJsonLd);
			const { inStock, determined: stockDetermined } = extractStockSignal($, this.logger, readJsonLd);
			const isbn = extractIsbn(readProducts);
			const imageUrl = extractImageUrl($, this.logger, readProducts);
			const format = extractFormat($, this.logger);
			const contributors = extractContributors($, this.logger);
			const id = extractProductId($, url, this.logger);

			const product = new ProductEntity(
				title,
				fullPrice,
				currentPrice,
				isPreOrder,
				inStock,
				imageUrl,
				url,
				format,
				contributors,
				id,
				stockDetermined,
				isbn
			);

			return product.toJSON();
		} catch (error: unknown) {
			const errorMessage = error instanceof Error ? error.message : 'Unknown error occurred';
			const statusCode = error instanceof HttpRequestError ? error.statusCode : undefined;
			throw new ProductScrapingError(`Failed to scrape product: ${errorMessage}`, url, statusCode);
		}
	}

	/**
	 * Validates if the URL is a valid Panini product URL
	 */
	private validateUrl(url: string): void {
		if (!url || typeof url !== 'string') {
			throw new InvalidUrlError(url);
		}

		const urlRegex = /^https?:\/\/(www\.)?panini\.com\.br/;
		if (!urlRegex.test(url)) {
			throw new InvalidUrlError(url);
		}
	}

	/**
	 * Extracts the product title from the page (delegates to the title extractor)
	 */
	private extractTitle($: cheerio.CheerioAPI): string {
		return extractTitle($, this.logger);
	}

	/**
	 * Updates the HTTP configuration
	 */
	updateConfig(config: HttpConfig): void {
		this.httpClient.updateConfig(config);
	}
}
