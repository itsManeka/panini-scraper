import http from 'http';
import axios, { AxiosError, AxiosInstance } from 'axios';
import { HttpConfig, RedirectNotAllowedError } from '../../src/domain';
import { HttpClient, HttpRequestError } from '../../src/infrastructure/httpClient';
import { clearProxyEnv, close, listen, LocalProxy } from '../helpers/localProxy';

const START = 'http://panini.com.br/a';
const WWW = 'http://www.panini.com.br/b';
const EVIL = 'http://evil.test/x';

type Hook = (options: Record<string, unknown>, from?: string) => void;

describe('HttpClient redirect limit (real axios, local servers)', () => {
    const proxy = new LocalProxy();
    let restoreEnv: () => void;
    let sleep: jest.Mock;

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
        sleep = jest.fn().mockResolvedValue(undefined);
    });

    const build = (config: Record<string, unknown> = {}): HttpClient =>
        new HttpClient({ ...proxy.config, ...config } as HttpConfig, { sleep });

    const failure = (promise: Promise<unknown>): Promise<unknown> =>
        promise.then(
            (value) => Promise.reject(new Error(`expected a rejection, got ${JSON.stringify((value as { data?: unknown }).data)}`)),
            (error: unknown) => error
        );

    /** START redirects to `location`; the client must refuse it after the single request to START. */
    async function expectRefused(client: HttpClient, location: string, redirectTarget?: string): Promise<RedirectNotAllowedError> {
        proxy.routes = { [START]: { location } };
        const error = await failure(client.get(START));
        expect(error).toBeInstanceOf(RedirectNotAllowedError);
        expect(proxy.log).toEqual([START]);
        expect(sleep).not.toHaveBeenCalled();
        if (redirectTarget !== undefined) {
            expect((error as RedirectNotAllowedError).redirectTarget).toBe(redirectTarget);
        }
        return error as RedirectNotAllowedError;
    }

    async function expectFollowed(client: HttpClient, location: string): Promise<void> {
        proxy.routes = { [START]: { location }, [location]: { body: 'final page' } };
        const response = await client.get(START);
        expect(response.data).toBe('final page');
        expect(proxy.log).toEqual([START, location]);
    }

    /** The `beforeRedirect` and the axios instance the client got from `axios.create`. */
    function capture(config?: HttpConfig): { client: HttpClient; hook: Hook; instance: AxiosInstance } {
        const createSpy = jest.spyOn(axios, 'create');
        const client = new HttpClient(config, { sleep });
        const beforeRedirect = createSpy.mock.calls[0][0]?.beforeRedirect;
        const hook: Hook = (options, from = START) =>
            beforeRedirect?.(options, { headers: {}, statusCode: 302 }, { headers: {}, url: from, method: 'GET' });
        return { client, hook, instance: createSpy.mock.results[0].value as AxiosInstance };
    }

    function thrownBy(hook: Hook, options: Record<string, unknown>, from?: string): unknown {
        try {
            hook(options, from);
        } catch (error) {
            return error;
        }
        throw new Error('expected the hook to throw');
    }

    function axiosErrorWithCause(cause: unknown): AxiosError {
        const error = new AxiosError('Redirected request failed', 'ERR_FR_REDIRECTION_FAILURE');
        (error as { cause?: unknown }).cause = cause;
        return error;
    }

    describe('decision by the real destination, not by the proxy host', () => {
        it('C3267 follows a redirect between the default hosts through a proxy', async () => {
            await expectFollowed(build(), WWW);
        });

        it('C3268 refuses another host even when the proxy host is on the list', async () => {
            await expectRefused(build({ allowedRedirectHosts: ['127.0.0.1'] }), EVIL, 'http://evil.test');
        });
    });

    describe('without a proxy, the destination server receives nothing', () => {
        let origin: http.Server;
        let destination: http.Server;
        let originUrl: string;
        let destinationPort: number;
        let location: string;
        let originHits: number;
        let destinationHits: number;

        beforeAll(async () => {
            origin = http.createServer((_req, res) => {
                originHits += 1;
                res.writeHead(302, { Location: location });
                res.end();
            });
            destination = http.createServer((_req, res) => {
                destinationHits += 1;
                res.end('internal');
            });
            originUrl = `http://127.0.0.1:${await listen(origin)}/`;
            destinationPort = await listen(destination);
        });

        afterAll(async () => {
            await close(origin);
            await close(destination);
        });

        beforeEach(() => {
            originHits = 0;
            destinationHits = 0;
        });

        async function expectNoHit(target: string): Promise<void> {
            location = target;
            const error = await failure(new HttpClient(undefined, { sleep }).get(originUrl));
            expect(destinationHits).toBe(0);
            expect(error).toBeInstanceOf(RedirectNotAllowedError);
            expect(originHits).toBe(1);
            expect(sleep).not.toHaveBeenCalled();
        }

        it('C3269 refuses a redirect to a local service', async () => {
            await expectNoHit(`http://localhost:${destinationPort}/x`);
        });

        it('C3270 refuses a local service disguised with the Panini host as userinfo', async () => {
            await expectNoHit(`http://panini.com.br@localhost:${destinationPort}/x`);
        });
    });

    describe('each rule alone refuses the destination', () => {
        it('C3271 refuses the cloud metadata address', async () => {
            await expectRefused(build(), 'http://169.254.169.254/');
        });

        it('C3272 refuses localhost without a port', async () => {
            await expectRefused(build(), 'http://localhost/');
        });

        it('C3273 refuses a host that only starts with an allowed one', async () => {
            await expectRefused(build(), 'http://panini.com.br.evil.com/');
        });

        it('C3274 refuses a subdomain that is not on the list', async () => {
            await expectRefused(build(), 'http://loja.panini.com.br/');
        });

        it('C3275 refuses an allowed host with a username', async () => {
            await expectRefused(build(), 'http://u@panini.com.br/');
        });

        it('C3276 refuses an allowed host with a password only', async () => {
            await expectRefused(build(), 'http://:p@panini.com.br/');
        });

        it('C3277 refuses an allowed host on another port', async () => {
            await expectRefused(build(), 'http://panini.com.br:8080/');
        });

        it('C3278 refuses the default port of the other protocol', async () => {
            await expectRefused(build(), 'http://panini.com.br:443/');
        });

        it('C3279 refuses an allowed host with a trailing dot', async () => {
            await expectRefused(build(), 'http://panini.com.br./');
        });

        it('C3280 refuses a protocol other than http and https with the typed error', async () => {
            await expectRefused(build(), 'ftp://panini.com.br/x', 'ftp://panini.com.br');
        });
    });

    describe('chain and error data', () => {
        it('C3281 refuses at the second hop and reports the URL the caller asked for', async () => {
            proxy.routes = { [START]: { location: WWW }, [WWW]: { location: EVIL } };

            const error = await failure(build().get(START));

            expect(error).toBeInstanceOf(RedirectNotAllowedError);
            expect(error).toMatchObject({ url: START, redirectTarget: 'http://evil.test' });
            expect(proxy.log).toEqual([START, WWW]);
            expect(sleep).not.toHaveBeenCalled();
        });

        it('C3282 follows a chain that stays on the allowed hosts', async () => {
            const last = 'http://panini.com.br/c';
            proxy.routes = { [START]: { location: WWW }, [WWW]: { location: last }, [last]: { body: 'final page' } };

            const response = await build().get(START);

            expect(response.data).toBe('final page');
            expect(proxy.log).toEqual([START, WWW, last]);
        });

        it('C3283 the error carries only protocol, host and port of the destination', async () => {
            const error = await expectRefused(
                build(),
                'http://usuario-secreto:senha-secreta@evil.test:9999/caminho-secreto?token=query-secreta#fragmento-secreto',
                'http://evil.test:9999'
            );

            expect(error.statusCode).toBeUndefined();
            expect((error as { cause?: unknown }).cause).toBeUndefined();
            const dump = Object.getOwnPropertyNames(error)
                .map((key) => `${key}=${String(Object.getOwnPropertyDescriptor(error, key)?.value)}`)
                .join('\n');
            expect(`${dump}\n${error.message}\n${error.stack}`).not.toMatch(/secret[oa]/);
        });

        it('C3284 finds the refusal at any level of the cause chain', async () => {
            const { client, hook, instance } = capture();
            const refusal = thrownBy(hook, { href: EVIL });
            const oneLevel = axiosErrorWithCause(refusal);
            const threeLevels = axiosErrorWithCause({ cause: { cause: refusal } });
            const getSpy = jest.spyOn(instance, 'get');

            for (const rejection of [oneLevel, threeLevels]) {
                getSpy.mockRejectedValueOnce(rejection);
                expect(await failure(client.get(START))).toBeInstanceOf(RedirectNotAllowedError);
            }
            expect(sleep).not.toHaveBeenCalled();
        });

        it('C3285 an unrelated or circular cause keeps the error and the retries of a network failure', async () => {
            const { client, instance } = capture({ retry: { maxRetries: 1 } });
            const circular: { cause?: unknown } = {};
            circular.cause = circular;
            const getSpy = jest.spyOn(instance, 'get');

            for (const cause of ['just text', circular]) {
                getSpy.mockReset();
                sleep.mockClear();
                getSpy.mockRejectedValue(axiosErrorWithCause(cause));
                expect(await failure(client.get(START))).toBeInstanceOf(HttpRequestError);
                expect(getSpy).toHaveBeenCalledTimes(2);
                expect(sleep).toHaveBeenCalledTimes(1);
            }
        });
    });

    describe('hook called directly', () => {
        it.each([
            'https://panini.com.br/x',
            'https://panini.com.br:443/x',
            'http://panini.com.br:80/x',
            'HTTPS://WWW.PANINI.COM.BR/x'
        ])('C3286 accepts %s', (href) => {
            const { hook } = capture();

            expect(() => hook({ href })).not.toThrow();
        });

        it('C3287 refuses when href is missing, without falling back to hostname', () => {
            const { hook } = capture();

            expect(() => hook({ hostname: 'panini.com.br' })).toThrow();
        });

        it('C3288 an unparseable href is refused and never echoed', async () => {
            const { client, hook, instance } = capture();
            const refusal = thrownBy(hook, { href: 'texto-do-href' });
            jest.spyOn(instance, 'get').mockRejectedValue(axiosErrorWithCause(refusal));

            const error = await failure(client.get(START));

            expect(error).toBeInstanceOf(RedirectNotAllowedError);
            expect((error as RedirectNotAllowedError).redirectTarget).toBe('<invalid URL>');
            expect((error as RedirectNotAllowedError).message).not.toContain('texto-do-href');
        });
    });

    describe('https to http', () => {
        it('C3311 refuses to leave https, even for an allowed host', async () => {
            const { client, hook, instance } = capture();
            const refusal = thrownBy(hook, { href: WWW }, 'https://panini.com.br/a');
            jest.spyOn(instance, 'get').mockRejectedValue(axiosErrorWithCause(refusal));

            const error = await failure(client.get('https://panini.com.br/a'));

            expect(error).toBeInstanceOf(RedirectNotAllowedError);
            expect((error as RedirectNotAllowedError).redirectTarget).toBe('http://www.panini.com.br');
            expect(sleep).not.toHaveBeenCalled();
        });

        it('C3314 on a real redirect the hook receives the URL of the current hop', async () => {
            const last = 'http://panini.com.br/c';
            proxy.routes = { [START]: { location: WWW }, [WWW]: { location: last } };
            const origins: string[] = [];
            const realCreate = axios.create.bind(axios);
            jest.spyOn(axios, 'create').mockImplementation((config) =>
                realCreate({
                    ...config,
                    beforeRedirect: (options, response, request) => {
                        origins.push(request.url);
                        config?.beforeRedirect?.(options, response, request);
                    }
                })
            );

            await build().get(START);

            expect(origins).toEqual([START, WWW]);
        });

        it('C3312 accepts http to https, https to https and http to http', () => {
            const { hook } = capture();

            expect(() => hook({ href: 'https://panini.com.br/a' }, START)).not.toThrow();
            expect(() => hook({ href: 'https://panini.com.br/a' }, 'https://www.panini.com.br/a')).not.toThrow();
            expect(() => hook({ href: WWW }, START)).not.toThrow();
        });
    });

    it.each([
        ['host', `http://${'a'.repeat(9000)}/`],
        ['protocol', `${'a'.repeat(9000)}://panini.com.br/`]
    ])('C3313 caps the size of the destination reported for a very long %s', async (_label, location) => {
        const error = await expectRefused(build(), location);

        expect(error.redirectTarget).toHaveLength(303);
        expect(error.redirectTarget.endsWith('...')).toBe(true);
        expect(error.message.length).toBeLessThan(400);
    });

    describe('allowedRedirectHosts', () => {
        it('C3289 an empty list refuses every redirect', async () => {
            await expectRefused(build({ allowedRedirectHosts: [] }), 'http://panini.com.br/other');
        });

        it('C3290 a custom list allows its own host', async () => {
            await expectFollowed(build({ allowedRedirectHosts: ['evil.test'] }), EVIL);
        });

        it('C3291 a custom list replaces the default instead of adding to it', async () => {
            await expectRefused(build({ allowedRedirectHosts: ['evil.test'] }), WWW);
        });

        it('C3292 a value that is not an array falls back to the default', async () => {
            const client = build({ allowedRedirectHosts: 'evil.test' });

            await expectRefused(client, EVIL);
            proxy.reset();
            await expectFollowed(client, WWW);
        });

        it.each([
            ['an empty string', ''],
            ['a number', 5]
        ])('C3293 a list with %s falls back to the default as a whole', async (_label, item) => {
            await expectRefused(build({ allowedRedirectHosts: ['evil.test', item] }), EVIL);
        });

        it('C3294 list items are case-insensitive', async () => {
            await expectFollowed(build({ allowedRedirectHosts: ['EVIL.Test'] }), EVIL);
        });

        it('C3295 an item with a scheme or a port never matches', async () => {
            await expectRefused(build({ allowedRedirectHosts: ['http://evil.test', 'evil.test:80'] }), EVIL);
        });

        it('C3296 updateConfig replaces the list of a live client', async () => {
            const client = build();
            client.updateConfig({ allowedRedirectHosts: ['evil.test'] });

            await expectFollowed(client, EVIL);
        });

        it('C3297 updateConfig without the option keeps the current list', async () => {
            const client = build({ allowedRedirectHosts: ['evil.test'] });
            client.updateConfig({ timeout: 5000 });

            await expectFollowed(client, EVIL);
        });

        it('C3298 updateConfig with an invalid value goes back to the default', async () => {
            const client = build({ allowedRedirectHosts: ['evil.test'] });
            const invalid: unknown = 'x';
            client.updateConfig({ allowedRedirectHosts: invalid } as HttpConfig);

            await expectRefused(client, EVIL);
        });
    });
});
