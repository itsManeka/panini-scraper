# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [2.3.0] - 2026-12-22

### Added

- `allowedRedirectHosts` (optional field of `HttpConfig`): the hosts a redirect may lead to. It replaces the default list (`panini.com.br` and `www.panini.com.br`); an empty list refuses every redirect and an invalid value falls back to the default.
- `RedirectNotAllowedError`, a `ProductScrapingError` thrown when a redirect is refused. `redirectTarget` carries only the protocol, host and port of the destination, and `statusCode` is `undefined`.

### Changed

- Redirects to a host other than `panini.com.br` and `www.panini.com.br` are now refused by default, without retry. This includes the exported `HttpClient` used directly with URLs of other hosts: pass `allowedRedirectHosts` to allow them.
- A redirect from `https` to `http` is now refused, even to an allowed host.
- A product URL with a user or password, a port other than the default one or a trailing dot in the host now throws `InvalidUrlError`.

### Security

- A redirect can no longer take the scraper to an external or internal host: the destination is checked before any request is sent to it.
- A product URL whose host only starts with the Panini one (`panini.com.br.evil.com`, `panini.com.br@evil.com`) was accepted and is now refused with `InvalidUrlError`.

## [2.2.0] - 2026-12-20

### Added

- `ProductScrapingError.statusCode` carries the HTTP status of the failed response (for example 404, 403, 429 or 503, after retries are exhausted). It is `undefined` when there was no HTTP response (network error, timeout or cancelled request) or when the page answered 200 but had no title or price.
- `Product.stockDetermined` (optional): `false` when the page carried no stock signal, neither in the product block nor in the structured data. `inStock` stays `true` in that case, as before; `true` means the stock was decided by a signal on the page.
- `Product.isbn` (optional): the ISBN-13 read from the structured data of the product, digits only. Values with an invalid check digit, an invalid length or a prefix other than 978 or 979 are rejected. Both new fields are omitted from the result when they have no value.

### Changed

- At most 5 warnings for discarded image URLs are logged per page.

### Fixed

- `imageUrl` of a product whose photo is served from `/media` now comes from the product's structured data (`image`). A product whose only image is a placeholder gets an empty `imageUrl`. Comic book volumes keep the image they had in 2.1.1.
- A page URL, the site logo or a `/rest/` endpoint is never returned as `imageUrl`, including when they appear in other structured data or in scripts of the page.

## [2.1.1] - 2026-12-20

### Changed

- CI and repository maintenance only; the published code is the same as 2.1.0. The publish workflow now runs the full CI before publishing.

## [2.1.0] - 2026-12-09

### Added

- Automatic retry for transient HTTP failures (network errors, timeouts, 5xx, 429 and 403 responses) with exponential backoff, honoring `Retry-After` on 429 and 503. Enabled by default (3 retries); configure or disable it with the new optional `retry` field of `HttpConfig`.
- Browser User-Agent rotation: requests without an explicit User-Agent cycle through a pool of browser User-Agents, one per attempt. An explicit `userAgent` or `User-Agent` header keeps the fixed value.
- Response size limit: response bodies are capped at 5 MB by default (including the decompressed size of gzip responses), configurable with the new optional `maxContentLength` field of `HttpConfig`. A larger response fails with `HTTP request failed` and is not retried.
- Optional `logger` argument (`Logger` interface, default `console.warn`) on `scrapePaniniProduct`, `scrapePaniniProducts` and `createPaniniScraper`, used to warn when a product id candidate is discarded.

### Changed

- The product id is validated at every source (1 to 64 characters, letters, digits, `-` and `_`, starting with a letter or digit). An invalid candidate is discarded with a warning and the next source is tried, down to the URL slug and then `panini-<timestamp>`. The `.sku` text also has `SKU:` and `Código:` labels removed.
- Scraped fields are now sanitized against hostile or malformed pages. An over-long title is truncated to 300 characters; an over-long format, a contributors block or name, a list of more than 30 contributors, an implausible price text (more than 1,000,000 or not finite) and an image URL that is not `http(s)` (including protocol-relative `//...`, relative paths without a leading `/`, `javascript:` and `data:`) or has more than 2048 characters are discarded with a warning and the next candidate is tried. Warnings go to the optional `logger` and carry only the field name, the length and a sanitized prefix of the value.
- Structured data (JSON-LD) reading is bounded: it is read once per page and shared by the stock and pre-order checks, at most 10 `Product` blocks and 1 MB in total are read, a page above that limit logs a single warning, and non-string `availability` values are ignored.

### Security

- Image extraction no longer backtracks on very large `<script>` blocks (a 5 MB script with repeated `https://` could block the process for tens of seconds). Scripts above 64 KB are skipped for image lookup, at most 256 KB of scripts are read per page, and each skip is logged as a warning.

### Fixed

- `inStock` no longer reports in-stock products as out of stock because of the "Fora de estoque" labels of related volumes listed on the same page. Stock is now read only from the main product block, falling back to the page's structured data (JSON-LD `offers.availability`), and defaults to in stock when neither is present.
- `isPreOrder` no longer turns true from loose "pré-venda" text elsewhere on the page. It is true only when the visible pre-sale label is present or the structured data marks the offer as `PreOrder`.
- The product id is no longer read from loose "Referência" text anywhere on the page, which could pick up the reference of a related product. Without a structured SKU field, the id now comes from the product URL. The numeric Magento id in `[data-product-id]` is no longer used as the id, and the "Referência" label is removed from the `.sku` text.
- JSON-LD blocks larger than 256 KB are skipped instead of parsed.
- Requests were answered with 403 by the Panini WAF when sent with the default User-Agent. The default is now Chrome 140, and a 403 is retried, with the next User-Agent of the pool when rotation is on.

## [2.0.0] - 2026-11-30

### Changed - **Breaking Changes**

- **Node.js 22 or later is required**: `engines.node` is now `>=22.0.0` (it was `>=18.0.0`). Projects on Node 18 or 20 must upgrade Node before installing this version.

### Changed

- Development tooling moved to ESLint 9 with a flat configuration (`eslint.config.mjs`), and `@types/node` is now 22.x. These affect only contributors working on the repository, not consumers of the package.
- Added the `npm run typecheck` script, which type-checks `src`, `tests` and `examples` without emitting files.

### Security

- Dependencies with known vulnerabilities were updated (including `rimraf` 6 for the `clean` script). `npm audit` reports no issues.

## [1.2.0] - 2025-10-30

### Added

- **Batch Scraping Functionality**: New ability to scrape multiple products in a single call
  - `scrapePaniniProducts(urls, config?)` - Main function for batch scraping
  - `executeMany(urls)` method in `ScrapeProductUseCase` for batch processing
  - Sequential processing of URLs to prevent overwhelming the server
  - Partial results support with success/failure separation
  - Never throws errors - all failures are captured and returned
  
- **New Domain Types** for batch operations:
  - `BatchScrapeResult` - Contains successes, failures, and statistics
  - `ScrapedProduct` - Represents successfully scraped product with URL
  - `FailedProduct` - Represents failed scraping attempt with error details
  
- **Enhanced Error Handling**:
  - Batch operations automatically categorize errors by type
  - Detailed failure information including URL, error object, and message
  - Success/failure statistics (totalProcessed, successCount, failureCount)

### Improved

- **Documentation**: Comprehensive updates to README.md covering batch scraping
  - New batch scraping examples and use cases
  - Detailed API reference for new functions
  - Error handling examples for batch operations
  - Performance tips for batch vs parallel scraping
  
- **Test Coverage**: Maintained at 95.67% with 133 tests passing
  - 11 new unit tests for batch functionality
  - 11 new integration tests for batch scraping
  - All tests covering edge cases and error scenarios

### Technical Details

- **Clean Architecture**: New functionality follows existing architecture principles
- **No Code Duplication**: Batch processing reuses single product scraping logic
- **Type Safety**: Full TypeScript support for all new types and functions
- **Sequential Processing**: URLs processed one by one to be respectful to the server

### Examples

**Basic Batch Scraping:**
```typescript
import { scrapePaniniProducts } from 'panini-scraper';

const result = await scrapePaniniProducts([
  'https://panini.com.br/wolverine',
  'https://panini.com.br/x-men',
  'https://panini.com.br/spider-man'
]);

console.log(`✅ Success: ${result.successCount}/${result.totalProcessed}`);
```

**With Error Handling:**
```typescript
result.successes.forEach(({ url, product }) => {
  console.log(`${product.title}: R$ ${product.currentPrice}`);
});

result.failures.forEach(({ url, message }) => {
  console.error(`Failed ${url}: ${message}`);
});
```

## [1.1.0] - 2024-10-24

### Changed - **Breaking Changes**

- **Transformed from API/CLI to pure library**: The package is now exclusively a TypeScript library for programmatic use
- **Removed Express dependency**: API server functionality has been completely removed
- **Removed CLI functionality**: Command-line interface is no longer available
- **Removed `bin` entry point**: No longer installable as a global command
- **Updated package description**: Now accurately reflects library-only usage

### Added

- **Enhanced JSDoc documentation** across all modules:
  - Comprehensive examples for all public APIs
  - Detailed parameter descriptions
  - Thorough error documentation
  - Usage examples in all classes and functions
- **ARCHITECTURE.md**: Comprehensive architecture documentation covering:
  - Clean Architecture principles
  - SOLID principles application
  - Design patterns used
  - Best practices implemented
  - Layer responsibilities and dependencies
- **Improved type definitions** with better documentation
- **Package keywords updated** to reflect library nature

### Removed

- `src/server.ts` - CLI and server entry point
- `src/interfaces/api.controller.ts` - Express controller
- `src/interfaces/api.routes.ts` - Express routes
- `tests/unit/api.controller.test.ts` - API controller tests
- Express and @types/express dependencies
- ts-node-dev dependency (no longer needed)
- `start` and `dev` scripts from package.json
- `bin` configuration from package.json

### Improved

- **Documentation Quality**: All code now has comprehensive JSDoc comments
- **README.md**: Completely rewritten for library usage only
  - Removed API server sections
  - Removed CLI usage sections
  - Enhanced programmatic usage examples
  - Better quick start guide
  - Improved error handling examples
- **Test Coverage**: Maintained 95%+ coverage after refactoring
  - 100 tests passing
  - All tests updated to reflect new structure
  - Removed API-related tests

### Technical Improvements

- **Cleaner exports** in `src/index.ts` with better documentation
- **Simplified package.json** without server-related scripts
- **Better separation of concerns** focusing on library functionality
- **Reduced package size** by removing unused dependencies
- **Updated Jest configuration** to reflect new structure

### Migration Guide

#### For API Users (v1.0.x → v1.1.0)

The API server functionality has been removed. You have two options:

1. **Create your own API wrapper**:
```typescript
import express from 'express';
import { scrapePaniniProduct, InvalidUrlError } from 'panini-scraper';

const app = express();
app.use(express.json());

app.post('/api/scrape', async (req, res) => {
  try {
    const { url } = req.body;
    const product = await scrapePaniniProduct(url);
    res.json({ success: true, data: product });
  } catch (error) {
    if (error instanceof InvalidUrlError) {
      res.status(400).json({ error: error.message });
    } else {
      res.status(500).json({ error: 'Scraping failed' });
    }
  }
});

app.listen(3000);
```

2. **Use the library directly** in your Node.js application:
```typescript
import { scrapePaniniProduct } from 'panini-scraper';

const product = await scrapePaniniProduct('https://panini.com.br/product');
console.log(product);
```

#### For CLI Users (v1.0.x → v1.1.0)

The CLI has been removed. Use the library programmatically:

**Before (CLI)**:
```bash
panini-scraper scrape https://panini.com.br/product
```

**After (Node.js script)**:
```typescript
// scrape.ts
import { scrapePaniniProduct } from 'panini-scraper';

async function main() {
  const url = process.argv[2];
  const product = await scrapePaniniProduct(url);
  console.log(JSON.stringify(product, null, 2));
}

main();
```

```bash
npx ts-node scrape.ts https://panini.com.br/product
```

#### For Library Users (v1.0.x → v1.1.0)

**No breaking changes** - the programmatic API remains the same:
```typescript
// Still works exactly the same
import { scrapePaniniProduct, createPaniniScraper } from 'panini-scraper';

const product = await scrapePaniniProduct(url);
```

## [1.0.3] - Previous Release

### Features
- API server with Express
- CLI tool for command-line usage
- Library functionality
- Full web scraping capabilities

---

## Upgrade Notes

### Why these changes?

The package has been refocused as a **library-first solution**, removing the API and CLI functionality to:

1. **Simplify maintenance**: Focus on core scraping functionality
2. **Reduce dependencies**: Smaller package size, fewer security concerns
3. **Better flexibility**: Users can build their own API/CLI as needed
4. **Clearer purpose**: Pure library with single responsibility
5. **Easier testing**: No server-related test complexity

### What stays the same?

- ✅ All core scraping functionality
- ✅ TypeScript support
- ✅ Clean Architecture structure
- ✅ High test coverage (95%+)
- ✅ Comprehensive error handling
- ✅ Configuration options
- ✅ MIT License

### What's better?

- ✨ Comprehensive JSDoc documentation
- ✨ Detailed architecture documentation
- ✨ Better code examples
- ✨ Smaller package size
- ✨ Fewer dependencies
- ✨ Clearer focus and purpose

