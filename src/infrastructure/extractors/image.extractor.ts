import * as cheerio from 'cheerio';
import { Logger } from '../../domain/logger';
import { consoleLogger } from '../logger';
import { warnDiscarded } from './fieldGuard';
import { JsonLdProduct, JsonLdProductsReader, createJsonLdProductsReader } from './jsonLdProduct';

const PANINI_BASE_URL = 'https://panini.com.br';

/** Teto de uma URL de imagem aceita (medido: max real 101 chars). */
const MAX_IMAGE_URL_LENGTH = 2048;
/** Teto de bytes de um `<script>` analisado (medido: real ~1 KB); maior que isso e ignorado. */
const MAX_SCRIPT_LENGTH = 64 * 1024;
/** Orcamento total de bytes de `<script>` analisados por pagina. */
const MAX_SCRIPTS_TOTAL_LENGTH = 256 * 1024;

/** Teto de candidatos de imagem lidos do `image` do JSON-LD por pagina (entrada hostil: array enorme). */
const MAX_JSON_LD_IMAGE_CANDIDATES = 20;

/** Maximo de avisos de `imageUrl` descartada por pagina (entrada hostil: centenas de candidatos invalidos). */
const MAX_IMAGE_WARNINGS_PER_PAGE = 5;

/** Dominios de CDN de imagem (o proprio host ou subdominio). */
const EXTERNAL_IMAGE_HOSTS = ['cloudfront.net', 'amazonaws.com'];

/** Campo `url` de JSON generico em `<script>` so vale se parecer imagem (extensao ou CDN de imagem). */
const IMAGE_PATH_PATTERN = /\.(jpg|jpeg|png|webp)$/i;

/** Junta as URLs candidatas do `image` do JSON-LD: string, array de string/`ImageObject` ou `ImageObject` (`url`). */
function collectImageCandidates(value: unknown, out: string[], depth = 0): void {
	if (out.length >= MAX_JSON_LD_IMAGE_CANDIDATES || depth > 2) {
		return;
	}
	if (typeof value === 'string') {
		out.push(value);
	} else if (Array.isArray(value)) {
		for (const item of value) {
			collectImageCandidates(item, out, depth + 1);
		}
	} else if (typeof value === 'object' && value !== null) {
		const url = (value as Record<string, unknown>)['url'];
		if (typeof url === 'string') {
			out.push(url);
		}
	}
}

/** Endpoint REST nunca e foto de produto, venha de que campo vier. */
function isRestEndpoint(src: string): boolean {
	return src.toLowerCase().includes('/rest/');
}

/** Palavra do path que comeca com `logo` (`/logo/`, `panini-logo_2.png`, `logo2.png`, `logoPanini.png`); `logo` no fim ou no meio de palavra (`prologo.jpg`, `catalogo.jpg`) nao conta. */
const LOGO_PATH_PATTERN = /(^|[/_.@-])logo/i;

/** Logo do site nao e foto de produto: decide pelo path da URL (a URL crua quando nao parseia). */
function isLogoImage(src: string): boolean {
	let path: string;
	try {
		path = new URL(src).pathname;
	} catch {
		path = src;
	}
	return LOGO_PATH_PATTERN.test(path);
}

function jsonLdImageCandidates(products: JsonLdProduct[]): string[] {
	const candidates: string[] = [];
	for (const product of products) {
		collectImageCandidates(product.image, candidates);
	}
	return candidates.filter(src => !isRestEndpoint(src) && !isLogoImage(src));
}

/** CDN de imagem pelo hostname (`cloudfront.net`/`amazonaws.com` ou subdominio), nunca pela query nem pelo path. */
function isExternalImage(src: string): boolean {
	let host: string;
	try {
		host = new URL(src).hostname.toLowerCase();
	} catch {
		return false;
	}
	return EXTERNAL_IMAGE_HOSTS.some(domain => host === domain || host.endsWith(`.${domain}`));
}

/** `url` de JSON generico: so vale com extensao de imagem no path ou host de CDN de imagem, e sem `logo`. */
function isImageLikeUrl(candidate: string): boolean {
	if (isLogoImage(candidate)) {
		return false;
	}
	try {
		return IMAGE_PATH_PATTERN.test(new URL(candidate).pathname) || isExternalImage(candidate);
	} catch {
		return false;
	}
}

/**
 * Aceita o candidato so se couber no teto e usar http(s); senao avisa (sem o valor inteiro) e devolve false.
 * O mesmo candidato reprovado em varios estagios da cadeia avisa uma vez so (`warned`, por chamada), e a pagina
 * emite no maximo `MAX_IMAGE_WARNINGS_PER_PAGE` avisos.
 */
function isAcceptableImage(src: string, logger: Logger, warned: Set<string>): boolean {
	if (src.length > MAX_IMAGE_URL_LENGTH || !/^https?:\/\//i.test(src)) {
		if (!warned.has(src) && warned.size < MAX_IMAGE_WARNINGS_PER_PAGE) {
			warned.add(src);
			warnDiscarded(logger, 'imageUrl', src);
		}
		return false;
	}
	return true;
}

/**
 * Extracts the main product image URL.
 * Ordem: (0) `image` do JSON-LD decide sozinho quando tem candidato valido e nenhum e cloudfront/amazonaws
 * (primeiro nao placeholder; so placeholder = `''`); (1) `<img>` cloudfront/amazonaws; (2) primeiro `image`
 * valido do JSON-LD; (3) heuristicas de pagina (scripts, seletores, containers, ultimo recurso).
 * `readProducts` e o leitor de JSON-LD da pagina (ver `createJsonLdProductsReader`).
 */
export function extractImageUrl(
	$: cheerio.CheerioAPI,
	logger: Logger = consoleLogger,
	readProducts: JsonLdProductsReader = createJsonLdProductsReader($, logger)
): string {
	const warned = new Set<string>();
	const accept = (src: string): boolean => isAcceptableImage(src, logger, warned);

	const jsonLdImages = jsonLdImageCandidates(readProducts()).filter(accept);
	const jsonLdPhoto = jsonLdImages.find(src => !isPlaceholderImage(src));
	if (jsonLdImages.length > 0 && !jsonLdImages.some(isExternalImage)) {
		return jsonLdPhoto ?? '';
	}

	// First, look for external image sources that are not placeholders. These steps match `cloudfront` by substring
	// (CSS attribute selectors over the site's own markup, unchanged); the JSON-LD steps above decide by hostname.
	const externalImageSources = [
		'img[src*="cloudfront"]',
		'img[src*="amazonaws.com"]',
		'img[data-src*="cloudfront"]',
		'img[data-original*="cloudfront"]',
		'img[data-lazy*="cloudfront"]'
	];

	for (const selector of externalImageSources) {
		const img = $(selector).first();
		const src = img.attr('src') ||
			img.attr('data-src') ||
			img.attr('data-lazy') ||
			img.attr('data-original') ||
			'';

		if (src && !isPlaceholderImage(src) && accept(src)) {
			return src;
		}
	}

	// Look for any images with CloudFront or external CDN URLs in the entire page
	let foundExternalImage = '';
	$('img').each((_index, element) => {
		const img = $(element);
		const srcAttributes = [
			img.attr('src'),
			img.attr('data-src'),
			img.attr('data-lazy'),
			img.attr('data-original')
		];

		for (const src of srcAttributes) {
			if (src && (src.includes('cloudfront') || src.includes('amazonaws.com')) && !isPlaceholderImage(src) && accept(src)) {
				foundExternalImage = src;
				return false; // Break out of each loop
			}
		}
	});

	if (foundExternalImage) {
		return foundExternalImage;
	}

	if (jsonLdPhoto) {
		return jsonLdPhoto;
	}

	// Try to find real image URLs in JavaScript content
	const constructedImageUrl = tryConstructImageUrl($, logger, accept);
	if (constructedImageUrl) {
		return constructedImageUrl;
	}

	// Fallback to original selectors but filter out placeholders
	const imageSelectors = [
		'.product-image img',
		'.product-photo img',
		'.main-image img',
		'.product-gallery img',
		'.gallery img:first',
		'.hero-image img',
		'.primary-image img',
		'[data-testid="product-image"] img',
		'.product-media img',
		'img[alt*="produto"]',
		'img[alt*="product"]'
	];

	for (const selector of imageSelectors) {
		const img = $(selector).first();
		let src = img.attr('src') ||
			img.attr('data-src') ||
			img.attr('data-lazy') ||
			img.attr('data-original') ||
			'';

		if (src && !isPlaceholderImage(src)) {
			// Convert relative URLs to absolute
			if (src.startsWith('/')) {
				src = PANINI_BASE_URL + src;
			}
			// Make sure it's a valid image URL and not a placeholder
			if ((src.includes('.jpg') || src.includes('.jpeg') || src.includes('.png') || src.includes('.webp') || src.includes('cloudfront')) &&
				!isPlaceholderImage(src) && accept(src)) {
				return src;
			}
		}
	}

	// Try to find images in specific containers
	const containerSelectors = [
		'.product-image-main',
		'.product-images',
		'.image-container',
		'.hero-section'
	];

	for (const containerSelector of containerSelectors) {
		const container = $(containerSelector);
		if (container.length > 0) {
			const img = container.find('img').first();
			let src = img.attr('src') || img.attr('data-src') || '';

			if (src && !isPlaceholderImage(src)) {
				if (src.startsWith('/')) {
					src = PANINI_BASE_URL + src;
				}
				if ((src.includes('.jpg') || src.includes('.jpeg') || src.includes('.png') || src.includes('.webp') || src.includes('cloudfront')) &&
					!isPlaceholderImage(src) && accept(src)) {
					return src;
				}
			}
		}
	}

	// Last resort: try to find ANY non-placeholder image, even if it's local
	let fallbackImage = '';
	$('img').each((_index, element) => {
		const img = $(element);
		const srcAttributes = [
			img.attr('src'),
			img.attr('data-src'),
			img.attr('data-lazy'),
			img.attr('data-original')
		];

		for (const src of srcAttributes) {
			if (src && !isPlaceholderImage(src)) {
				// Skip navigation and logo images (sem diferenciar caixa: `BANNER_*.jpg`)
				const lowerSrc = src.toLowerCase();
				if (!isLogoImage(src) &&
					!lowerSrc.includes('nav') &&
					!lowerSrc.includes('icon') &&
					!lowerSrc.includes('banner') &&
					(src.includes('.jpg') || src.includes('.jpeg') || src.includes('.png') || src.includes('.webp'))) {

					const absoluteSrc = src.startsWith('/') ? PANINI_BASE_URL + src : src;

					if (!fallbackImage && accept(absoluteSrc)) {
						fallbackImage = absoluteSrc;
					}
				}
			}
		}
	});

	if (fallbackImage) {
		return fallbackImage;
	}

	// If no valid image found, return empty string instead of constructing potentially invalid URLs
	return '';
}

/**
 * Attempts to construct image URL based on page content and known patterns
 */
function tryConstructImageUrl($: cheerio.CheerioAPI, logger: Logger, accept: (src: string) => boolean): string {
	// Look for specific patterns in scripts or data attributes that directly reference images
	const scripts = $('script');
	let foundImageReference = '';
	let analyzedLength = 0;

	scripts.each((_index, element) => {
		const scriptContent = $(element).html() || '';

		// Entrada hostil: script gigante e ignorado (as regexes abaixo eram quadraticas) e o total e limitado.
		if (scriptContent.length > MAX_SCRIPT_LENGTH) {
			logger.warn('Script acima do teto ignorado na busca de imagem', {
				field: 'imageUrl',
				length: scriptContent.length
			});
			return;
		}
		analyzedLength += scriptContent.length;
		if (analyzedLength > MAX_SCRIPTS_TOTAL_LENGTH) {
			logger.warn('Orcamento de scripts estourado na busca de imagem; scripts restantes ignorados', {
				field: 'imageUrl',
				analyzedLength
			});
			return false; // Budget exhausted
		}

		// Look for JSON data with image URLs
		try {
			// Try to find JSON objects that might contain image data
			const jsonMatches = scriptContent.match(/\{[^{}]*"image"[^{}]*\}/g) ||
				scriptContent.match(/\{[^{}]*"src"[^{}]*\}/g) ||
				scriptContent.match(/\{[^{}]*"url"[^{}]*\}/g);

			if (jsonMatches) {
				for (const jsonMatch of jsonMatches) {
					try {
						const parsedJson = JSON.parse(jsonMatch);
						const imageFields = ['image', 'src', 'url', 'imageUrl', 'photo'];

						for (const field of imageFields) {
							if (parsedJson[field] && typeof parsedJson[field] === 'string') {
								const imageUrl = parsedJson[field];
								if (!isPlaceholderImage(imageUrl) &&
									(imageUrl.includes('http') || imageUrl.startsWith('/'))) {
									const candidate = imageUrl.startsWith('/') ? PANINI_BASE_URL + imageUrl : imageUrl;
									const imageLike = field !== 'url' || isImageLikeUrl(candidate);
									if (imageLike && !isRestEndpoint(candidate) && accept(candidate)) {
										foundImageReference = candidate;
										return false; // Break
									}
								}
							}
						}
					} catch {
						// Ignore JSON parsing errors
					}
				}
			}
		} catch {
			// Ignore errors
		}

		// Look for CloudFront URLs in JavaScript - must be complete URLs
		const cloudFrontMatch = scriptContent.match(/https:\/\/d[a-z0-9]{1,64}\.cloudfront\.net\/[^"'\s]{1,2048}\.(jpg|jpeg|png|webp)/gi);
		const cloudFrontImage = cloudFrontMatch?.find(url => accept(url));
		if (cloudFrontImage) {
			foundImageReference = cloudFrontImage;
			return false; // Break
		}

		// Look for other CDN image URLs
		const cdnImageMatch = scriptContent.match(/https:\/\/[^"'\s]{1,2048}\.(jpg|jpeg|png|webp)/gi);
		if (cdnImageMatch && cdnImageMatch.length > 0) {
			// Filter out placeholders and social media images
			const validImages = cdnImageMatch.filter(url =>
				!isPlaceholderImage(url) &&
				!isLogoImage(url) &&
				!isRestEndpoint(url) &&
				!url.includes('facebook.com') &&
				!url.includes('twitter.com') &&
				!url.includes('instagram.com')
			);
			const validImage = validImages.find(url => accept(url));
			if (validImage) {
				foundImageReference = validImage;
				return false; // Break
			}
		}
	});

	return foundImageReference;
}

/**
 * Checks if an image URL is a placeholder image
 */
function isPlaceholderImage(src: string): boolean {
	const placeholderPatterns = [
		'placeholder',
		'default/panini-placeholder',
		'no-image',
		'loading',
		'spinner'
	];

	return placeholderPatterns.some(pattern =>
		src.toLowerCase().includes(pattern.toLowerCase())
	);
}
