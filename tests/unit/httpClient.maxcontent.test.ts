import http from 'http';
import { gzipSync } from 'zlib';
import type { AddressInfo } from 'net';
import axios from 'axios';
import type { HttpConfig } from '../../src/domain/product.repository';
import { HttpClient } from '../../src/infrastructure/httpClient';

const PROXY_KEYS = ['HTTP_PROXY', 'http_proxy', 'HTTPS_PROXY', 'https_proxy', 'NO_PROXY', 'no_proxy'];
const DEFAULT_CAP = 5 * 1024 * 1024;

type Behavior = 'plain' | 'gzip' | 'drop' | 'hang';

describe('HttpClient response size cap against a real local server (real axios)', () => {
    const savedEnv: Record<string, string | undefined> = {};
    let server: http.Server;
    let baseUrl: string;
    let hits: number;
    let behavior: Behavior;
    let bodySize: number;

    beforeAll(async () => {
        for (const key of PROXY_KEYS) {
            savedEnv[key] = process.env[key];
            delete process.env[key];
        }
        server = http.createServer((req, res) => {
            hits += 1;
            if (behavior === 'drop') {
                req.socket.destroy();
                return;
            }
            if (behavior === 'hang') {
                return;
            }
            const body = 'a'.repeat(bodySize);
            res.statusCode = 200;
            res.setHeader('Content-Type', 'text/html');
            if (behavior === 'gzip') {
                res.setHeader('Content-Encoding', 'gzip');
                res.end(gzipSync(body));
                return;
            }
            res.end(body);
        });
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    });

    afterAll(async () => {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
        for (const key of PROXY_KEYS) {
            if (savedEnv[key] === undefined) {
                delete process.env[key];
            } else {
                process.env[key] = savedEnv[key];
            }
        }
    });

    beforeEach(() => {
        hits = 0;
        behavior = 'plain';
        bodySize = 10;
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it('rejects a body over a small custom cap with a single request and no sleep', async () => {
        bodySize = 20 * 1024;
        const sleep = jest.fn().mockResolvedValue(undefined);
        const client = new HttpClient({ maxContentLength: 1024 }, { sleep });

        await expect(client.get(`${baseUrl}/big`)).rejects.toThrow('HTTP request failed');
        expect(hits).toBe(1);
        expect(sleep).not.toHaveBeenCalled();
    });

    it('rejects a gzip response whose decompressed size exceeds the cap, with a single request', async () => {
        behavior = 'gzip';
        bodySize = 2 * 1024 * 1024;
        const sleep = jest.fn().mockResolvedValue(undefined);
        const client = new HttpClient({ maxContentLength: 1024 * 1024 }, { sleep });

        await expect(client.get(`${baseUrl}/gz`)).rejects.toThrow('HTTP request failed');
        expect(hits).toBe(1);
        expect(sleep).not.toHaveBeenCalled();
    });

    it('still retries a dropped connection maxRetries + 1 times', async () => {
        behavior = 'drop';
        const sleep = jest.fn().mockResolvedValue(undefined);
        const client = new HttpClient({ retry: { maxRetries: 2 } }, { sleep });

        await expect(client.get(`${baseUrl}/drop`)).rejects.toThrow('HTTP request failed');
        expect(hits).toBe(3);
        expect(sleep).toHaveBeenCalledTimes(2);
    });

    it('still retries a timeout maxRetries + 1 times', async () => {
        behavior = 'hang';
        const sleep = jest.fn().mockResolvedValue(undefined);
        const client = new HttpClient({ timeout: 100, retry: { maxRetries: 1 } }, { sleep });

        await expect(client.get(`${baseUrl}/hang`)).rejects.toThrow('HTTP request failed');
        expect(hits).toBe(2);
        expect(sleep).toHaveBeenCalledTimes(1);
    });

    it('passes a 300 KB body with the default cap', async () => {
        bodySize = 300 * 1024;
        const client = new HttpClient();

        const response = await client.get(`${baseUrl}/page`);

        expect(response.data).toHaveLength(300 * 1024);
        expect(hits).toBe(1);
    });

    it('rejects a body just over 5 MB with the default cap, with a single request', async () => {
        bodySize = DEFAULT_CAP + 1024;
        const sleep = jest.fn().mockResolvedValue(undefined);
        const client = new HttpClient(undefined, { sleep });

        await expect(client.get(`${baseUrl}/huge`)).rejects.toThrow('HTTP request failed');
        expect(hits).toBe(1);
        expect(sleep).not.toHaveBeenCalled();
    });

    it('respects a custom maxContentLength: below passes, above rejects', async () => {
        const client = new HttpClient({ maxContentLength: 2048 });

        bodySize = 2000;
        const ok = await client.get(`${baseUrl}/below`);
        expect(ok.data).toHaveLength(2000);

        bodySize = 3000;
        await expect(client.get(`${baseUrl}/above`)).rejects.toThrow('HTTP request failed');
    });

    it.each([
        ['NaN', NaN],
        ['Infinity', Infinity],
        ['zero', 0],
        ['negative', -5],
        ['non-numeric', '1024']
    ])('falls back to the finite default when maxContentLength is %s', (_label, value: unknown) => {
        const createSpy = jest.spyOn(axios, 'create');

        new HttpClient({ maxContentLength: value } as HttpConfig);

        expect(createSpy).toHaveBeenCalledWith(expect.objectContaining({ maxContentLength: DEFAULT_CAP }));
    });

    it('updateConfig applies the same sanitization to maxContentLength', async () => {
        const client = new HttpClient();
        client.updateConfig({ maxContentLength: 1024 });

        bodySize = 5000;
        await expect(client.get(`${baseUrl}/upd`)).rejects.toThrow('HTTP request failed');
        expect(hits).toBe(1);

        client.updateConfig({ maxContentLength: NaN });
        const response = await client.get(`${baseUrl}/upd2`);
        expect(response.data).toHaveLength(5000);
    });
});
