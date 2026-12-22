import axios, { AxiosInstance, AxiosRequestConfig, AxiosResponse } from 'axios';
import { HttpConfig, RedirectNotAllowedError } from '../domain/product.repository';

/** Browser User-Agent pool rotated round-robin; the first entry is the default (Chrome 140: Windows Chrome 120-131 gets 403 from the Panini WAF). */
const USER_AGENT_POOL: readonly string[] = [
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Safari/605.1.15',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:121.0) Gecko/20100101 Firefox/121.0',
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
];

/**
 * Error thrown by `HttpClient.get` once a request fails for good. The message keeps the
 * `HTTP request failed: <message> (<status>)` format; `statusCode` is the HTTP status of the last
 * response, or `undefined` when no response was received (network, timeout, cancelled, size cap).
 */
export class HttpRequestError extends Error {
    constructor(
        message: string,
        public readonly statusCode?: number
    ) {
        super(message);
        this.name = 'HttpRequestError';
        Object.setPrototypeOf(this, HttpRequestError.prototype);
    }
}

/** Hosts a redirect may lead to by default: the two the Panini site uses (www and http answer 301 to the other). */
const DEFAULT_REDIRECT_HOSTS: readonly string[] = ['panini.com.br', 'www.panini.com.br'];

/** Thrown inside `beforeRedirect`; Axios wraps it, and `get` turns it into a `RedirectNotAllowedError`. */
class BlockedRedirect extends Error {
    /** The remote server controls the destination, so its size is capped before it reaches messages and logs. */
    private static readonly MAX_TARGET_LENGTH = 300;
    public readonly target: string;

    constructor(target: string) {
        super('Redirect blocked');
        this.target =
            target.length > BlockedRedirect.MAX_TARGET_LENGTH
                ? `${target.slice(0, BlockedRedirect.MAX_TARGET_LENGTH)}...`
                : target;
    }
}

/**
 * HTTP client wrapper that provides a configurable interface for making HTTP requests.
 * 
 * This class encapsulates Axios functionality, providing a clean interface for HTTP operations
 * with support for custom headers, timeouts, and proxy configuration. It follows the
 * Infrastructure layer pattern in Clean Architecture, isolating external HTTP concerns.
 *
 * Transient failures are retried by default: up to 3 retries after the first attempt, with exponential
 * backoff starting at 500 ms and capped at 8 s. Network errors, timeouts, 5xx, 429 and 403 responses are retried (403: the Panini WAF answers it intermittently; with rotation on, the next attempt takes the next User-Agent);
 * other 4xx responses and cancelled requests are not, and errors that do not come from Axios are rethrown unchanged. On 429 and 503, a `Retry-After` header (seconds or HTTP date)
 * replaces the backoff delay, still capped; a past or unparseable value falls back to the backoff. Pass `retry: { maxRetries: 0 }` to disable retries.
 *
 * The response body is capped at `maxContentLength` bytes (default 5 MB; an invalid value falls back to the default).
 * A response over the cap fails at once with `HTTP request failed` and is never retried. `maxBodyLength` is not set:
 * it limits the request body and this client only sends GET requests. The cap is measured by Axios on the
 * decompressed stream (see the gzip test).
 *
 * Redirects are followed only to the hosts of `allowedRedirectHosts` (default: `panini.com.br` and `www.panini.com.br`).
 * Any other destination, or a redirect from https to http, is refused before a request is sent to it, with a `RedirectNotAllowedError` and no retry. This
 * also applies when the client is used directly with URLs of other hosts.
 *
 * The User-Agent rotates round-robin across a pool of browser User-Agents, one per attempt (retries
 * included), starting at Chrome 140. An explicit `userAgent`, or a `User-Agent` entry in `headers`
 * (any key casing), fixes the value and turns rotation off.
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
    /** Lower-case hosts a redirect may lead to; read on every redirect, so `updateConfig` can replace it. */
    private redirectHosts: ReadonlySet<string>;
    /** How deep `get` looks for a refused redirect in the `cause` chain of an error. */
    private static readonly MAX_CAUSE_DEPTH = 5;
    private static readonly MAX_RETRIES_CEILING = 10;
    /** Default response size cap: 5 MB, about 17x the real product page (~290 KB). */
    private static readonly DEFAULT_MAX_CONTENT_LENGTH = 5 * 1024 * 1024;

    /** A cap that is not a finite number greater than 0 falls back to the default. */
    private static sanitizeMaxContentLength(value: unknown): number {
        return typeof value === 'number' && Number.isFinite(value) && value > 0
            ? value
            : HttpClient.DEFAULT_MAX_CONTENT_LENGTH;
    }

    /** Anything but an array of non-empty strings falls back to the default; an empty array is valid and refuses all. */
    private static sanitizeRedirectHosts(value: unknown): ReadonlySet<string> {
        const valid = Array.isArray(value) && value.every((host) => typeof host === 'string' && host !== '');
        return new Set((valid ? (value as string[]) : DEFAULT_REDIRECT_HOSTS).map((host) => host.toLowerCase()));
    }

    /**
     * Throws unless the redirect destination is allowed. A redirect never leaves https for http. Only `href` is trusted: behind a proxy, `hostname` and
     * `host` of the redirect options are the proxy's, not the destination's.
     */
    private assertRedirectAllowed(href: unknown, from: string): void {
        let target: URL;
        try {
            target = new URL(String(href));
        } catch {
            throw new BlockedRedirect('<invalid URL>');
        }
        const protocols = /^https:/i.test(from) ? ['https:'] : ['http:', 'https:'];
        const allowed =
            protocols.includes(target.protocol) &&
            target.username === '' &&
            target.password === '' &&
            target.port === '' &&
            this.redirectHosts.has(target.hostname);
        if (!allowed) {
            throw new BlockedRedirect(`${target.protocol}//${target.host}`);
        }
    }

    /** The refused redirect inside an error, at any level of its `cause` chain up to `MAX_CAUSE_DEPTH`. */
    private static findBlockedRedirect(error: unknown): BlockedRedirect | undefined {
        let current = error;
        for (let depth = 0; depth <= HttpClient.MAX_CAUSE_DEPTH; depth++) {
            if (current instanceof BlockedRedirect) {
                return current;
            }
            if (typeof current !== 'object' || current === null) {
                return undefined;
            }
            current = (current as { cause?: unknown }).cause;
        }
        return undefined;
    }

    /** True for the error Axios throws when the response body exceeds `maxContentLength` (it carries no `response`). */
    private static isContentLengthExceeded(error: { code?: string; message?: string; response?: unknown }): boolean {
        return (
            error.response === undefined &&
            error.code === 'ERR_BAD_RESPONSE' &&
            typeof error.message === 'string' &&
            error.message.includes('maxContentLength')
        );
    }

    /** A delay that is not a finite, non-negative number falls back to the default. */
    private static sanitizeDelay(value: unknown, fallback: number): number {
        return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback;
    }

    /**
     * Creates a new HttpClient instance with the specified configuration.
     * 
     * Initializes an Axios instance with browser-like headers to avoid detection
     * as a bot. The default timeout is 15 seconds, and the User-Agent mimics
     * a modern Chrome browser, rotated across the pool unless an explicit User-Agent is given.
     * 
     * @param config - Optional HTTP configuration options (`retry` sets the retry policy; defaults in the class documentation)
     * @param options - Optional test seams; `sleep` replaces the real wait between retries (default: setTimeout)
     */
    constructor(config?: HttpConfig, options?: { sleep?: (ms: number) => Promise<void> }) {
        const retryCount: unknown = config?.retry?.maxRetries;
        this.maxRetries =
            typeof retryCount === 'number' && Number.isFinite(retryCount) && retryCount >= 0
                ? Math.min(Math.floor(retryCount), HttpClient.MAX_RETRIES_CEILING)
                : 3;
        this.baseDelayMs = HttpClient.sanitizeDelay(config?.retry?.baseDelayMs, 500);
        this.maxDelayMs = HttpClient.sanitizeDelay(config?.retry?.maxDelayMs, 8000);
        this.sleep = options?.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

        this.redirectHosts = HttpClient.sanitizeRedirectHosts(config?.allowedRedirectHosts);

        const headerUa = HttpClient.findUserAgentKey(config?.headers);
        this.rotateUserAgent = !config?.userAgent && headerUa === undefined;

        const axiosConfig: AxiosRequestConfig = {
            timeout: config?.timeout || 15000,
            maxContentLength: HttpClient.sanitizeMaxContentLength(config?.maxContentLength),
            beforeRedirect: (redirect, _response, request) => this.assertRedirectAllowed(redirect.href, request.url),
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
     * Transient failures are retried according to the retry policy described on the class. The error thrown
     * after the last attempt keeps the `HTTP request failed: <message> (<status>)` format, with `unknown` as
     * the status when no response was received.
     * 
     * @param url - The full URL to fetch
     * @returns A promise that resolves to the Axios response containing the HTML string
     * @throws {RedirectNotAllowedError} When the server redirects to a destination that is not allowed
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
                const blocked = HttpClient.findBlockedRedirect(error);
                if (blocked) {
                    throw new RedirectNotAllowedError(url, blocked.target);
                }
                if (!axios.isAxiosError(error)) {
                    throw error;
                }
                const response = (error as { response?: { status?: number; headers?: Record<string, unknown> } }).response;
                const status = response?.status;
                const cancelled = status === undefined && axios.isCancel(error);
                const exceeded = HttpClient.isContentLengthExceeded(error);
                const retryable = !cancelled && !exceeded && (status === undefined || status === 403 || status === 429 || status >= 500);
                if (!retryable || attempt >= this.maxRetries) {
                    throw new HttpRequestError(`HTTP request failed: ${error.message} (${status || 'unknown'})`, status);
                }
                await this.sleep(this.computeDelay(attempt, status === 429 || status === 503 ? response?.headers : undefined));
            }
        }
    }

    /** Delay before the next attempt: Retry-After (429/503) wins over the exponential backoff; both capped. */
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
     * Setting `userAgent`, or a `User-Agent` key in `headers`, fixes the User-Agent for subsequent requests and
     * turns rotation off. The retry policy is fixed at construction and is not changed by this method.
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

        if (config.maxContentLength !== undefined) {
            this.client.defaults.maxContentLength = HttpClient.sanitizeMaxContentLength(config.maxContentLength);
        }

        if (config.allowedRedirectHosts !== undefined) {
            this.redirectHosts = HttpClient.sanitizeRedirectHosts(config.allowedRedirectHosts);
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
