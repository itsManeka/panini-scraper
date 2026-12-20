# Fixtures HTML da Panini

HTML real de paginas de produto (PDP) de `panini.com.br`, minimizado. Alimentam os testes dos extractors de estoque e
pre-venda (e `scrapeProduct`).

| Arquivo | URL | Captura (UTC) | Caso |
|---|---|---|---|
| `panini-em-estoque.html` | https://panini.com.br/naruto-gold-vol-45 | 2026-12-09T00:03:07Z | Em estoque (JSON-LD `InStock`) |
| `panini-esgotado.html` | https://panini.com.br/guerras-secretas-marvel-essenciais | 2026-12-09T00:03:25Z | Esgotado (`.stock.unavailable` no bloco do produto, JSON-LD `OutOfStock`) |
| `panini-pre-venda.html` | https://panini.com.br/a-saga-dos-x-men-vol-11 | 2026-12-09T00:03:29Z | Pre-venda (`.infobase-label-presale`, JSON-LD `PreOrder`) |
| `panini-falso-positivo.html` | https://panini.com.br/ultimate-x-men-vol-3 | 2026-12-09T00:03:16Z | Em estoque, mas com "Fora de estoque" no bloco de volumes relacionados (fora de `.product-info-main`) |
| `panini-falso-positivo-2.html` | https://panini.com.br/solo-leveling-novel-05 | 2026-12-09T00:03:20Z | Idem, segundo exemplo |

## Como foram geradas

1. Captura por navegador (Chromium headed via `playwright`): o HTML do `fetch()` de dentro da pagina (o mesmo que o
   scraper recebe), ~290 KB cada.
2. Minimizacao com `cheerio`: ficam o `<title>`, o JSON-LD `@type: Product` (unico `<script>`), `main.page-main`
   (inclui `.product-info-main` e a label `infobase-label-presale`) e `.page-bottom` (tabela de atributos com a
   "Referencia" e o bloco `.volume-container-wrapper` dos relacionados). Removidos: demais `<script>`, `<style>`,
   `<link>`, `<noscript>`, `<svg>`, `<iframe>`, `<template>`, `<form>` (conteudo mantido), `input[type=hidden]`
   (`form_key`), atributos `data-mage-init`/`data-post` e comentarios. Sem cookies, tokens ou ids de sessao.
3. Nao edite as fixtures a mao: regenere pela captura.

## Capturas de produto (imagem do JSON-LD)

| Arquivo | Caso |
|---|---|
| `absolute-batman-01.html` | Quadrinho: JSON-LD `image` cloudfront (`-S897-f.webp`) e 1 `<img>` cloudfront (`-S350-FWEBP`); o `<img>` vence |
| `brasileirao-2026-album-capa-dura.html` | Foto em `/media`: `image` do JSON-LD (3 URLs, a 1a vale) |
| `brasileirao-2026-kit-com-40-envelopes.html` | Foto em `/media`: `image` do JSON-LD |
| `turma-da-monica-jovem-63-box.html` | JSON-LD so com placeholder e nenhum `<img>` cloudfront: `imageUrl` vazio |

Mantem os 5 blocos `application/ld+json` (inclui `Organization`/logo, para exercitar a guarda contra URL de pagina,
logo e `/rest/`) e o DOM do corpo. Regeneracao: script `cheerio` de uso unico (nao versionado) sobre a captura bruta do
navegador (mesmo HTML que o scraper recebe, ~300 KB), que remove todo `<script>` que nao seja `application/ld+json`,
`<style>`, `<link>`, `<noscript>`, `<svg>`, `<iframe>`, `<template>`, `input[type=hidden]` (`form_key`), os atributos
`data-mage-init`/`data-post` e os comentarios. Confira que `form_key`, `phpsessid` e `csrf` nao aparecem
(`tests/unit/fixtures.captura.sanity.test.ts`).

## Aviso

`curl`/`axios` levam **403** do WAF da Panini (`Error 54113`) a partir de varios IPs; so o navegador captura. O
`httpClient` retenta o 403 com o proximo User-Agent do pool (ver CHANGELOG).
