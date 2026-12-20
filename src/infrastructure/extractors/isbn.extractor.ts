import { JsonLdProductsReader } from './jsonLdProduct';

const ISBN13_LENGTH = 13;

/**
 * Normaliza e valida um ISBN-13: aceita so string, remove hifens e espacos, exige exatamente 13 digitos e
 * prefixo 978 ou 979 (ISBN-13 so existe com um deles; EAN 789 e ISSN 977 sao recusados) e digito verificador correto
 * (pesos 1 e 3). Entre 978 e 979 nao ha filtro: isso e do consumidor.
 * Devolve so os digitos, ou `undefined` quando invalido.
 */
export function normalizeIsbn13(value: unknown): string | undefined {
	if (typeof value !== 'string') {
		return undefined;
	}
	const digits = value.replace(/[-\s]/g, '');
	if (!/^\d+$/.test(digits) || digits.length !== ISBN13_LENGTH || !/^97[89]/.test(digits)) {
		return undefined;
	}
	let sum = 0;
	for (let index = 0; index < ISBN13_LENGTH - 1; index += 1) {
		sum += Number(digits[index]) * (index % 2 === 0 ? 1 : 3);
	}
	const check = (10 - (sum % 10)) % 10;
	return check === Number(digits[ISBN13_LENGTH - 1]) ? digits : undefined;
}

/** Primeiro bloco JSON-LD `Product` com `isbn` valido; ausente, vazio ou invalido = `undefined`. */
export function extractIsbn(readProducts: JsonLdProductsReader): string | undefined {
	for (const product of readProducts()) {
		const isbn = normalizeIsbn13(product.isbn);
		if (isbn !== undefined) {
			return isbn;
		}
	}
	return undefined;
}
