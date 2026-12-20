import http from 'http';
import type { AddressInfo } from 'net';
import { HttpClient, HttpRequestError } from '../../src/infrastructure/httpClient';

const PROXY_KEYS = ['HTTP_PROXY', 'http_proxy', 'HTTPS_PROXY', 'https_proxy', 'NO_PROXY', 'no_proxy'];

describe('HttpClient against a real local server (real axios)', () => {
    const savedEnv: Record<string, string | undefined> = {};
    let server: http.Server;
    let baseUrl: string;
    let received: Array<{ path: string; userAgent: string | undefined }>;
    let respond: (path: string, hit: number) => number;

    beforeAll(async () => {
        for (const key of PROXY_KEYS) {
            savedEnv[key] = process.env[key];
            delete process.env[key];
        }
        server = http.createServer((req, res) => {
            const path = req.url ?? '/';
            received.push({ path, userAgent: req.headers['user-agent'] });
            const hit = received.filter((r) => r.path === path).length;
            const status = respond(path, hit);
            res.statusCode = status;
            res.setHeader('Content-Type', 'text/html');
            if (status === 429) {
                res.setHeader('Retry-After', '1');
            }
            res.end(status === 200 ? '<html>ok</html>' : 'fail');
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
        received = [];
        respond = () => 200;
    });

    it('sends a different user-agent on two requests without explicit User-Agent', async () => {
        const client = new HttpClient({ retry: { baseDelayMs: 1 } });

        await client.get(`${baseUrl}/a`);
        await client.get(`${baseUrl}/b`);

        expect(received).toHaveLength(2);
        expect(received[0].userAgent).toEqual(expect.stringContaining('Mozilla/5.0'));
        expect(received[1].userAgent).toEqual(expect.stringContaining('Mozilla/5.0'));
        expect(received[1].userAgent).not.toBe(received[0].userAgent);
    });

    it('sends the same explicit userAgent on every request', async () => {
        const client = new HttpClient({ userAgent: 'FixedAgent/1.0', retry: { baseDelayMs: 1 } });

        await client.get(`${baseUrl}/a`);
        await client.get(`${baseUrl}/b`);
        await client.get(`${baseUrl}/c`);

        expect(received.map((r) => r.userAgent)).toEqual(['FixedAgent/1.0', 'FixedAgent/1.0', 'FixedAgent/1.0']);
    });

    it('recovers when the server answers 500 then 200', async () => {
        respond = (_path, hit) => (hit === 1 ? 500 : 200);
        const client = new HttpClient({ retry: { baseDelayMs: 10 } });

        const response = await client.get(`${baseUrl}/flaky`);

        expect(response.status).toBe(200);
        expect(response.data).toBe('<html>ok</html>');
        expect(received).toHaveLength(2);
        expect(received[1].userAgent).not.toBe(received[0].userAgent);
    });

    it('reads Retry-After from the real 429 response headers and waits that long', async () => {
        respond = (_path, hit) => (hit === 1 ? 429 : 200);
        const sleep = jest.fn().mockResolvedValue(undefined);
        const client = new HttpClient(undefined, { sleep });

        const response = await client.get(`${baseUrl}/limited`);

        expect(response.status).toBe(200);
        expect(received).toHaveLength(2);
        expect(sleep).toHaveBeenCalledTimes(1);
        expect(sleep).toHaveBeenCalledWith(1000);
    });

    it('does not retry a 404: the server receives a single request', async () => {
        respond = () => 404;
        const client = new HttpClient({ retry: { baseDelayMs: 10 } });

        await expect(client.get(`${baseUrl}/missing`)).rejects.toThrow('HTTP request failed');
        expect(received).toHaveLength(1);
    });

    it('a real 404 response -> HttpRequestError with statusCode 404 and the unchanged message format', async () => {
        respond = () => 404;
        const client = new HttpClient({ retry: { baseDelayMs: 10 } });

        const caught: unknown = await client.get(`${baseUrl}/missing`).then(
            () => undefined,
            (error: unknown) => error
        );

        expect(caught).toBeInstanceOf(HttpRequestError);
        expect((caught as HttpRequestError).statusCode).toBe(404);
        expect((caught as HttpRequestError).message).toContain('HTTP request failed: ');
        expect((caught as HttpRequestError).message).toContain('(404)');
    });
});
