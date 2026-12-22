import http from 'http';
import type { AddressInfo } from 'net';
import type { HttpConfig } from '../../src/domain/product.repository';

const PROXY_KEYS = ['HTTP_PROXY', 'http_proxy', 'HTTPS_PROXY', 'https_proxy', 'NO_PROXY', 'no_proxy'];

/** Answer for one requested URL: a redirect (`location`) or a 200 with `body`. */
export interface ProxyRoute {
    status?: number;
    location?: string;
    body?: string;
}

/** Removes the proxy variables of the environment; the returned function restores them. */
export function clearProxyEnv(): () => void {
    const saved = PROXY_KEYS.map((key): [string, string | undefined] => [key, process.env[key]]);
    PROXY_KEYS.forEach((key) => delete process.env[key]);
    return () => {
        for (const [key, value] of saved) {
            if (value !== undefined) {
                process.env[key] = value;
            }
        }
    };
}

export async function listen(server: http.Server): Promise<number> {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    return (server.address() as AddressInfo).port;
}

export async function close(server: http.Server): Promise<void> {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
}

/**
 * Local HTTP proxy: every non-loopback URL a test asks for ends here, so nothing leaves the machine, even
 * when the code under test follows a redirect it should refuse. `log` has the URL of each request and
 * `CONNECT <host:port>` for each tunnel, which is always answered with 502
 * (a tunnel dropped without an answer leaves axios waiting).
 */
export class LocalProxy {
    readonly log: string[] = [];
    routes: Record<string, ProxyRoute> = {};
    private port = 0;
    private readonly server = http.createServer((req, res) => {
        const url = req.url ?? '';
        this.log.push(url);
        const route = this.routes[url] ?? { body: 'default body' };
        if (route.location !== undefined) {
            res.writeHead(route.status ?? 302, { Location: route.location });
            res.end();
            return;
        }
        res.writeHead(route.status ?? 200, { 'Content-Type': 'text/html' });
        res.end(route.body);
    });

    async start(): Promise<void> {
        this.server.on('connect', (req, socket) => {
            this.log.push(`CONNECT ${req.url}`);
            socket.end('HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\nConnection: close\r\n\r\n');
        });
        this.port = await listen(this.server);
    }

    stop(): Promise<void> {
        return close(this.server);
    }

    reset(): void {
        this.log.length = 0;
        this.routes = {};
    }

    get config(): Required<Pick<HttpConfig, 'proxy'>> {
        return { proxy: { host: '127.0.0.1', port: this.port } };
    }
}
