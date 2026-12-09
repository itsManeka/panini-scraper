import { HttpClient } from '../../src/infrastructure/httpClient';
import { HttpConfig } from '../../src/domain/product.repository';

jest.mock('axios', () => ({
    create: jest.fn(),
    isAxiosError: jest.fn()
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
        expect(Object.keys(createArg).sort()).toEqual(['headers', 'timeout']);
    });

    it('caps the exponential delay at maxDelayMs', async () => {
        getMock.mockRejectedValue(axiosFailure(500));

        await expect(
            build({ retry: { maxRetries: 3, baseDelayMs: 500, maxDelayMs: 1200 } }).get('https://example.com')
        ).rejects.toThrow('(500)');

        expect(sleep.mock.calls.map((c) => c[0])).toEqual([500, 1000, 1200]);
    });
});
