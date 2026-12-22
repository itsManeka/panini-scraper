# panini-scraper

Biblioteca npm para scraping da Panini Brasil. Publicado como `panini-scraper`.

## API publica

```typescript
import { scrapePaniniProduct, scrapePaniniProducts, createPaniniScraper } from 'panini-scraper';

// Produto unico
const product = await scrapePaniniProduct('https://panini.com.br/produto/...');

// Batch
const results = await scrapePaniniProducts(['url1', 'url2']);

// Factory com config
const scraper = createPaniniScraper({ timeout: 5000, proxy: '...' });
```

## Arquitetura

Clean Architecture (domain -> use cases -> infrastructure).

```
src/
  domain/          product.entity.ts, product.repository.ts
  usecases/        scrapeProduct.usecase.ts
  infrastructure/  httpClient.ts, paniniScraper.service.ts, extractors/ (title, price, format, contributors, productId, image, stock, preOrder)
  interfaces/      tipos de interface
```

## Mapeamento para GibiPromo

| panini-scraper | GibiPromo Product |
|----------------|-------------------|
| `id` (SKU da referencia) | `PN-<SKU>`; `panini-<digitos>` (sem referencia) e instavel, nao usar como chave |
| `stockDetermined`, `isbn`, `statusCode` | campos opcionais (`statusCode` so em erro); ver README |
| `currentPrice` (number) | `price` |
| `fullPrice` (number) | `full_price` |
| `inStock` | `in_stock` |
| `isPreOrder` | `preorder` |
| `imageUrl` | `image` |

## Comandos

```bash
npm test              # Jest
npm run build         # TypeScript compiler
npm run typecheck     # tsc sobre src, tests e examples
npm run lint          # ESLint 9 (flat config)
```

## Convencoes

- Node.js 22+ (`.nvmrc`); desenvolver neste repo pede 22.12+ (`require` de dependencia so ESM); ESLint 9 com `eslint.config.mjs` (nao usar `.eslintrc*`)
- TypeScript strict, Clean Architecture, SOLID
- Testes unitarios + integracao
- Cobertura minima de 80% (threshold em `jest.config.ts`)

## Release

- Versao vem do primeiro `## [X.Y.Z]` do `CHANGELOG.md` (Keep a Changelog; `## [Unreleased]` e ignorado). O `package.json.version` deve igualar essa versao; divergencia falha o job de publish.
- Branch de trabalho nasce de `dev`; o release e o PR `dev` -> `main`, que publica ao entrar na `main`. Tag `v<versao>` no mesmo commit = skip; em outro commit = falha.
- Tag anotada e GitHub Release (notas = secao do CHANGELOG) sao criados depois do publish.
- Publicacao no npm por Trusted Publishing (OIDC), sem token, no environment `npm-publish`, com provenance.
- PR para `main` so de `dev` ou `hotfix/*` do mesmo repo: o check `pr-source-guard` (`pull_request_target`, script da base) reprova o resto.
- Commits em Conventional Commits: commitlint + husky (`commit-msg`) recusam mensagem fora do padrao. O tipo do commit nao define a versao.

## Indice

- [add-scraper](skills/add-scraper/SKILL.md) — skill para adicionar novo scraper/parser

Agente de implementacao deste repo: `developer --stack=scraper`.
