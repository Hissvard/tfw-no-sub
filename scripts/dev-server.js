import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Local preview of the repository as it is, without building: files are served straight from the working copy,
 * and the game and video paths (g/<slug>/, w/<video ID>/), which only exist in the build, get the app's index.html.
 * Never deployed: the build copies only the app files.
 * Usage: node scripts/dev-server.js [port, default 8000]
 */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.argv[2] ?? 8000);
const PAGE_PATH = /^\/[gw]\/[^/]+\/?$/;
const PAGE_BASE = '<base href="../../">';
const CHARSET = '<meta charset="utf-8">';
const TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
};

createServer(async (request, response) => {
    try {
        const path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
        if (PAGE_PATH.test(path)) {
            // Built pages sit two folders below the root, so their relative URLs need the same base as in the build.
            const html = await readFile(join(ROOT, 'index.html'), 'utf8');
            return send(response, 200, TYPES['.html'], html.replace(CHARSET, `${CHARSET}\n    ${PAGE_BASE}`));
        }
        const file = normalize(join(ROOT, path.endsWith('/') ? `${path}index.html` : path));
        if (!file.startsWith(ROOT + sep)) {
            return send(response, 403, 'text/plain', 'Forbidden');
        }
        send(response, 200, TYPES[extname(file)] ?? 'application/octet-stream', await readFile(file));
    } catch {
        send(response, 404, 'text/plain', 'Not found');
    }
}).listen(PORT, '127.0.0.1', () => console.log(`Serving ${ROOT} on http://localhost:${PORT}/`));

/** Always revalidated, so an edit shows on the next reload. */
function send(response, status, type, body) {
    response.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
    response.end(body);
}
