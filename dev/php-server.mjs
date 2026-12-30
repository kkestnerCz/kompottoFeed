// Runs the PHP part on this computer without installing PHP.
// npm run php -> copies dist/ into local/site/ and serves it on :8099.
// Your password, posts and likes in local/site/ survive the copy.
import {createServer} from 'node:http'
import {cpSync, mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {PHP, PHPRequestHandler} from '@php-wasm/universal'
import {createNodeFsMountHandler, loadNodeRuntime} from '@php-wasm/node'

const TYPES = {
    html: 'text/html; charset=utf-8',
    js: 'text/javascript',
    css: 'text/css',
    json: 'application/json',
    svg: 'image/svg+xml',
    png: 'image/png',
    webmanifest: 'application/manifest+json',
}

export async function startPhp({dir, port, version = '8.3'}) {
    let processId = 0
    const handler = new PHPRequestHandler({
        documentRoot: '/www',
        absoluteUrl: `http://localhost:${port}`,
        maxPhpInstances: 4,
        cookieStore: false,
        phpFactory: async () => {
            const php = new PHP(
                await loadNodeRuntime(version, {
                    emscriptenOptions: {processId: ++processId},
                }),
            )
            php.mkdir('/www')
            await php.mount('/www', createNodeFsMountHandler(dir))
            return php
        },
    })
    const server = createServer(async (req, res) => {
        try {
            const path = new URL(req.url, 'http://localhost').pathname
            // The same rules as .htaccess, which only Apache reads.
            if (/\/(\.|data-)/.test(path)) return res.writeHead(403).end()
            const chunks = []
            for await (const chunk of req) chunks.push(chunk)
            const url = req.url.replace(
                /\/(\?|$)/,
                path === '/' ? '/index.html$1' : '/index.php$1',
            )
            const answer = await handler.request({
                url,
                method: req.method,
                headers: req.headers,
                body: chunks.length
                    ? new Uint8Array(Buffer.concat(chunks))
                    : undefined,
            })
            const headers = {...answer.headers}
            delete headers['x-powered-by']
            const type =
                TYPES[
                    new URL(url, 'http://localhost').pathname.split('.').pop()
                ]
            if (type) headers['content-type'] = type
            res.writeHead(answer.httpStatusCode, headers).end(answer.bytes)
        } catch (error) {
            console.error(error)
            res.writeHead(500).end()
        }
    })
    await new Promise((done) => server.listen(port, '127.0.0.1', done))
    return server
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const dir = resolve('local/site')
    mkdirSync(dir, {recursive: true})
    cpSync('dist', dir, {recursive: true})
    await startPhp({dir, port: 8099})
    console.log(
        'Kompotto Feed: http://localhost:8099/   (first time: /install.php)',
    )
}
