// Checks the PHP part over HTTP: node dev/test-api.mjs (after a build)
import assert from 'node:assert/strict'
import {
    existsSync,
    readFileSync,
    readdirSync,
    renameSync,
    writeFileSync,
} from 'node:fs'
import {join} from 'node:path'
import {
    PASSWORD,
    install,
    samplePosts,
    setupCode,
    testSite,
} from './test-site.mjs'

const site = await testSite(8101)
const {base, dir} = site
let cookie = ''
let checks = 0
const ok = (name, work) =>
    Promise.resolve(work()).then(() => (checks++, console.log('ok  ', name)))
const call = async (action, body, headers = {'X-Kompotto': '1', cookie}) => {
    const r = await fetch(
        `${base}/api/index.php?do=${action}`,
        body
            ? {method: 'POST', headers, body: JSON.stringify(body)}
            : {headers},
    )
    const set = r.headers.get('set-cookie')
    if (set) cookie = set.split(';')[0]
    return {
        status: r.status,
        headers: r.headers,
        set,
        data: await r.json().catch(() => null),
    }
}

await ok('nothing works before the setup', async () => {
    assert.equal((await call('status')).data.installed, false)
    assert.equal((await call('feed')).status, 503)
})
await ok('a wrong setup code is refused and replaced', async () => {
    await fetch(`${base}/install.php`)
    const before = setupCode(dir)
    const page = await (
        await fetch(`${base}/install.php`, {
            method: 'POST',
            body: new URLSearchParams({
                code: 'AAAAAAAAAA',
                password: PASSWORD,
                again: PASSWORD,
            }),
        })
    ).text()
    assert.match(page, /code is wrong/)
    await fetch(`${base}/install.php`)
    assert.notEqual(setupCode(dir), before)
    assert.ok(!existsSync(join(dir, 'config.php')))
    assert.ok(
        !(await (await fetch(`${base}/setup-code.php`)).text()).includes(
            'code',
        ),
    )
})
let key
await ok('setup works once and only once', async () => {
    key = await install(site)
    assert.ok(key)
    assert.equal((await fetch(`${base}/install.php`)).status, 403)
    assert.ok(!existsSync(join(dir, 'setup-code.php')))
    assert.ok(!readFileSync(join(dir, 'config.php'), 'utf8').includes(key))
    assert.equal(await (await fetch(`${base}/config.php`)).text(), '')
    assert.equal(await (await fetch(`${base}/api/setup.php`)).text(), '')
})
const ai = {'X-Kompotto-Key': key}
await ok('without a login everything is closed', async () => {
    for (const action of [
        'feed',
        'settings',
        'feedback',
        'photo&id=00000000000000',
    ])
        assert.equal((await call(action)).status, 401, action)
    for (const action of [
        'mark',
        'save',
        'import',
        'settings',
        'look',
        'newkey',
        'password',
    ])
        assert.equal((await call(action, {})).status, 401, action)
    assert.equal((await call('status')).data.look, undefined)
})
await ok('the AI key opens only feedback and import', async () => {
    assert.equal((await call('feedback', null, ai)).status, 200)
    assert.equal(
        (await call('feedback', null, {Authorization: `Bearer ${key}`})).status,
        200,
    )
    assert.equal(
        (await call('feedback', null, {'X-Kompotto-Key': key + 'x'})).status,
        401,
    )
    for (const action of ['mark', 'settings', 'look', 'newkey', 'password'])
        assert.equal((await call(action, {}, ai)).status, 403, action)
    assert.equal((await call('feed', null, ai)).status, 401)
    assert.equal(
        (await call('mark', {}, {...ai, 'X-Kompotto': '1'})).status,
        401,
    )
})
await ok('login needs the right password', async () => {
    assert.equal((await call('login', {password: 'wrong'})).status, 401)
    const good = await call('login', {password: PASSWORD})
    assert.equal(good.status, 200)
    assert.match(good.set, /HttpOnly/i)
    assert.match(good.set, /SameSite=Lax/i)
    assert.match(good.headers.get('cache-control'), /no-store/)
})
await ok('other websites cannot act for the user', async () =>
    assert.equal((await call('mark', {}, {cookie})).status, 403),
)
await ok(
    'posts are cleaned, and duplicates and bad links left out',
    async () => {
        const r = (
            await call(
                'import',
                {
                    posts: [
                        ...samplePosts(35),
                        {
                            url: 'https://www.example.com/post/1/?utm_source=x#top',
                            title: 'Same again',
                            topic: 'Garden',
                        },
                        {
                            url: 'javascript:alert(1)',
                            title: 'Bad',
                            topic: 'Garden',
                        },
                        {
                            url: 'https://example.com/tags',
                            title: '<b>Bold</b> &amp; <script>x</script>brave',
                            topic: 'Garden',
                            photo: 'file:///etc/passwd',
                        },
                        {
                            url: 'https://example.com/no-topic',
                            title: 'No topic',
                        },
                    ],
                    sites: [
                        {url: 'https://example.com', status: 'works'},
                        {url: 'https://x.example', status: 'nonsense'},
                    ],
                },
                ai,
            )
        ).data
        assert.deepEqual(
            [r.added, r.duplicates.length, r.rejected.length],
            [36, 1, 2],
        )
    },
)
const ID = 'Ab_-1234567'
const song = (id) => ({
    kind: 'music',
    url: `https://www.youtube.com/watch?v=${id}`,
    title: 'Warm Tape',
    author: 'The Example Tones',
})
const dataFolder = () =>
    join(
        dir,
        readdirSync(dir).find((f) => f.startsWith('data-')),
    )
// Posts carry whole seconds, so the next batch has to wait for a new one.
const nextSecond = () => new Promise((done) => setTimeout(done, 1100))
let posts
await ok('the feed shows them', async () => {
    const r = (await call('feed')).data
    posts = r.posts
    assert.equal(posts.length, 36)
    assert.equal(r.next, null)
    const tags = posts.find((p) => p.url.endsWith('/tags'))
    assert.equal(tags.title, 'Bold & xbrave')
    assert.equal(tags.photo, '')
    assert.deepEqual([...r.topics].sort(), [
        'Electronics',
        'Garden',
        'Old cars',
    ])
})
await ok('older days come page by page, also up to a chosen day', async () => {
    const folder = dataFolder()
    const today = readdirSync(join(folder, 'posts'))[0]
    const shown = JSON.parse(readFileSync(join(folder, 'shown.json')))
    for (const id in shown) shown[id] = '2026-01-01'
    writeFileSync(join(folder, 'shown.json'), JSON.stringify(shown))
    renameSync(
        join(folder, 'posts', today),
        join(folder, 'posts', '2026-01-01.json'),
    )
    await nextSecond()
    await call('import', {posts: samplePosts(31, 'new')}, ai)
    const first = (await call('feed')).data
    assert.equal(first.posts.length, 31)
    assert.ok(first.next)
    const second = (await call(`feed&before=${first.next}`)).data
    assert.deepEqual([second.posts.length, second.next], [36, null])
    assert.equal((await call('feed&through=2026-01-01')).data.posts.length, 67)
    assert.equal((await call('feed&topic=Garden')).data.posts.length, 10 + 13)
})
await ok('likes, stars, reasons and notes are kept', async () => {
    const [a, b] = posts
    await call('mark', {
        id: a.id,
        verdict: 'like',
        stars: 9,
        reasons: ['topic'],
        note: 'Same, but <Ford Capri>\nplease',
    })
    await call('mark', {
        id: b.id,
        verdict: 'dislike',
        stars: 4,
        reasons: ['boring'],
    })
    const seen = (await call('feed&through=2026-01-01')).data.posts
    const mark = seen.find((p) => p.id === a.id).mark
    assert.deepEqual(
        [mark.stars, mark.reasons, mark.note],
        [5, ['topic'], 'Same, but <Ford Capri>\nplease'],
    )
    assert.equal(seen.find((p) => p.id === b.id).mark.stars, 0)
    assert.equal(
        (await call('feed&view=unrated&through=2026-01-01')).data.posts.length,
        65,
    )
    assert.equal(
        (await call('mark', {id: 'nope', verdict: 'like'})).status,
        404,
    )
    const f = (await call('feedback', null, ai)).data
    assert.deepEqual(
        [f.likes.length, f.dislikes.length, f.alreadyShown.length],
        [1, 1, 67],
    )
    assert.equal(f.siteReports['https://example.com'].status, 'works')
    await call('mark', {id: b.id, verdict: ''})
    assert.equal((await call('feedback')).data.dislikes.length, 0)
})
await ok('saves, bottom hits and time away are kept', async () => {
    await call('save', {id: posts[2].id, saved: true})
    assert.equal((await call('feed&view=saved')).data.posts[0].id, posts[2].id)
    await call('event', {type: 'bottom', seen: 67, view: 'feed'})
    await call('event', {type: 'back', id: posts[0].id, seconds: 90})
    const f = (await call('feedback')).data
    assert.equal(f.activity.bottom[0].postsSeen, 67)
    assert.equal(f.activity.opened[0].seconds, 90)
    assert.equal(f.saved.length, 1)
    await call('save', {id: posts[2].id, saved: false})
    assert.equal((await call('feed&view=saved')).data.posts.length, 0)
})
await ok('the feed goes on after the end the reader reached', async () => {
    const feed = async (more = '') => (await call(`feed&view=feed${more}`)).data
    const bottom = (newest, more) =>
        call('event', {type: 'bottom', view: 'feed', newest, ...more})

    // The bottom hit above has no newest post, like all from older versions.
    assert.equal((await feed()).posts.length, 0)
    await bottom(undefined, {seen: 36})
    assert.equal((await feed()).posts.length, 31, 'only 36 posts were seen')
    await bottom(undefined, {seen: 67})
    const before = await feed()
    assert.equal(before.posts.length, 0)

    const upTo = `&older=${encodeURIComponent(before.end.newest)}`
    const older = await feed(`${upTo}&through=2026-01-01`)
    assert.equal(older.posts.length, 67)
    assert.equal(
        older.posts.find((p) => p.id === posts[0].id).mark.verdict,
        'like',
    )
    const first = await feed(upTo)
    const second = await feed(`${upTo}&before=${first.next}`)
    assert.deepEqual([first.posts.length, second.posts.length], [31, 36])

    await nextSecond()
    await call('import', {posts: samplePosts(3, 'morning')}, ai)
    const [morning] = (await feed()).posts
    await nextSecond()
    await call('import', {posts: samplePosts(2, 'evening')}, ai)
    assert.equal((await feed()).posts.length, 5)
    await bottom(morning.id)
    const evening = (await feed()).posts
    assert.deepEqual(
        evening.map((p) => p.title),
        ['evening number 1', 'evening number 2'],
        'posts that came while reading are still new',
    )

    await bottom(evening[0].id, {topic: 'Garden'})
    await bottom(evening[0].id, {view: 'unrated'})
    assert.equal((await feed()).posts.length, 2, 'only the whole feed counts')

    await call('event', {type: 'place', id: evening[1].id})
    assert.equal((await feed()).place.id, evening[1].id)
    await bottom(evening[0].id)
    const after = await feed()
    assert.deepEqual([after.posts.length, after.place], [0, null])
    await bottom(morning.id)
    assert.equal((await feed()).posts.length, 0, 'the end never moves back')
    assert.equal(
        (await call('feed&view=unrated&through=2026-01-01')).data.posts.length,
        71,
    )
    await nextSecond()
})
await ok('settings are checked', async () => {
    const r = await call('settings', {
        perDay: 500,
        packs: ['cars'],
        sites: ['https://hackaday.com'],
        wishes: 'Ford Capri',
    })
    assert.equal(r.data.settings.perDay, 100)
    assert.equal(
        (await call('settings', {sites: ['javascript:x']})).status,
        400,
    )
    assert.deepEqual(Object.keys((await call('feedback')).data.packSites), [
        'Old cars',
    ])
})
await ok('the theme is kept for the user, not for the AI', async () => {
    assert.equal((await call('status')).data.look, 'classic')
    assert.equal((await call('look', {look: 'glass'})).data.look, 'glass')
    for (const look of ['', '../config', 'Glass', 'a'.repeat(21), ['neon']])
        assert.equal((await call('look', {look})).status, 400)
    await call('settings', {wishes: 'Ford Capri', look: 'neon'})
    assert.equal((await call('status')).data.look, 'glass')
    assert.equal((await call('login', {password: PASSWORD})).data.look, 'glass')
    assert.ok(!('look' in (await call('feedback')).data.settings))
})
await ok('music is off until the user turns it on', async () => {
    const {music} = (await call('settings')).data.settings
    assert.deepEqual(music, {
        on: false,
        perDay: 3,
        artists: '',
        styles: '',
        fame: [],
        avoid: '',
    })
    const r = (await call('import', {posts: [song(ID)]}, ai)).data
    assert.equal(r.added, 0)
    assert.match(r.rejected[0].reason, /turned off/)
    const saved = await call('settings', {
        music: {
            on: true,
            perDay: 50,
            styles: '80s hits\nlo-fi garage',
            fame: ['small bands', 7, ''],
        },
    })
    assert.deepEqual(saved.data.settings.music, {
        on: true,
        perDay: 10,
        artists: '',
        styles: '80s hits\nlo-fi garage',
        fame: ['small bands', '7'],
        avoid: '',
    })
    // Settings saved before there was music.
    writeFileSync(join(dataFolder(), 'settings.json'), '{"perDay": 12}')
    const old = (await call('settings')).data.settings
    assert.deepEqual([old.perDay, old.music.on], [12, false])
    await call('settings', saved.data.settings)
})
await ok('every form of a YouTube link is the same song', async () => {
    const forms = [
        `https://www.youtube.com/watch?v=${ID}`,
        `http://youtube.com/watch?list=PL1&v=${ID}&t=42s#x`,
        `https://m.youtube.com/watch?v=${ID}`,
        `https://music.youtube.com/watch?v=${ID}&si=abc`,
        `https://youtu.be/${ID}?si=abc`,
        `https://www.youtube.com/shorts/${ID}`,
        `https://www.youtube.com/embed/${ID}?autoplay=1`,
        `https://www.youtube-nocookie.com/embed/${ID}`,
    ]
    const r = (
        await call(
            'import',
            {
                posts: forms.map((url) => ({
                    ...song(ID),
                    url,
                    topic: 'Country',
                    photo: 'https://example.com/other.jpg',
                    traits: ['no singer', '<b>dusty</b> drums', '', 3, 4, 5, 6],
                })),
            },
            ai,
        )
    ).data
    assert.deepEqual([r.added, r.duplicates.length], [1, forms.length - 1])
    const [post] = (await call('feed&topic=Jams')).data.posts
    assert.deepEqual(
        [post.url, post.kind, post.topic, post.photo, post.traits],
        [
            forms[0],
            'music',
            'Jams',
            `https://i.ytimg.com/vi/${ID}/hqdefault.jpg`,
            ['no singer', 'dusty drums', '3', '4'],
        ],
    )
})
await ok('a song that is not one YouTube video is refused', async () => {
    const links = [
        'https://example.com/song',
        `https://youtube.com.example.com/watch?v=${ID}`,
        `https://notyoutube.com/watch?v=${ID}`,
        `https://example.com/?u=https://youtu.be/${ID}`,
        'https://www.youtube.com/watch?v=short',
        `https://www.youtube.com/watch?v=${ID}x`,
        `https://www.youtube.com/watch?v[]=${ID}`,
        'https://www.youtube.com/embed/videoseries?list=PL1',
        'https://www.youtube.com/embed/live_stream?channel=x',
        'https://www.youtube.com/playlist?list=PL1',
        'https://www.youtube.com/@band',
        'javascript:alert(1)',
        undefined,
    ]
    const posts = links.map((url) => ({...song(ID), url}))
    const r = (await call('import', {posts}, ai)).data
    assert.deepEqual([r.added, r.rejected.length], [0, links.length])
    for (const x of r.rejected) assert.match(x.reason, /YouTube video/)
})
await ok('at most 10 songs a day, other posts still come', async () => {
    const posts = Array.from({length: 12}, (_, i) => song(`song-${i + 100}xxx`))
    const r = (
        await call(
            'import',
            {posts: [...posts, ...samplePosts(2, 'extra')]},
            ai,
        )
    ).data
    assert.deepEqual([r.added, r.rejected.length], [9 + 2, 3])
    assert.match(r.rejected[0].reason, /at most 10 songs a day/)
    assert.equal((await call('import', {posts: [posts[11]]}, ai)).data.added, 0)
})
await ok('the AI is told that a like is about a song, and why', async () => {
    const {topics, posts} = (await call('feed&topic=Jams')).data
    assert.equal(topics.filter((t) => t === 'Jams').length, 1)
    const {id} = posts.find((p) => p.url.endsWith(ID))
    const reasons = Array.from({length: 18}, (_, i) => `reason ${i}`)
    await call('mark', {id, verdict: 'dislike', reasons})
    await call('save', {id, saved: true})
    const f = (await call('feedback', null, ai)).data
    assert.equal(f.settings.music.styles, '80s hits\nlo-fi garage')
    const facts = {
        kind: 'music',
        author: 'The Example Tones',
        traits: ['no singer', 'dusty drums', '3', '4'],
    }
    assert.deepEqual({...f.dislikes[0], ...facts}, f.dislikes[0])
    assert.equal(f.dislikes[0].reasons.length, 18)
    assert.deepEqual({...f.saved[0], ...facts}, f.saved[0])
    const shown = f.alreadyShown.find((p) => p.url.endsWith(ID))
    assert.deepEqual({...shown, ...facts}, shown)
    for (const list of [f.likes, f.alreadyShown])
        assert.ok(list.some((p) => !('kind' in p) && !('traits' in p)))
    await call('save', {id, saved: false})
})
await ok('photos from inside the network are refused', async () => {
    await call(
        'import',
        {
            posts: [
                {
                    url: 'https://example.com/local',
                    title: 'Local',
                    topic: 'X',
                    photo: 'http://127.0.0.1:8101/icon-192.png',
                },
            ],
        },
        ai,
    )
    const id = (await call('feed&topic=X')).data.posts[0].id
    assert.equal((await call(`photo&id=${id}`)).status, 404)
    assert.equal((await call('photo&id=../../config')).status, 404)
})
await ok('two changes at once do not lose each other', async () => {
    await Promise.all(
        posts
            .slice(5, 15)
            .map((p) => call('mark', {id: p.id, verdict: 'like'})),
    )
    assert.equal((await call('feedback')).data.likes.length, 11)
})
await ok('a new key and a new password replace the old ones', async () => {
    const fresh = (await call('newkey', {})).data.key
    assert.equal((await call('feedback', null, ai)).status, 401)
    assert.equal(
        (await call('feedback', null, {'X-Kompotto-Key': fresh})).status,
        200,
    )
    const old = cookie
    assert.equal(
        (await call('password', {old: 'no', new: 'another plum 1'})).status,
        401,
    )
    assert.equal(
        (await call('password', {old: PASSWORD, new: 'another plum 1'})).status,
        200,
    )
    assert.equal((await call('feed', null, {cookie: old})).status, 401)
    assert.equal((await call('feed')).status, 200)
    const mine = cookie
    await call('logout', {})
    assert.equal((await call('feed', null, {cookie: mine})).status, 401)
})
await ok('password guessing is slowed down', async () => {
    let status
    for (let i = 0; i < 9; i++)
        status = (await call('login', {password: 'guess'})).status
    assert.equal(status, 429)
})
console.log(`${checks} API checks passed`)
process.exit()
