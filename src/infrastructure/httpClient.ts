import axios, { AxiosInstance, AxiosRequestConfig, AxiosResponse } from 'axios';
import { HttpConfig } from '../domain/product.repository';

/** Browser User-Agent pool rotated round-robin; the first entry is the historical default (Chrome 120). */
const USER_AGENT_POOL: readonly string[] = [
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Safari/605.1.15',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:121.0) Gecko/20100101 Firefox/121.0',
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
];

/**
 * HTTP client wrapper that provides a configurable interface for making HTTP requests.
 * 
 * This class encapsulates Axios functionality, providing a clean interface for HTTP operations
 * with support for custom headers, timeouts, and proxy configuration. It follows the
 * Infrastructure layer pattern in Clean Architecture, isolating external HTTP concerns.
 * 
 * @example
 * Basic usage:
 * ```typescript
 * const client = new HttpClient({ timeout: 5000 });
 * const response = await client.get('https://example.com');
 * ```
 * 
 * @example
 * With proxy configuration:
 * ```typescript
 * const client = new HttpClient({
 *   timeout: 10000,
 *   proxy: {
 *     host: 'proxy.example.com',
 *     port: 8080,
 *     auth: { username: 'user', password: 'pass' }
 *   }
 * });
 * ```
 */
export class HttpClient {
    /** Internal Axios instance used for making HTTP requests */
    private readonly client: AxiosInstance;
    private readonly maxRetries: number;
    private readonly baseDelayMs: number;
    private readonly maxDelayMs: number;
    private readonly sleep: (ms: number) => Promise<void>;
    /** True while no explicit User-Agent was given: each attempt takes the next pool entry. */
    private rotateUserAgent: boolean;
    private uaIndex = 0;

    /**
     * Creates a new HttpClient instance with the specified configuration.
     * 
     * Initializes an Axios instance with browser-like headers to avoid detection
     * as a bot. The default timeout is 15 seconds, and the User-Agent mimics
     * a modern Chrome browser.
     * 
     * @param config - Optional HTTP configuration options
     */
    constructor(config?: HttpConfig, options?: { sleep?: (ms: number) => Promise<void> }) {
        this.maxRetries = Math.max(0, config?.retry?.maxRetries ?? 3);
        this.baseDelayMs = config?.retry?.baseDelayMs ?? 500;
        this.maxDelayMs = config?.retry?.maxDelayMs ?? 8000;
        this.sleep = options?.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

        const headerUa = HttpClient.findUserAgentKey(config?.headers);
        this.rotateUserAgent = !config?.userAgent && headerUa === undefined;

        const axiosConfig: AxiosRequestConfig = {
            timeout: config?.timeout || 15000,
            headers: {
                'User-Agent': config?.userAgent || USER_AGENT_POOL[0],
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
                'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8',
                'Accept-Encoding': 'gzip, deflate, br',
                'DNT': '1',
                'Connection': 'keep-alive',
                'Upgrade-Insecure-Requests': '1',
                'Sec-Fetch-Dest': 'document',
                'Sec-Fetch-Mode': 'navigate',
                'Sec-Fetch-Site': 'none',
                'Sec-Fetch-User': '?1',
                'Cache-Control': 'max-age=0',
                ...config?.headers
            }
        };

        if (headerUa !== undefined && headerUa !== 'User-Agent' && axiosConfig.headers) {
            const headers = axiosConfig.headers as Record<string, unknown>;
            headers['User-Agent'] = headers[headerUa];
            delete headers[headerUa];
        }

        if (config?.proxy) {
            axiosConfig.proxy = {
                host: config.proxy.host,
                port: config.proxy.port,
                auth: config.proxy.auth
            };
        }

        this.client = axios.create(axiosConfig);
    }

    /**
     * Performs an HTTP GET request to the specified URL.
     * 
     * This method wraps Axios's GET functionality, providing consistent error handling
     * by transforming Axios-specific errors into standard Error objects with descriptive messages.
     * 
     * @param url - The full URL to fetch
     * @returns A promise that resolves to the Axios response containing the HTML string
     * @throws {Error} When the HTTP request fails, with details about the failure reason and status code
     * 
     * @example
     * ```typescript
     * const client = new HttpClient();
     * const response = await client.get('https://panini.com.br/product');
     * console.log(response.data); // HTML content
     * ```
     */
    async get(url: string): Promise<AxiosResponse<string>> {
        for (let attempt = 0; ; attempt++) {
            if (this.rotateUserAgent) {
                this.client.defaults.headers['User-Agent'] = USER_AGENT_POOL[this.uaIndex % USER_AGENT_POOL.length];
                this.uaIndex = (this.uaIndex + 1) % USER_AGENT_POOL.length;
            }
            try {
                return await this.client.get<string>(url);
            } catch (error: unknown) {
                if (!axios.isAxiosError(error)) {
                    throw error;
                }
                const response = (error as { response?: { status?: number; headers?: Record<string, unknown> } }).response;
                const status = response?.status;
                const retryable = status === undefined || status === 429 || status >= 500;
                if (!retryable || attempt >= this.maxRetries) {
                    throw new Error(`HTTP request failed: ${error.message} (${status || 'unknown'})`);
                }
                await this.sleep(this.computeDelay(attempt, status === 429 ? response?.headers : undefined));
            }
        }
    }

    /** Delay before the next attempt: Retry-After (429) wins over the exponential backoff; both capped. */
    private computeDelay(attempt: number, headers?: Record<string, unknown>): number {
        const retryAfterMs = headers ? this.parseRetryAfter(headers['retry-after']) : undefined;
        const delay = retryAfterMs !== undefined ? retryAfterMs : this.baseDelayMs * Math.pow(2, attempt);
        return Math.min(delay, this.maxDelayMs);
    }

    private parseRetryAfter(value: unknown): number | undefined {
        if (typeof value !== 'string' && typeof value !== 'number') {
            return undefined;
        }
        const text = String(value).trim();
        if (/^\d+(\.\d+)?$/.test(text)) {
            return Number(text) * 1000;
        }
        const date = Date.parse(text);
        const diff = date - Date.now();
        return Number.isNaN(date) || diff <= 0 ? undefined : diff;
    }

    /**
     * Updates the HTTP client configuration dynamically.
     * 
     * This method allows modifying the client's configuration after instantiation,
     * which is useful for changing settings like timeout or headers without creating
     * a new client instance. Only the provided configuration options are updated;
     * existing settings remain unchanged.
     * 
     * @param config - Configuration options to update (only provided options are changed)
     * 
     * @example
     * ```typescript
     * const client = new HttpClient({ timeout: 5000 });
     * 
     * // Later, increase timeout without recreating the client
     * client.updateConfig({ timeout: 10000 });
     * 
     * // Add custom headers
     * client.updateConfig({ 
     *   headers: { 'X-Custom-Header': 'value' } 
     * });
     * ```
     */
    updateConfig(config: HttpConfig): void {
        if (config.timeout) {
            this.client.defaults.timeout = config.timeout;
        }

        if (config.headers) {
            this.client.defaults.headers = {
                ...this.client.defaults.headers,
                ...config.headers
            };
            const uaKey = HttpClient.findUserAgentKey(config.headers);
            if (uaKey !== undefined) {
                this.rotateUserAgent = false;
                if (uaKey !== 'User-Agent') {
                    const defaults = this.client.defaults.headers as unknown as Record<string, unknown>;
                    defaults['User-Agent'] = defaults[uaKey];
                    delete defaults[uaKey];
                }
            }
        }

        if (config.userAgent) {
            this.rotateUserAgent = false;
            this.client.defaults.headers['User-Agent'] = config.userAgent;
        }
    }

    /** Case-insensitive lookup of a User-Agent key in a headers object. */
    private static findUserAgentKey(headers?: Record<string, unknown>): string | undefined {
        return headers ? Object.keys(headers).find((key) => key.toLowerCase() === 'user-agent') : undefined;
    }
}
