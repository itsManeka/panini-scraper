import { HttpClient, HttpRequestError } from '../../src/infrastructure/httpClient';
import { HttpConfig } from '../../src/domain/product.repository';

jest.mock('axios', () => ({
    create: jest.fn(),
    isAxiosError: jest.fn(),
    isCancel: jest.fn()
}));

const axios = require('axios');

const okResponse = { data: '<html>ok</html>', status: 200, statusText: 'OK', headers: {}, config: {} };

const axiosFailure = (status?: number, headers?: Record<string, string>) => ({
    message: 'Request failed',
    ...(status === undefined ? {} : { response: { status, headers: headers ?? {} } })
});

describe('HttpClient retry', () => {
    let getMock: jest.Mock;
    let sleep: jest.Mock;

    const build = (config?: HttpConfig) => new HttpClient(config, { sleep });

    beforeEach(() => {
        jest.clearAllMocks();
        getMock = jest.fn();
        sleep = jest.fn().mockResolvedValue(undefined);
        axios.create.mockReturnValue({ get: getMock, defaults: { timeout: 10000, headers: {} } });
        axios.isAxiosError = jest.fn().mockImplementation((e: unknown) => typeof e === 'object' && e !== null && 'message' in e);
        axios.isCancel = jest.fn().mockReturnValue(false);
    });

    it('does not retry a cancelled request: a single attempt, no sleep', async () => {
        const cancelled = { message: 'canceled', __CANCEL__: true };
        axios.isCancel = jest.fn().mockImplementation((e: unknown) => e === cancelled);
        getMock.mockRejectedValue(cancelled);

        await expect(build().get('https://example.com')).rejects.toThrow('HTTP request failed: canceled (unknown)');
        expect(getMock).toHaveBeenCalledTimes(1);
        expect(sleep).not.toHaveBeenCalled();
    });

    it('honors Retry-After on 503 but ignores it on 500', async () => {
        getMock.mockRejectedValueOnce(axiosFailure(503, { 'retry-after': '2' })).mockResolvedValueOnce(okResponse);
        await build().get('https://example.com');
        expect(sleep).toHaveBeenCalledWith(2000);

        sleep.mockClear();
        getMock.mockReset();
        getMock.mockRejectedValueOnce(axiosFailure(500, { 'retry-after': '2' })).mockResolvedValueOnce(okResponse);
        await build().get('https://example.com');
        expect(sleep).toHaveBeenCalledWith(500);
    });

    describe('retry config sanitization', () => {
        const callsFor = async (retry: HttpConfig['retry']) => {
            getMock.mockReset();
            getMock.mockRejectedValue(axiosFailure(500));
            await expect(build({ retry }).get('https://example.com')).rejects.toThrow('(500)');
            return getMock.mock.calls.length;
        };

        it('maxRetries NaN, Infinity, negative or a string fall back to the default 3 retries', async () => {
            expect(await callsFor({ maxRetries: NaN })).toBe(4);
            expect(await callsFor({ maxRetries: Infinity })).toBe(4);
            expect(await callsFor({ maxRetries: -1 })).toBe(4);
            // a string coming from a JSON config file ("1" would give 2 calls if accepted): JSON.parse returns any, so no cast is needed
            expect(await callsFor(JSON.parse('{"maxRetries":"1"}'))).toBe(4);
        });

        it('maxRetries is capped at 10 retries and floored when fractional', async () => {
            expect(await callsFor({ maxRetries: 1e9 })).toBe(11);
            expect(await callsFor({ maxRetries: 2.7 })).toBe(3);
        });

        it('baseDelayMs NaN or negative falls back to 500', async () => {
            getMock.mockRejectedValueOnce(axiosFailure(500)).mockResolvedValueOnce(okResponse);
            await build({ retry: { baseDelayMs: NaN } }).get('https://example.com');
            expect(sleep).toHaveBeenLastCalledWith(500);

            sleep.mockClear();
            getMock.mockReset();
            getMock.mockRejectedValueOnce(axiosFailure(500)).mockResolvedValueOnce(okResponse);
            await build({ retry: { baseDelayMs: -5 } }).get('https://example.com');
            expect(sleep).toHaveBeenLastCalledWith(500);
        });

        it('maxDelayMs NaN or negative falls back to the 8000 cap', async () => {
            getMock.mockRejectedValueOnce(axiosFailure(429, { 'retry-after': '9999' })).mockResolvedValueOnce(okResponse);
            await build({ retry: { maxDelayMs: NaN } }).get('https://example.com');
            expect(sleep).toHaveBeenLastCalledWith(8000);

            sleep.mockClear();
            getMock.mockReset();
            getMock.mockRejectedValueOnce(axiosFailure(429, { 'retry-after': '9999' })).mockResolvedValueOnce(okResponse);
            await build({ retry: { maxDelayMs: -1 } }).get('https://example.com');
            expect(sleep).toHaveBeenLastCalledWith(8000);
        });
    });

    it('recovers after 500,500,200 backing off 500 then 1000', async () => {
        getMock
            .mockRejectedValueOnce(axiosFailure(500))
            .mockRejectedValueOnce(axiosFailure(500))
            .mockResolvedValueOnce(okResponse);

        const result = await build().get('https://example.com');

        expect(result).toEqual(okResponse);
        expect(getMock).toHaveBeenCalledTimes(3);
        expect(sleep).toHaveBeenCalledTimes(2);
        expect(sleep).toHaveBeenNthCalledWith(1, 500);
        expect(sleep).toHaveBeenNthCalledWith(2, 1000);
    });

    it('rejects with the last error after maxRetries+1 attempts on persistent 503', async () => {
        getMock.mockRejectedValue(axiosFailure(503));

        await expect(build().get('https://example.com')).rejects.toThrow('HTTP request failed: Request failed (503)');
        expect(getMock).toHaveBeenCalledTimes(4);
    });

    it('does not retry 404 nor non-axios errors', async () => {
        getMock.mockRejectedValueOnce(axiosFailure(404));
        await expect(build().get('https://example.com')).rejects.toThrow('HTTP request failed: Request failed (404)');
        expect(getMock).toHaveBeenCalledTimes(1);
        expect(sleep).not.toHaveBeenCalled();

        getMock.mockClear();
        axios.isAxiosError = jest.fn().mockReturnValue(false);
        getMock.mockRejectedValueOnce(new Error('boom'));
        await expect(build().get('https://example.com')).rejects.toThrow('boom');
        expect(getMock).toHaveBeenCalledTimes(1);
    });

    it('retries a 403 with the next User-Agent: 403 then 200 resolves 200 and the second attempt sends another User-Agent', async () => {
        const attempts: unknown[] = [];
        const instance = { get: jest.fn(), defaults: { timeout: 10000, headers: {} as Record<string, unknown> } };
        axios.create.mockReturnValue(instance);
        instance.get
            .mockImplementationOnce(async () => {
                attempts.push(instance.defaults.headers['User-Agent']);
                throw axiosFailure(403);
            })
            .mockImplementationOnce(async () => {
                attempts.push(instance.defaults.headers['User-Agent']);
                return okResponse;
            });

        await expect(build().get('https://example.com')).resolves.toEqual(okResponse);
        expect(attempts).toHaveLength(2);
        expect(attempts[1]).not.toBe(attempts[0]);
        expect(sleep).toHaveBeenCalledTimes(1);
    });

    it('retries a 403 also with a fixed User-Agent (rotation off): the same User-Agent is sent again', async () => {
        getMock.mockRejectedValueOnce(axiosFailure(403)).mockResolvedValueOnce(okResponse);

        await expect(build({ userAgent: 'X' }).get('https://example.com')).resolves.toEqual(okResponse);
        expect(getMock).toHaveBeenCalledTimes(2);
    });

    it('rejects with the 403 error after maxRetries+1 attempts when every attempt is a 403', async () => {
        getMock.mockRejectedValue(axiosFailure(403));

        await expect(build().get('https://example.com')).rejects.toThrow('HTTP request failed: Request failed (403)');
        expect(getMock).toHaveBeenCalledTimes(4);
        expect(sleep).toHaveBeenCalledTimes(3);
    });

    it('does not retry 404 (regression: 403 is retried, 404 stays single attempt)', async () => {
        getMock.mockRejectedValue(axiosFailure(404));

        await expect(build().get('https://example.com')).rejects.toThrow('HTTP request failed: Request failed (404)');
        expect(getMock).toHaveBeenCalledTimes(1);
        expect(sleep).not.toHaveBeenCalled();
    });

    it('retries axios errors without response and reports unknown when persistent', async () => {
        getMock.mockRejectedValueOnce(axiosFailure()).mockResolvedValueOnce(okResponse);
        await expect(build().get('https://example.com')).resolves.toEqual(okResponse);
        expect(getMock).toHaveBeenCalledTimes(2);

        getMock.mockReset();
        getMock.mockRejectedValue(axiosFailure());
        await expect(build().get('https://example.com')).rejects.toThrow('HTTP request failed: Request failed (unknown)');
        expect(getMock).toHaveBeenCalledTimes(4);
    });

    it('honors Retry-After on 429 and caps it at maxDelayMs', async () => {
        getMock.mockRejectedValueOnce(axiosFailure(429, { 'retry-after': '2' })).mockResolvedValueOnce(okResponse);
        await build().get('https://example.com');
        expect(sleep).toHaveBeenCalledWith(2000);

        sleep.mockClear();
        getMock.mockReset();
        getMock.mockRejectedValueOnce(axiosFailure(429, { 'retry-after': '9999' })).mockResolvedValueOnce(okResponse);
        await build().get('https://example.com');
        expect(sleep).toHaveBeenCalledWith(8000);
    });

    describe('Retry-After as HTTP date', () => {
        const NOW = 1_800_000_000_000;

        beforeEach(() => {
            jest.spyOn(Date, 'now').mockReturnValue(NOW);
        });

        afterEach(() => {
            jest.restoreAllMocks();
        });

        const sleepFor = async (retryAfter: string) => {
            getMock.mockRejectedValueOnce(axiosFailure(429, { 'retry-after': retryAfter })).mockResolvedValueOnce(okResponse);
            await build().get('https://example.com');
            return sleep.mock.calls[0][0] as number;
        };

        it('uses the difference to a future date, capped at maxDelayMs', async () => {
            expect(await sleepFor(new Date(NOW + 3000).toUTCString())).toBe(3000);

            sleep.mockClear();
            getMock.mockReset();
            expect(await sleepFor(new Date(NOW + 60000).toUTCString())).toBe(8000);
        });

        it('falls back to the calculated backoff for a past date or an invalid value, never NaN', async () => {
            expect(await sleepFor(new Date(NOW - 5000).toUTCString())).toBe(500);

            sleep.mockClear();
            getMock.mockReset();
            const invalid = await sleepFor('abc');
            expect(Number.isNaN(invalid)).toBe(false);
            expect(invalid).toBe(500);
        });
    });

    it('really waits with the default sleep: get resolves only after advancing 500 ms', async () => {
        jest.useFakeTimers();
        try {
            getMock.mockRejectedValueOnce(axiosFailure(500)).mockResolvedValueOnce(okResponse);
            let resolved = false;
            const pending = new HttpClient().get('https://example.com').then((r) => {
                resolved = true;
                return r;
            });

            await jest.advanceTimersByTimeAsync(499);
            expect(resolved).toBe(false);

            await jest.advanceTimersByTimeAsync(1);
            await expect(pending).resolves.toEqual(okResponse);
            expect(resolved).toBe(true);
        } finally {
            jest.useRealTimers();
        }
    });

    it('does a single attempt when maxRetries is 0', async () => {
        getMock.mockRejectedValue(axiosFailure(500));

        await expect(build({ retry: { maxRetries: 0 } }).get('https://example.com')).rejects.toThrow(
            'HTTP request failed: Request failed (500)'
        );
        expect(getMock).toHaveBeenCalledTimes(1);
        expect(sleep).not.toHaveBeenCalled();
    });

    it('keeps get called with the url only and axios.create without retry keys', async () => {
        getMock.mockResolvedValue(okResponse);

        await build({ retry: { maxRetries: 1 } }).get('https://example.com');

        expect(getMock).toHaveBeenCalledWith('https://example.com');
        const createArg = axios.create.mock.calls[0][0];
        expect(Object.keys(createArg).sort()).toEqual(['beforeRedirect', 'headers', 'maxContentLength', 'timeout']);
    });

    it('caps the exponential delay at maxDelayMs', async () => {
        getMock.mockRejectedValue(axiosFailure(500));

        await expect(
            build({ retry: { maxRetries: 3, baseDelayMs: 500, maxDelayMs: 1200 } }).get('https://example.com')
        ).rejects.toThrow('(500)');

        expect(sleep.mock.calls.map((c) => c[0])).toEqual([500, 1000, 1200]);
    });

    describe('statusCode of the thrown error', () => {
        const failure = async (client: HttpClient): Promise<HttpRequestError> => {
            const caught: unknown = await client.get('https://example.com').then(
                () => undefined,
                (error: unknown) => error
            );
            expect(caught).toBeInstanceOf(HttpRequestError);
            return caught as HttpRequestError;
        };

        it('403 after the retries are exhausted -> statusCode 403', async () => {
            getMock.mockRejectedValue(axiosFailure(403));

            const error = await failure(build());

            expect(error.statusCode).toBe(403);
            expect(error.message).toBe('HTTP request failed: Request failed (403)');
            expect(getMock).toHaveBeenCalledTimes(4);
        });

        it('429 after the retries are exhausted -> statusCode 429', async () => {
            getMock.mockRejectedValue(axiosFailure(429));

            const error = await failure(build());

            expect(error.statusCode).toBe(429);
            expect(getMock).toHaveBeenCalledTimes(4);
        });

        it('503 after the retries are exhausted -> statusCode 503', async () => {
            getMock.mockRejectedValue(axiosFailure(503));

            const error = await failure(build());

            expect(error.statusCode).toBe(503);
            expect(getMock).toHaveBeenCalledTimes(4);
        });

        it('404 mocked axios response -> statusCode 404 in a single attempt', async () => {
            getMock.mockRejectedValue(axiosFailure(404));

            const error = await failure(build());

            expect(error.statusCode).toBe(404);
            expect(error.message).toContain('(404)');
            expect(getMock).toHaveBeenCalledTimes(1);
        });

        it('error without response (network, cancelled, maxContentLength) -> statusCode undefined and message ends in (unknown)', async () => {
            const cancelled = { message: 'canceled', __CANCEL__: true };
            axios.isCancel = jest.fn().mockImplementation((e: unknown) => e === cancelled);
            const exceeded = { message: 'maxContentLength size of 10 exceeded', code: 'ERR_BAD_RESPONSE' };
            const cases = [axiosFailure(undefined), cancelled, exceeded];

            for (const rejection of cases) {
                getMock.mockReset();
                getMock.mockRejectedValue(rejection);

                const error = await failure(build());

                expect(error.statusCode).toBeUndefined();
                expect(error.message.endsWith('(unknown)')).toBe(true);
            }
        });
    });
});
