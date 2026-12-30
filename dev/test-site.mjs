// A fresh, installed copy of dist/ in a temporary folder, for the tests.
import {cpSync, mkdtempSync, readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {startPhp} from './php-server.mjs'

export const PASSWORD = 'plum jam 2026'

export async function testSite(port) {
    const dir = mkdtempSync(join(tmpdir(), 'kompotto-'))
    cpSync('dist', dir, {recursive: true})
    const server = await startPhp({dir, port})
    return {dir, server, base: `http://127.0.0.1:${port}`}
}

export const setupCode = (dir) =>
    readFileSync(join(dir, 'setup-code.php'), 'utf8').match(/code: (\w+)/)[1]

export async function install({dir, base}) {
    await fetch(`${base}/install.php`)
    const answer = await fetch(`${base}/install.php`, {
        method: 'POST',
        body: new URLSearchParams({
            code: setupCode(dir),
            password: PASSWORD,
            again: PASSWORD,
        }),
    })
    return (await answer.text()).match(/kf_[a-f0-9]{48}/)?.[0]
}

export const samplePosts = (count, name = 'post') =>
    Array.from({length: count}, (_, i) => ({
        url: `https://example.com/${name}/${i + 1}`,
        title: `${name} number ${i + 1}`,
        summary: 'A small project somebody made at home.',
        topic: ['Old cars', 'Garden', 'Electronics'][i % 3],
        subjects: ['test'],
        author: 'Someone',
        published: '2026',
    }))
