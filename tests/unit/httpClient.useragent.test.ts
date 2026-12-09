import { HttpClient } from '../../src/infrastructure/httpClient';
import { HttpConfig } from '../../src/domain/product.repository';

jest.mock('axios', () => ({
    create: jest.fn(),
    isAxiosError: jest.fn(),
    isCancel: jest.fn().mockReturnValue(false)
}));

const axios = require('axios');

const CHROME_140 =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

const okResponse = { data: '<html>ok</html>', status: 200, statusText: 'OK', headers: {}, config: {} };

describe('HttpClient User-Agent rotation', () => {
    let seen: Array<string | undefined>;
    let defaults: { timeout: number; headers: Record<string, string> };
    let getMock: jest.Mock;

    const build = (config?: HttpConfig) => {
        const client = new HttpClient(config, { sleep: () => Promise.resolve() });
        defaults.headers = { ...axios.create.mock.calls[axios.create.mock.calls.length - 1][0].headers };
        return client;
    };

    beforeEach(() => {
        jest.clearAllMocks();
        seen = [];
        defaults = { timeout: 10000, headers: {} };
        getMock = jest.fn().mockImplementation(async () => {
            seen.push(defaults.headers['User-Agent']);
            return okResponse;
        });
        axios.create.mockReturnValue({ get: getMock, defaults });
        axios.isAxiosError = jest.fn().mockImplementation((e: unknown) => typeof e === 'object' && e !== null && 'message' in e);
    });

    it('rotates the User-Agent between consecutive gets, starting at Chrome 140', async () => {
        const client = build();

        await client.get('https://example.com/a');
        await client.get('https://example.com/b');

        expect(seen[0]).toBe(CHROME_140);
        expect(seen[1]).not.toBe(seen[0]);
        expect(seen[1]).toEqual(expect.any(String));
    });

    it('rotates on retry too: 500 then 200 sees two different User-Agents', async () => {
        getMock.mockReset();
        getMock
            .mockImplementationOnce(async () => {
                seen.push(defaults.headers['User-Agent']);
                throw { message: 'Request failed', response: { status: 500, headers: {} } };
            })
            .mockImplementationOnce(async () => {
                seen.push(defaults.headers['User-Agent']);
                return okResponse;
            });
        const client = build();

        await client.get('https://example.com');

        expect(seen).toHaveLength(2);
        expect(seen[1]).not.toBe(seen[0]);
    });

    it('keeps userAgent X on every attempt and call', async () => {
        const client = build({ userAgent: 'X' });

        await client.get('https://example.com/a');
        await client.get('https://example.com/b');
        await client.get('https://example.com/c');

        expect(seen).toEqual(['X', 'X', 'X']);
    });

    it('keeps a User-Agent header Y regardless of key case', async () => {
        const lower = build({ headers: { 'user-agent': 'Y' } });
        await lower.get('https://example.com/a');
        await lower.get('https://example.com/b');

        const exact = build({ headers: { 'User-Agent': 'Y' } });
        await exact.get('https://example.com/c');
        await exact.get('https://example.com/d');

        expect(seen).toEqual(['Y', 'Y', 'Y', 'Y']);
    });

    it('updateConfig with userAgent Z or header W turns rotation off', async () => {
        const client = build();
        await client.get('https://example.com/a');

        client.updateConfig({ userAgent: 'Z' });
        await client.get('https://example.com/b');
        await client.get('https://example.com/c');

        client.updateConfig({ headers: { 'User-Agent': 'W' } });
        await client.get('https://example.com/d');
        await client.get('https://example.com/e');

        expect(seen.slice(1)).toEqual(['Z', 'Z', 'W', 'W']);
    });

    it('updateConfig with a lowercase user-agent header renames it and turns rotation off, also on retry', async () => {
        const client = build();
        await client.get('https://example.com/a');

        client.updateConfig({ headers: { 'user-agent': 'W2' } });
        await client.get('https://example.com/b');
        await client.get('https://example.com/c');

        getMock.mockReset();
        getMock
            .mockImplementationOnce(async () => {
                seen.push(defaults.headers['User-Agent']);
                throw { message: 'Request failed', response: { status: 500, headers: {} } };
            })
            .mockImplementationOnce(async () => {
                seen.push(defaults.headers['User-Agent']);
                return okResponse;
            });
        await client.get('https://example.com/d');

        expect(seen.slice(1)).toEqual(['W2', 'W2', 'W2', 'W2']);
        expect(Object.keys(defaults.headers)).not.toContain('user-agent');
    });

    it('wraps the round-robin pool back to the first entry without gaps', async () => {
        const client = build();

        for (let i = 0; i < 40; i++) {
            await client.get('https://example.com');
        }

        expect(seen.every((ua) => typeof ua === 'string' && ua.length > 0)).toBe(true);
        const poolSize = seen.indexOf(seen[0], 1);
        expect(poolSize).toBeGreaterThan(1);
        expect(seen[poolSize]).toBe(CHROME_140);
        expect(seen.slice(poolSize, poolSize * 2)).toEqual(seen.slice(0, poolSize));
    });
});
