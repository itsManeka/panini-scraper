import * as cheerio from 'cheerio';
import * as fs from 'fs';
import * as path from 'path';
import { extractPreOrderStatus } from '../src/infrastructure/extractors/preOrder.extractor';
import { extractPrices } from '../src/infrastructure/extractors/price.extractor';
import { extractStockStatus } from '../src/infrastructure/extractors/stock.extractor';
import { extractTitle } from '../src/infrastructure/extractors/title.extractor';

/**
 * Le as fixtures HTML reais de tests/fixtures/ (paginas de produto da Panini salvas) e mostra o que os
 * extractors do src dizem sobre titulo, estoque, pre-venda e preco de cada uma.
 *
 * Para executar: npm run example:html
 * Arquivo ausente = exit 1.
 */

const FIXTURES_DIR = path.join(__dirname, '..', 'tests', 'fixtures');
const FIXTURES = ['panini-em-estoque.html', 'panini-pre-venda.html', 'panini-esgotado.html'];

function describeFixture(name: string): boolean {
    const filePath = path.join(FIXTURES_DIR, name);
    if (!fs.existsSync(filePath)) {
        console.error(`Arquivo HTML nao encontrado: ${filePath}`);
        return false;
    }

    const $ = cheerio.load(fs.readFileSync(filePath, 'utf-8'));
    const title = extractTitle($);
    const inStock = extractStockStatus($);
    const isPreOrder = extractPreOrderStatus($);
    const { currentPrice, fullPrice } = extractPrices($);

    console.log(
        `${name} | titulo="${title}" | inStock=${inStock} | isPreOrder=${isPreOrder} | currentPrice=${currentPrice} | fullPrice=${fullPrice}`
    );
    return true;
}

function main(): void {
    let allFound = true;
    for (const name of FIXTURES) {
        try {
            if (!describeFixture(name)) {
                allFound = false;
            }
        } catch (error: unknown) {
            console.error(`Erro ao processar ${name}:`, error);
            allFound = false;
        }
    }
    process.exitCode = allFound ? 0 : 1;
}

main();
