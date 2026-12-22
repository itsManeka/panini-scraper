import {
    HttpConfig,
    InvalidUrlError,
    PaniniScraperService,
    ProductScrapingError,
    RedirectNotAllowedError,
    scrapePaniniProduct,
    scrapePaniniProducts
} from '../../src/index';
import { clearProxyEnv, LocalProxy } from '../helpers/localProxy';

const PAGE = 'http://panini.com.br/p';

describe('PaniniScraperService redirect limit and input URL (real HttpClient, local proxy)', () => {
    const proxy = new LocalProxy();
    let restoreEnv: () => void;

    beforeAll(async () => {
        restoreEnv = clearProxyEnv();
        await proxy.start();
    });

    afterAll(async () => {
        await proxy.stop();
        restoreEnv();
    });

    beforeEach(() => {
        proxy.reset();
    });

    const config = (extra: HttpConfig = {}): HttpConfig => ({ ...proxy.config, retry: { maxRetries: 0 }, ...extra });

    const scrapeError = (url: string, extra?: HttpConfig): Promise<unknown> =>
        new PaniniScraperService(config(extra)).scrapeProduct(url).then(
            () => Promise.reject(new Error('expected a rejection')),
            (error: unknown) => error
        );

    async function expectInvalidInput(url: string, extra?: HttpConfig): Promise<void> {
        const error = await scrapeError(url, extra);
        expect(error).toBeInstanceOf(InvalidUrlError);
        expect(proxy.log).toEqual([]);
    }

    describe('refused redirect', () => {
        beforeEach(() => {
            proxy.routes = { [PAGE]: { location: 'http://evil.test/x' } };
        });

        it('C3299 scrapeProduct delivers the typed error unwrapped', async () => {
            const error = await scrapeError(PAGE);

            expect(error).toBeInstanceOf(RedirectNotAllowedError);
            expect(error).toBeInstanceOf(ProductScrapingError);
            expect(error).toMatchObject({ name: 'RedirectNotAllowedError', url: PAGE, statusCode: undefined });
            expect((error as Error).message).not.toContain('Failed to scrape product');
            expect(proxy.log).toEqual([PAGE]);
        });

        it('C3300 the batch reports it as a failure', async () => {
            const result = await scrapePaniniProducts([PAGE], config());

            expect(result.successCount).toBe(0);
            expect(result.failures[0].error).toBeInstanceOf(RedirectNotAllowedError);
        });
    });

    describe('input URL', () => {
        it('C3301 refuses a host that only starts with the Panini one', async () => {
            await expectInvalidInput('https://panini.com.br.evil.com/x');
        });

        it('C3302 refuses the Panini host used as userinfo of another host', async () => {
            await expectInvalidInput('https://panini.com.br@evil.com/x');
        });

        it('C3303 refuses userinfo on the right host', async () => {
            await expectInvalidInput('https://panini.com.br@panini.com.br/x');
            await expectInvalidInput('https://u:p@panini.com.br/x');
        });

        it('C3304 refuses another port', async () => {
            await expectInvalidInput('https://panini.com.br:8080/x');
        });

        it('C3305 refuses a trailing dot in the host', async () => {
            await expectInvalidInput('https://panini.com.br./x');
        });

        it('C3306 a URL that does not parse is an InvalidUrlError', async () => {
            await expectInvalidInput('https://panini.com.br:99999/x');
        });

        it('C3307 refuses a URL without the slashes, which the URL parser alone would accept', async () => {
            await expectInvalidInput('https:panini.com.br/x');
        });

        it.each([
            ['http://panini.com.br/x', 'http://panini.com.br/x'],
            ['http://www.panini.com.br/x?a=1', 'http://www.panini.com.br/x?a=1'],
            ['https://panini.com.br/x', 'CONNECT panini.com.br:443'],
            ['https://www.panini.com.br/x?a=1', 'CONNECT www.panini.com.br:443'],
            ['https://panini.com.br:443/x', 'CONNECT panini.com.br:443']
        ])('C3308 accepts %s', async (url, entry) => {
            expect(await scrapeError(url)).not.toBeInstanceOf(InvalidUrlError);
            expect(proxy.log).toEqual([entry]);
        });

        it('C3309 scrapePaniniProduct still accepts a URL without protocol', async () => {
            await expect(scrapePaniniProduct('panini.com.br/x', config())).rejects.not.toBeInstanceOf(InvalidUrlError);
            expect(proxy.log).toEqual(['CONNECT panini.com.br:443']);
        });

        it('C3310 allowedRedirectHosts neither widens nor narrows the input URL', async () => {
            await expectInvalidInput('https://evil.com/x', { allowedRedirectHosts: ['evil.com'] });

            expect(await scrapeError(PAGE, { allowedRedirectHosts: [] })).not.toBeInstanceOf(InvalidUrlError);
            expect(proxy.log).toEqual([PAGE]);
        });
    });
});
