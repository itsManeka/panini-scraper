# 🧩 Panini Scraper

[![npm version](https://badge.fury.io/js/panini-scraper.svg)](https://badge.fury.io/js/panini-scraper)
[![Build Status](https://github.com/itsManeka/panini-scraper/workflows/Build%2C%20Test%20%26%20Publish/badge.svg)](https://github.com/itsManeka/panini-scraper/actions)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

A powerful and elegant TypeScript library for scraping product information from [Panini Brasil](https://panini.com.br) website. Built with Clean Architecture principles, comprehensive testing, and full TypeScript support.

## 🚀 Features

- **Batch Scraping**: Scrape multiple products in a single call with automatic error handling
- **Clean Architecture**: Organized codebase following SOLID principles and separation of concerns
- **TypeScript First**: Full type safety with comprehensive TypeScript definitions
- **Well Tested**: unit and integration tests, with an enforced minimum of 80% coverage
- **High Performance**: Efficient HTML parsing with Cheerio and HTTP requests with Axios
- **Flexible Configuration**: Configurable HTTP client with proxy support and custom headers
- **Detailed Error Handling**: Specific error types for different failure scenarios with partial results support
- **Production Ready**: Battle-tested with proper CI/CD pipeline
- **Zero Dependencies on Runtime**: Only requires Axios and Cheerio

## 📦 Installation

Requires Node.js 22 or later.

```bash
# NPM
npm install panini-scraper

# Yarn
yarn add panini-scraper

# pnpm
pnpm add panini-scraper
```

## 🔧 Quick Start

### Basic Usage

```typescript
import { scrapePaniniProduct } from 'panini-scraper';

async function main() {
  try {
    const product = await scrapePaniniProduct('https://panini.com.br/wolverine-2025-05');
    
    console.log(`Title: ${product.title}`);
    console.log(`Price: R$ ${product.currentPrice}`);
    console.log(`In Stock: ${product.inStock}`);
    console.log(`Pre-order: ${product.isPreOrder}`);
  } catch (error) {
    console.error('Scraping failed:', error.message);
  }
}

main();
```

### Batch Scraping (Multiple Products)

```typescript
import { scrapePaniniProducts } from 'panini-scraper';

// Scrape multiple products with automatic error handling
const result = await scrapePaniniProducts([
  'https://panini.com.br/wolverine-2025-05',
  'https://panini.com.br/a-fabulosa-x-force',
  'https://panini.com.br/batman-dark-knight'
]);

// Access results with success/failure separation
console.log(`✅ Successfully scraped: ${result.successCount}/${result.totalProcessed}`);

// Process successful results
result.successes.forEach(({ url, product }) => {
  console.log(`${product.title}: R$ ${product.currentPrice}`);
});

// Handle failures gracefully
result.failures.forEach(({ url, message }) => {
  console.error(`❌ Failed to scrape ${url}: ${message}`);
});
```

### Scraping Multiple Products (Advanced)

```typescript
import { createPaniniScraper } from 'panini-scraper';

const scraper = createPaniniScraper({ timeout: 5000 });

// Efficiently scrape multiple products with the same configuration using Promise.all
const products = await Promise.all([
  scraper('https://panini.com.br/wolverine-2025-05'),
  scraper('https://panini.com.br/a-fabulosa-x-force'),
  scraper('https://panini.com.br/batman-dark-knight')
]);

products.forEach(product => {
  console.log(`${product.title}: R$ ${product.currentPrice}`);
});
```

### With Custom Configuration

```typescript
import { scrapePaniniProduct } from 'panini-scraper';

const config = {
  timeout: 15000,
  headers: {
    'User-Agent': 'MyApp/1.0'
  },
  proxy: {
    host: 'proxy.example.com',
    port: 8080,
    auth: {
      username: 'user',
      password: 'pass'
    }
  }
};

const product = await scrapePaniniProduct(
  'https://panini.com.br/spider-man',
  config
);
```

## 📊 Response Formats

### Single Product Response

The library returns a `Product` object with the following structure:

```typescript
interface Product {
  title: string;          // Product title
  fullPrice: number;      // Original price in BRL
  currentPrice: number;   // Current/discounted price in BRL
  isPreOrder: boolean;    // Whether product is in pre-order
  inStock: boolean;       // Stock availability (true when the page gives no stock signal, see stockDetermined)
  imageUrl: string;       // Main product image URL ('' when the page has no product photo)
  url: string;            // Product page URL
  format: string;         // Product format (e.g., "Capa dura", "Brochura")
  contributors: string[]; // List of authors, artists, translators, etc.
  id: string;             // Product reference (SKU); "panini-<digits>" when the page has none, unstable between reads: do not use as a key
  stockDetermined?: boolean; // false when the page had no stock signal (inStock is then true by default); true when a signal decided it
  isbn?: string;          // ISBN-13, digits only, valid check digit; undefined when absent or invalid
}
```

#### Example Single Product Response

```json
{
  "title": "Crise Final (Grandes Eventos DC)",
  "fullPrice": 89.90,
  "currentPrice": 89.90,
  "isPreOrder": false,
  "inStock": true,
  "imageUrl": "https://d3ugyf2ht6aenh.cloudfront.net/stores/916/977/products/crise-final.jpg",
  "url": "https://panini.com.br/crise-final-grandes-eventos-dc",
  "format": "Capa dura",
  "contributors": [
    "Carlos Pacheco",
    "Doug Mahnke",
    "Grant Morrison",
    "J.G. Jones",
    "Matthew Clark"
  ],
  "id": "AGECF001",
  "stockDetermined": true
}
```

### Batch Scraping Response

The `scrapePaniniProducts` function returns a `BatchScrapeResult` with the following structure:

```typescript
interface BatchScrapeResult {
  successes: ScrapedProduct[];      // Successfully scraped products
  failures: FailedProduct[];        // Failed scraping attempts
  totalProcessed: number;           // Total URLs processed
  successCount: number;             // Number of successes
  failureCount: number;             // Number of failures
}

interface ScrapedProduct {
  url: string;                      // The URL that was scraped
  product: Product;                 // The scraped product data
}

interface FailedProduct {
  url: string;                      // The URL that failed
  error: ProductScrapingError;      // The error object
  message: string;                  // Error message
}
```

#### Example Batch Response

```json
{
  "successes": [
    {
      "url": "https://panini.com.br/wolverine-2025-05",
      "product": {
        "title": "Wolverine #05",
        "fullPrice": 8.90,
        "currentPrice": 8.90,
        "isPreOrder": false,
        "inStock": true,
        "imageUrl": "https://...",
        "url": "https://panini.com.br/wolverine-2025-05",
        "format": "Brochura",
        "contributors": ["Benjamin Percy", "Adam Kubert"],
        "id": "WOL05",
        "stockDetermined": true
      }
    }
  ],
  "failures": [
    {
      "url": "https://panini.com.br/invalid-product",
      "message": "Failed to scrape product: HTTP request failed: ... (404)",
      "error": { /* ProductScrapingError object, statusCode: 404 */ }
    }
  ],
  "totalProcessed": 2,
  "successCount": 1,
  "failureCount": 1
}
```

## 🏗️ Advanced Usage

### Batch Scraping with Configuration

```typescript
import { scrapePaniniProducts } from 'panini-scraper';

const config = {
  timeout: 15000,
  headers: {
    'User-Agent': 'MyApp/1.0'
  }
};

const urls = [
  'https://panini.com.br/wolverine-2025-05',
  'https://panini.com.br/spider-man',
  'https://panini.com.br/batman'
];

const result = await scrapePaniniProducts(urls, config);

// Process results based on success/failure
if (result.successCount > 0) {
  console.log(`✅ Successfully scraped ${result.successCount} products`);
  
  result.successes.forEach(({ product }) => {
    console.log(`- ${product.title}: R$ ${product.currentPrice}`);
  });
}

if (result.failureCount > 0) {
  console.log(`\n❌ Failed to scrape ${result.failureCount} products`);
  
  result.failures.forEach(({ url, message, error }) => {
    console.log(`- ${url}`);
    console.log(`  Reason: ${message}`);
    console.log(`  Error type: ${error.name}`);
  });
}
```

### Using Clean Architecture Components

For advanced use cases, you can use the underlying Clean Architecture components directly:

```typescript
import { 
  ScrapeProductUseCase, 
  PaniniScraperService,
  HttpConfig 
} from 'panini-scraper';

// Create your own configured instance
const config: HttpConfig = {
  timeout: 15000,
  userAgent: 'MyApp/1.0'
};

const scraperService = new PaniniScraperService(config);
const useCase = new ScrapeProductUseCase(scraperService);

// Single product scraping
const product = await useCase.execute('https://panini.com.br/spider-man');

// Batch scraping
const result = await useCase.executeMany([
  'https://panini.com.br/wolverine',
  'https://panini.com.br/x-men'
]);
```

### Error Handling

#### Single Product Error Handling

The library provides specific error types for different scenarios:

```typescript
import { 
  scrapePaniniProduct,
  InvalidUrlError,
  ProductScrapingError 
} from 'panini-scraper';

try {
  const product = await scrapePaniniProduct(url);
  console.log(product);
} catch (error) {
  if (error instanceof InvalidUrlError) {
    // URL is invalid or not from Panini Brasil
    console.error('Invalid URL:', error.url);
  } else if (error instanceof ProductScrapingError) {
    // Every scraping failure arrives here; statusCode tells the cases apart
    if (error.statusCode === 404) {
      // The page does not exist
      console.error('Product not found at:', error.url);
    } else if (error.statusCode === 403 || error.statusCode === 429 || (error.statusCode !== undefined && error.statusCode >= 500)) {
      // Transient failure: the automatic retries were already exhausted
      console.error('Temporary failure, try again later:', error.message);
    } else {
      // No HTTP response (network error or timeout), or a 200 page without title or price
      console.error('Scraping failed:', error.message);
    }
  }
}
```

#### Batch Scraping Error Handling

Batch scraping never throws errors. Instead, it returns a result with successes and failures:

```typescript
import { scrapePaniniProducts, InvalidUrlError, ProductScrapingError } from 'panini-scraper';

const result = await scrapePaniniProducts([
  'https://panini.com.br/valid-product',
  'https://panini.com.br/invalid-product',
  'not-a-valid-url'
]);

// Batch scraping automatically categorizes errors
result.failures.forEach(({ url, error, message }) => {
  if (error instanceof InvalidUrlError) {
    console.error(`Invalid URL format: ${url}`);
  } else if (error instanceof ProductScrapingError && error.statusCode === 404) {
    console.error(`Product not found: ${url}`);
  } else {
    console.error(`Scraping failed for ${url}: ${message}`);
  }
});

// You can also check the overall success rate
const successRate = (result.successCount / result.totalProcessed) * 100;
console.log(`Success rate: ${successRate.toFixed(2)}%`);
```

### Working with Product Entity

The library also exports the `ProductEntity` class with additional utility methods:

```typescript
import { ProductEntity } from 'panini-scraper';

// ProductEntity provides computed properties
const entity = new ProductEntity(
  'Wolverine #05',
  8.90,    // fullPrice
  5.90,    // currentPrice
  false,   // isPreOrder
  true,    // inStock
  'https://example.com/image.jpg',
  'https://panini.com.br/wolverine-05',
  'WOL05'
);

console.log(entity.hasDiscount);          // true
console.log(entity.discountPercentage);   // 34 (rounded)
console.log(entity.savingsAmount);        // 3.00
console.log(entity.toJSON());             // Plain object
```

## ⚙️ Configuration Options

```typescript
interface HttpConfig {
  /** Request timeout in milliseconds (default: 15000, i.e. 15 s) */
  timeout?: number;
  
  /** Custom HTTP headers */
  headers?: Record<string, string>;
  
  /** Custom user agent string */
  userAgent?: string;

  /** Retry policy for network errors, timeouts, 5xx, 429 and 403 responses */
  retry?: {
    /** Retries after the first attempt (default: 3); 0 disables retry */
    maxRetries?: number;
    /** Base delay of the exponential backoff in ms (default: 500) */
    baseDelayMs?: number;
    /** Cap for any single delay, including Retry-After, in ms (default: 8000) */
    maxDelayMs?: number;
  };

  /** Maximum response body size in bytes (default: 5242880, 5 MB); larger responses are rejected */
  maxContentLength?: number;

  /** Hosts a redirect may lead to (default: panini.com.br and www.panini.com.br); replaces the default */
  allowedRedirectHosts?: string[];
  
  /** Proxy configuration */
  proxy?: {
    host: string;
    port: number;
    auth?: {
      username: string;
      password: string;
    };
  };
}
```

### Retries and User-Agent

Transient failures are retried automatically: network errors, timeouts, 5xx, 429 and 403 responses get up to 3 retries after the first attempt, with exponential backoff starting at 500 ms and capped at 8 s. On 429 and 503, a `Retry-After` header (seconds or HTTP date) replaces the backoff delay, still capped. A 403 is retried because the Panini site answers it intermittently; with the User-Agent pool on, the retry goes out with the next User-Agent. Other 4xx responses and cancelled requests are not retried. Invalid retry values (`NaN`, `Infinity`, negative or non-numeric) fall back to the defaults, and `maxRetries` is capped at 10. To disable retries, pass `retry: { maxRetries: 0 }`.

Without an explicit User-Agent, each request attempt sends a different browser User-Agent, cycling through a pool. Setting `userAgent`, or a `User-Agent` header, keeps that value for every request instead.

### Response size limit

Response bodies are capped at 5 MB by default (`maxContentLength`, also applied to the decompressed size of gzip responses). A larger response fails with `HTTP request failed` and is not retried. Invalid values (`NaN`, `Infinity`, zero, negative or non-numeric) fall back to the default; the cap cannot be disabled. JSON-LD blocks larger than 256 KB are skipped without being parsed.

### Redirect limit

Redirects are followed only to `panini.com.br` and `www.panini.com.br`. Any other destination is refused before a request is sent to it: the call fails with `RedirectNotAllowedError` and is not retried. A destination is also refused when it has a user or password, a port other than the default one of its protocol, or a protocol other than `http` and `https`, and when the redirect goes from `https` to `http`. The limit is always on and also applies to the exported `HttpClient` used directly.

`allowedRedirectHosts` replaces the default list:

```typescript
const scrape = createPaniniScraper({ allowedRedirectHosts: ['panini.com.br'] });
```

Hosts are compared exactly, ignoring case: there is no wildcard, a subdomain has to be listed, and an item with a scheme, port or path never matches. An empty list refuses every redirect. A value that is not an array of non-empty strings falls back to the default. The option does not change which product URLs are accepted.

### Field sanitization, product id validation and logger

Scraped fields are sanitized against hostile or malformed pages: an over-long title is truncated to 300 characters; an over-long format, contributors block or name, more than 30 contributors, an implausible price (above 1,000,000 or not finite) and an image URL that is not absolute `http(s)` or exceeds 2048 characters are discarded, and the next candidate is tried. Image lookup skips `<script>` blocks above 64 KB and reads at most 256 KB of scripts per page; structured data (JSON-LD) reading is limited to 10 `Product` blocks and 1 MB per lookup.

The product id (`id`) must be 1 to 64 characters, start with a letter or digit and contain only letters, digits, `-` and `_`. A candidate that breaks this rule is discarded and the next source is tried (reference cell, `data-sku`, `.sku` text, details table, then the URL slug); if none is valid, the id is `panini-<digits>`. That fallback changes between reads of the same page, so do not use it as a key. The `.sku` text has its `Referência`, `SKU` or `Código` label removed first (`SKU` and `Código` only with `:` or a space followed by a digit, so `SKU123` stays as is).

Each discarded id or field value, skipped script and exhausted budget emits a warning (at most 5 for discarded image URLs per page) through the optional `logger` argument of `scrapePaniniProduct`, `scrapePaniniProducts` and `createPaniniScraper` (default: `console.warn`). The warning carries the source or field, the length and at most 8 sanitized characters of the discarded value, never the whole value. Pass your own `Logger` to route it, or a no-op to silence it:

```typescript
import { createPaniniScraper, Logger } from 'panini-scraper';

const logger: Logger = { warn: (message, meta) => myLogger.warn(message, meta) };
const scrape = createPaniniScraper({ timeout: 5000 }, logger);

const quiet = createPaniniScraper(undefined, { warn() {} });
```

## 🧪 Testing

The library has comprehensive test coverage:

```bash
# Run all tests
npm test

# Run tests with coverage report
npm run test:coverage

# Run tests in watch mode
npm run test:watch
```

### Test Coverage

Jest enforces a minimum of 80% for statements, branches, functions and lines (`coverageThreshold` in `jest.config.ts`); `npm run test:coverage` fails below it.

## 🔒 Error Types

| Error Type | Description | When Thrown |
|------------|-------------|-------------|
| `InvalidUrlError` | Invalid or malformed URL | The host is not exactly `panini.com.br` or `www.panini.com.br`, or the URL has a user or password or a port other than the default one |
| `RedirectNotAllowedError` | Redirect to a destination that is not allowed (extends `ProductScrapingError`) | The page redirected outside `allowedRedirectHosts`, or from `https` to `http`; `redirectTarget` has only the protocol, host and port of the destination, and `statusCode` is `undefined` |
| `ProductNotFoundError` | Product not found (class kept for compatibility) | Not delivered by `scrapePaniniProduct`: a missing page arrives as `ProductScrapingError` with `statusCode` 404 |
| `ProductScrapingError` | Any scraping failure | `statusCode` 404 = page does not exist; 403, 429 or 5xx = transient, retries exhausted; `undefined` = no HTTP response (network error or timeout), a refused redirect (`RedirectNotAllowedError`) or a 200 page without title or price |

## 📈 Performance

- **Average Response Time**: 1-3 seconds per product
- **Batch Processing**: Sequential processing (prevents overwhelming the server)
- **Concurrent Requests**: Supports parallel scraping with Promise.all for advanced use cases
- **Memory Usage**: ~50MB for typical usage, scales with batch size
- **Rate Limiting**: Implement your own rate limiting as needed

### Performance Tips

- **Batch Scraping**: Use `scrapePaniniProducts` for multiple URLs - it processes sequentially and handles errors gracefully
- **Parallel Scraping**: For maximum speed (at your own risk), use `Promise.all` with `createPaniniScraper`
- **Error Recovery**: Batch scraping returns partial results, so you don't lose successful scrapes if some URLs fail

## 🏛️ Architecture

This library follows Clean Architecture principles:

```
src/
├── domain/              # Business entities and interfaces
│   ├── product.entity.ts
│   └── product.repository.ts
├── usecases/            # Application business rules
│   └── scrapeProduct.usecase.ts
└── infrastructure/      # External implementations
    ├── httpClient.ts
    ├── paniniScraper.service.ts
    └── extractors/          # Pure extraction functions (title, price, format, ...)
```

### Layer Responsibilities

- **Domain**: Core business logic and entities (no external dependencies)
- **Use Cases**: Application-specific business rules
- **Infrastructure**: External concerns (HTTP, parsing, etc.)

## 🤝 Contributing

We welcome contributions! Please see our contributing guidelines:

### How to Contribute

1. **Fork** the repository
2. **Create** a feature branch from `dev` (`git checkout -b feature/amazing-feature dev`)
3. **Make** your changes following our coding standards
4. **Add** tests for your changes
5. **Run** the test suite (`npm test`)
6. **Ensure** test coverage remains above 80%
7. **Commit** your changes using Conventional Commits (`git commit -m 'feat: add amazing feature'`); commitlint checks the message on commit
8. **Push** to the branch (`git push origin feature/amazing-feature`)
9. **Open** a Pull Request targeting `dev` (not `main`)

### Code Quality Standards

- Follow TypeScript best practices
- Write comprehensive JSDoc comments
- Maintain test coverage above 80%
- Use meaningful variable and function names
- Keep functions small and focused
- Run `npm run lint:fix` before committing

### Running Tests Locally

```bash
# Install dependencies
npm install

# Run tests
npm test

# Run tests with coverage
npm run test:coverage

# Run linting
npm run lint

# Run type checking
npm run typecheck

# Build the project
npm run build
```

### For Maintainers

The version comes from the first `## [X.Y.Z]` heading in `CHANGELOG.md` (`## [Unreleased]` is ignored). `package.json` `version` must match it, or the publish job fails. Work branches start from `dev`; a release is a PR from `dev` to `main`, and merging it publishes the version through the `publish.yml` workflow. After the publish, the workflow creates the annotated tag `v<version>` on the released commit and the GitHub Release, with the CHANGELOG section as its notes. If the tag `v<version>` already exists on the same commit, the workflow skips the publish; on a different commit, it fails.

Commits follow Conventional Commits; commitlint runs through husky and rejects messages that do not match. The commit type does not set the version.

Publishing uses npm Trusted Publishing (OIDC), so no npm token is stored in GitHub. The package's Trusted Publisher on npmjs.com (Settings -> Trusted Publisher -> GitHub Actions) must match the workflow exactly:

- Owner: `itsManeka`
- Repository: `panini-scraper`
- Workflow: `publish.yml`
- Environment: `npm-publish` (GitHub Environment restricted to the `main` branch)

If the publish succeeds but the tag or the GitHub Release step fails, a re-run fails at the publish step (the version already exists on npm) and creates neither. Create them by hand from the released commit; once the tag is on that commit, later runs skip:

```bash
git tag -a v<version> <commit> -m "Release v<version>"
git push origin v<version>
gh release create v<version> --verify-tag --title "Release v<version>" --notes "<CHANGELOG entry>"
```

## 📄 API Reference

### Main Functions

#### `scrapePaniniProduct(url, config?)`

Scrapes a single product from Panini Brasil.

**Parameters:**
- `url` (string): Product URL
- `config` (HttpConfig, optional): HTTP configuration

**Returns:** `Promise<Product>`

**Throws:**
- `InvalidUrlError`: Invalid URL
- `RedirectNotAllowedError`: Redirect to a destination that is not allowed; extends `ProductScrapingError`
- `ProductScrapingError`: Any scraping failure; `statusCode` 404 = page does not exist, 403/429/5xx = transient (retries exhausted), `undefined` = no HTTP response, a refused redirect or a 200 page without title or price

---

#### `scrapePaniniProducts(urls, config?)` ✨ **NEW**

Scrapes multiple products in a single call with automatic error handling.

**Parameters:**
- `urls` (string[]): Array of product URLs
- `config` (HttpConfig, optional): HTTP configuration

**Returns:** `Promise<BatchScrapeResult>`

**Features:**
- **Sequential Processing**: URLs are processed one by one to avoid overwhelming the server
- **Partial Results**: Returns both successful and failed scrapes
- **Never Throws**: All errors are captured and returned in the `failures` array
- **Detailed Errors**: Each failure includes the URL, error object, and message

**Example:**
```typescript
const result = await scrapePaniniProducts([
  'https://panini.com.br/product-1',
  'https://panini.com.br/product-2'
]);

console.log(`Success: ${result.successCount}, Failed: ${result.failureCount}`);
```

---

#### `createPaniniScraper(config?)`

Creates a reusable scraper function.

**Parameters:**
- `config` (HttpConfig, optional): HTTP configuration

**Returns:** `(url: string) => Promise<Product>`

### Classes

#### `ScrapeProductUseCase`

Use case for scraping products with support for both single and batch operations.

```typescript
const useCase = new ScrapeProductUseCase(repository);

// Single product
const product = await useCase.execute(url);

// Batch products
const result = await useCase.executeMany([url1, url2, url3]);
```

#### `PaniniScraperService`

Infrastructure service implementing the repository interface.

```typescript
const service = new PaniniScraperService(config);
const product = await service.scrapeProduct(url);
```

#### `ProductEntity`

Domain entity with validation and computed properties.

```typescript
const entity = new ProductEntity(...);
console.log(entity.hasDiscount);
console.log(entity.discountPercentage);
```

## 🐛 Known Issues

- Some product pages may have different HTML structures
- Image URLs might be placeholders for new products
- Pre-order detection depends on the site's pre-sale label or on the page's structured data (JSON-LD)
- Stock status is read from the main product block and the page's structured data; when neither is present, `inStock` is `true` and `stockDetermined` is `false`

## 📝 Changelog

See [CHANGELOG.md](CHANGELOG.md) for version history and changes.

## 📄 License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## 👨‍💻 Author

**Emanuel Ozorio Dias**
- GitHub: [@itsManeka](https://github.com/itsManeka)
- Email: [emanuel.ozoriodias@gmail.com](mailto:emanuel.ozoriodias@gmail.com)

## 🙏 Acknowledgments

- [Cheerio](https://cheerio.js.org/) - Fast, flexible HTML parsing
- [Axios](https://axios-http.com/) - Promise-based HTTP client
- [Jest](https://jestjs.io/) - Delightful JavaScript testing
- [TypeScript](https://www.typescriptlang.org/) - JavaScript with syntax for types

## 📞 Support

If you need help or have questions:

1. Check the [documentation](https://github.com/itsManeka/panini-scraper#readme)
2. Browse [existing issues](https://github.com/itsManeka/panini-scraper/issues)
3. Create a [new issue](https://github.com/itsManeka/panini-scraper/issues/new)
4. For urgent matters: [emanuel.ozoriodias@gmail.com](mailto:emanuel.ozoriodias@gmail.com)

## ⚖️ Legal Disclaimer

This tool is for educational and personal use only. Please respect Panini Brasil's robots.txt and terms of service. The authors are not responsible for misuse of this library. Always implement appropriate rate limiting and consider the impact on target servers.

---

**Made with ❤️ and TypeScript**
