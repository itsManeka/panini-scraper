import { Product } from './product.entity';

/**
 * Represents a successfully scraped product with its URL.
 */
export interface ScrapedProduct {
    /** The URL that was scraped */
    url: string;
    /** The scraped product data */
    product: Product;
}

/**
 * Represents a failed scraping attempt with error details.
 */
export interface FailedProduct {
    /** The URL that failed to scrape */
    url: string;
    /** The error that occurred */
    error: ProductScrapingError;
    /** The error message */
    message: string;
}

/**
 * Result of batch scraping multiple product URLs.
 * Contains both successful and failed scraping attempts.
 */
export interface BatchScrapeResult {
    /** Successfully scraped products */
    successes: ScrapedProduct[];
    /** Failed scraping attempts with error details */
    failures: FailedProduct[];
    /** Total number of URLs processed */
    totalProcessed: number;
    /** Number of successful scrapes */
    successCount: number;
    /** Number of failed scrapes */
    failureCount: number;
}

/**
 * Repository interface for scraping product data.
 * 
 * This interface defines the contract for data access in the domain layer,
 * following the Repository pattern from Domain-Driven Design. It abstracts
 * the details of how product data is retrieved, allowing the domain layer
 * to remain independent of infrastructure concerns.
 * 
 * Implementations of this interface should handle all the technical details
 * of web scraping, HTTP requests, and HTML parsing.
 */
export interface ProductRepository {
    /**
     * Scrapes and retrieves product information from a given URL.
     * 
     * @param url - The full URL of the product page to scrape
     * @returns A promise that resolves to the scraped product information
     * @throws {InvalidUrlError} When the URL is invalid or not from the expected domain
     * @throws {RedirectNotAllowedError} When the page redirects to a destination that is not allowed; nothing is requested from it
     * @throws {ProductScrapingError} When scraping fails; `statusCode` is the HTTP status (404 = page does not exist) and is undefined without an HTTP response or on a page without title or price
     */
    scrapeProduct(url: string): Promise<Product>;
}

/**
 * Configuration options for HTTP requests.
 * 
 * This interface defines the available options for configuring the HTTP client
 * used for scraping operations. All properties are optional, allowing flexible
 * configuration based on specific needs.
 */
export interface HttpConfig {
    /** 
     * Proxy configuration for routing HTTP requests through a proxy server.
     * Useful for bypassing regional restrictions or load balancing.
     */
    proxy?: {
        /** The proxy server hostname or IP address */
        host: string;
        /** The proxy server port number */
        port: number;
        /** Optional authentication credentials for the proxy server */
        auth?: {
            /** Proxy authentication username */
            username: string;
            /** Proxy authentication password */
            password: string;
        };
    };

    /** Request timeout in milliseconds (default: 15000ms/15s) */
    timeout?: number;

    /** Custom HTTP headers to include in requests */
    headers?: Record<string, string>;

    /** 
     * Custom User-Agent string to use for requests.
     * If not provided, a realistic browser User-Agent will be used.
     */
    userAgent?: string;

    /**
     * Maximum size in bytes of a response body (default: 5242880, 5 MB). A larger response is rejected
     * with `HTTP request failed` and is not retried. A value that is not a finite number greater than 0
     * (NaN, Infinity, 0, negative, non-numeric) falls back to the default; there is no way to disable the cap.
     * There is no `maxBodyLength` option: it limits the request body and the client only sends GET requests.
     */
    maxContentLength?: number;

    /**
     * Hosts a 30x redirect may lead to (default: `panini.com.br` and `www.panini.com.br`). The list replaces the
     * default. Hosts are compared exactly, ignoring case: no wildcard, no implicit subdomain, and an item with a
     * scheme, port or path never matches. An empty list refuses every redirect; a value that is not an array of
     * non-empty strings falls back to the default; there is no way to turn the limit off.
     * It does not change which input URLs are accepted.
     */
    allowedRedirectHosts?: string[];

    /**
     * Retry policy for transient failures (network errors, 5xx, 429 and 403 responses).
     * Every field is optional; omitted or invalid fields (NaN, Infinity, negative) fall back to the HttpClient defaults.
     */
    retry?: {
        /** Maximum number of retries after the first attempt (default: 3, capped at 10). 0 disables retry. */
        maxRetries?: number;
        /** Base delay in milliseconds for the exponential backoff (default: 500). */
        baseDelayMs?: number;
        /** Upper bound in milliseconds for any single delay, including Retry-After (default: 8000). */
        maxDelayMs?: number;
    };
}

/**
 * Base error class for product scraping operations.
 * 
 * This error extends the standard Error class and adds context-specific
 * information about scraping failures, including the URL being scraped
 * and optional HTTP status codes.
 */
export class ProductScrapingError extends Error {
    /**
     * Creates a new ProductScrapingError.
     * 
     * @param message - Human-readable error description
     * @param url - The URL that was being scraped when the error occurred
     * @param statusCode - Optional HTTP status code associated with the error
     */
    constructor(
        message: string,
        public readonly url: string,
        public readonly statusCode?: number
    ) {
        super(message);
        this.name = 'ProductScrapingError';
    }
}

/**
 * Error thrown when a product cannot be found at the specified URL.
 * 
 * This typically occurs when:
 * - The product no longer exists
 * - The URL is incorrect
 * - The page structure has changed significantly
 */
export class ProductNotFoundError extends ProductScrapingError {
    /**
     * Creates a new ProductNotFoundError.
     * 
     * @param url - The URL where the product was not found
     */
    constructor(url: string) {
        super('Product not found or page structure has changed', url, 404);
        this.name = 'ProductNotFoundError';
    }
}

/**
 * Error thrown when the server answers with a redirect to a destination that is not allowed.
 *
 * The destination is refused before any request is sent to it, and the refusal is not retried. A destination is
 * allowed when it is http(s), has no userinfo and no port other than the default one of its protocol, and its
 * host is in `HttpConfig.allowedRedirectHosts`; a redirect from https to http is always refused. `statusCode` is always undefined.
 */
export class RedirectNotAllowedError extends ProductScrapingError {
    /**
     * Creates a new RedirectNotAllowedError.
     *
     * @param url - The URL that was requested
     * @param redirectTarget - Protocol, host and port of the refused destination (cut at 300 characters), never its userinfo, path or query
     */
    constructor(
        url: string,
        public readonly redirectTarget: string
    ) {
        super(`Redirect to a destination that is not allowed: ${redirectTarget}`, url);
        this.name = 'RedirectNotAllowedError';
    }
}

/**
 * Error thrown when an invalid URL is provided.
 * 
 * This occurs when:
 * - The URL format is malformed
 * - The host is not exactly panini.com.br or www.panini.com.br
 * - The URL has userinfo or a port other than the default one of its protocol
 * - The URL is empty or null
 */
export class InvalidUrlError extends ProductScrapingError {
    /**
     * Creates a new InvalidUrlError.
     * 
     * @param url - The invalid URL that was provided
     */
    constructor(url: string) {
        super('Invalid or malformed URL provided', url);
        this.name = 'InvalidUrlError';
    }
}
