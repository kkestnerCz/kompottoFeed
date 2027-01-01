// Checks the PHP part over HTTP: node dev/test-api.mjs (after a build)
import assert from 'node:assert/strict'
import {
    existsSync,
    readFileSync,
    readdirSync,
    renameSync,
    rmSync,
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
        'jams',
        'card',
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
    for (const action of [
        'mark',
        'settings',
        'jams',
        'card',
        'look',
        'newkey',
        'password',
    ])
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
const jam = (id, card, more) => ({
    kind: 'music',
    card,
    url: `https://www.youtube.com/watch?v=${id}`,
    title: 'Warm Tape',
    author: 'The Example Tones',
    ...more,
})
const dataFolder = () =>
    join(
        dir,
        readdirSync(dir).find((f) => f.startsWith('data-')),
    )
const readData = (name) => JSON.parse(readFileSync(join(dataFolder(), name)))
const writeData = (name, value) =>
    writeFileSync(join(dataFolder(), name), JSON.stringify(value))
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
const musicNow = async () => (await call('settings')).data.settings.music
const feedbackNow = async () => (await call('feedback', null, ai)).data
const send = async (...posts) => (await call('import', {posts}, ai)).data
const refused = async (post, reason) => {
    const r = await send(post)
    assert.deepEqual([r.added, r.rejected.length], [0, 1])
    assert.match(r.rejected[0].reason, reason)
}
/** Pretends that the jams of today came on another day. */
const moveJamsTo = (day) => {
    const today = `posts/${new Date().toISOString().slice(0, 10)}.json`
    const shown = readData('shown.json')
    const jams = readData(today).filter((p) => p.kind)
    for (const p of jams) shown[p.id] = day
    writeData('shown.json', shown)
    writeData(
        today,
        readData(today).filter((p) => !p.kind),
    )
    writeData(`posts/${day}.json`, jams)
}
const daysAgo = (n) => new Date(Date.now() - n * 24 * 60 * 60 * 1000)

await ok('music is off, with three empty cards', async () => {
    const {on, cards} = await musicNow()
    assert.equal(on, false)
    assert.deepEqual(
        cards.map((c) => c.tags),
        [[], [], []],
    )
    assert.deepEqual((await musicNow()).cards, cards, 'the ids stay')
    await refused(jam(ID, cards[0].id), /turned off/)
})
await ok('the taste from before the cards becomes a card', async () => {
    const from = async (music) => {
        writeData('settings.json', {perDay: 12, music: {on: true, ...music}})
        const now = await musicNow()
        assert.deepEqual(await musicNow(), now)
        assert.equal(now.on, true)
        assert.ok(now.cards.slice(1).every((c) => !c.tags.length))
        return now.cards.map(({id, ...card}) => (assert.ok(id), card))
    }
    const long = 'songs that somebody recorded alone at night '.repeat(2).trim()
    const [card, ...empty] = await from({
        perDay: 4,
        artists: 'The Example Tones',
        styles: `80s hits, lo-fi garage\n${long}`,
        fame: ['small bands'],
        avoid: 'Christmas songs',
    })
    assert.deepEqual(card, {
        tags: ['80s hits', 'lo-fi garage'],
        goodBands: `The Example Tones\n${long}`,
        badBands: '',
        fame: ['small bands'],
        avoid: 'Christmas songs',
    })
    assert.equal(empty.length, 3)
    const tagsOf = async (music) => (await from(music)).map((c) => c.tags)
    assert.deepEqual(
        await tagsOf({perDay: 1, artists: 'The Example Tones, Rosa Example'}),
        [['like The Example Tones', 'like Rosa Example']],
    )
    assert.deepEqual(await tagsOf({perDay: 2, avoid: 'Christmas songs'}), [
        ['any style'],
        [],
    ])
    assert.deepEqual(await tagsOf({perDay: 2, styles: '', artists: ''}), [
        [],
        [],
    ])
    // Settings from before there was music.
    writeData('settings.json', {perDay: 12})
    const {perDay, music} = (await call('settings')).data.settings
    assert.deepEqual([perDay, music.on, music.cards.length], [12, false, 3])
})
let country, techno
await ok('a card is filled in, and only the user changes it', async () => {
    await call('jams', {on: true, count: 3})
    const {cards} = await musicNow()
    ;[country, techno] = cards.map((c) => c.id)
    const taste = {
        tags: ['old country', '<b>70s</b>', 'old country', ''],
        goodBands: 'Rosa Example',
        badBands: 'The Loud Examples, Sour Plums',
        fame: ['small bands'],
        avoid: 'no covers',
    }
    const saved = await call('card', {id: country, ...taste})
    assert.deepEqual(saved.data.music.cards[0], {
        id: country,
        ...taste,
        tags: ['old country', '70s'],
    })
    await call('card', {id: techno, tags: ['techno']})
    assert.equal((await call('card', {id: 'x', tags: ['a']})).status, 404)
    assert.equal((await call('card', {id: country, tags: []})).status, 400)
    const before = await musicNow()
    // Such as from a Settings page that was open all the time.
    await call('settings', {
        wishes: 'Ford Capri',
        music: {on: false, perDay: 1, cards: []},
    })
    assert.deepEqual(await musicNow(), before)
    assert.deepEqual((await call('feed&view=saved')).data.music, before)
})
await ok('the number of cards never drops a filled one', async () => {
    const tags = async (count) => {
        const r = await call('jams', {count})
        assert.equal(r.status, 200)
        return r.data.music.cards.map((c) => c.tags[0] ?? '')
    }
    await call('jams', {count: 5})
    const last = (await musicNow()).cards[4].id
    await call('card', {id: last, tags: ['polka']})
    assert.deepEqual(await tags(4), ['old country', 'techno', '', 'polka'])
    assert.deepEqual(await tags(3), ['old country', 'techno', 'polka'])
    assert.equal((await call('jams', {count: 2})).status, 400)
    assert.equal((await tags(99)).length, 10)
    await call('card', {id: last, remove: true})
    assert.equal((await musicNow()).cards.length, 9)
    assert.deepEqual(await tags(3), ['old country', 'techno', ''])
})
await ok('every card gets one jam a day, and only a filled one', async () => {
    const empty = (await musicNow()).cards[2].id
    await refused(jam(ID), /no music card/)
    await refused(jam(ID, 'c0000000'), /no music card/)
    await refused(jam(ID, empty), /empty/)
    await refused(jam(ID, country, {author: ''}), /needs its band/)
    await refused(jam(ID, country, {author: 'sour plums'}), /dislikes/)
    const batch = [
        jam(ID, country, {
            from: 'Exampleville',
            similar: ['Rosa Example', '<i>B</i>', 'C', 'D'],
            traits: ['no singer', '<b>dusty</b> drums', '', 3, 4, 5, 6],
            topic: 'Country',
            photo: 'https://example.com/other.jpg',
        }),
        jam('techno-0001', techno),
        jam('country-002', country),
        ...samplePosts(4, 'between'),
    ]
    const r = await send(...batch)
    assert.deepEqual([r.added, r.rejected.length], [6, 1])
    assert.match(r.rejected[0].reason, /already has its jam/)
    const again = await send(...batch)
    assert.deepEqual([again.added, again.duplicates.length], [0, 6])
    const {posts} = (await call('feed')).data
    assert.deepEqual(
        posts.slice(0, 6).map((p) => p.card ?? p.title),
        [
            'between number 1',
            country,
            'between number 2',
            'between number 3',
            techno,
            'between number 4',
        ],
        'the jams are spread',
    )
    const {url, kind, topic, photo, from, similar, traits} = posts[1]
    assert.deepEqual(
        [url, kind, topic, photo, from, similar, traits],
        [
            `https://www.youtube.com/watch?v=${ID}`,
            'music',
            'Jams',
            `https://i.ytimg.com/vi/${ID}/hqdefault.jpg`,
            'Exampleville',
            ['Rosa Example', 'B', 'C'],
            ['no singer', 'dusty drums', '3', '4'],
        ],
    )
})
await ok('every form of a YouTube link is the same video', async () => {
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
    const r = await send(...forms.map((url) => jam(ID, country, {url})))
    assert.deepEqual([r.added, r.duplicates.length], [0, forms.length])
})
await ok('a jam that is not one YouTube video is refused', async () => {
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
    const r = await send(...links.map((url) => jam(ID, country, {url})))
    assert.deepEqual([r.added, r.rejected.length], [0, links.length])
    for (const x of r.rejected) assert.match(x.reason, /YouTube video/)
})
await ok('a reaction teaches only the card it came from', async () => {
    const {topics, posts} = (await call('feed&topic=Jams')).data
    assert.equal(topics.filter((t) => t === 'Jams').length, 1)
    const {id} = posts.find((p) => p.card === country)
    const reasons = Array.from({length: 18}, (_, i) => `reason ${i}`)
    await call('mark', {id, verdict: 'dislike', reasons})
    await call('save', {id, saved: true})
    const f = await feedbackNow()
    const facts = {
        kind: 'music',
        card: country,
        author: 'The Example Tones',
        traits: ['no singer', 'dusty drums', '3', '4'],
    }
    const [a, b] = f.music.cards
    assert.deepEqual([f.music.on, f.music.emptyCards], [true, 1])
    assert.deepEqual(
        [a.id, a.tags, a.badBands],
        [country, ['old country', '70s'], 'The Loud Examples, Sour Plums'],
    )
    assert.equal(a.dislikes.length, 1)
    assert.deepEqual({...a.dislikes[0], ...facts}, a.dislikes[0])
    assert.equal(a.dislikes[0].reasons.length, 18)
    assert.deepEqual([b.id, b.likes, b.dislikes], [techno, [], []])
    assert.deepEqual(
        a.shown.map((s) => [s.band, s.url]),
        [['The Example Tones', `https://www.youtube.com/watch?v=${ID}`]],
    )
    assert.equal(a.shown[0].day, f.today)
    // Articles are apart from it.
    for (const list of [f.likes, f.dislikes])
        assert.ok(list.every((p) => !('kind' in p) && !('card' in p)))
    assert.ok(!('music' in f.settings))
    assert.deepEqual({...f.saved[0], ...facts}, f.saved[0])
    const shown = f.alreadyShown.find((p) => p.url.endsWith(ID))
    assert.deepEqual({...shown, ...facts}, shown)
    await call('save', {id, saved: false})

    const month = readdirSync(join(dataFolder(), 'log')).at(-1)
    const log = readFileSync(join(dataFolder(), 'log', month), 'utf8')
    const line = log.split('\n').findLast((l) => l.includes('"mark"'))
    assert.deepEqual({...JSON.parse(line), ...facts}, JSON.parse(line))
})
await ok('songs from before the cards still work, as a hint', async () => {
    const day = daysAgo(3).toISOString().slice(0, 10)
    const old = {
        id: '0123456789abcd',
        kind: 'music',
        url: 'https://www.youtube.com/watch?v=old-song-01',
        title: 'Old Jar',
        author: 'The Old Examples',
        topic: 'Jams',
        subjects: [],
        added: daysAgo(3).toISOString(),
    }
    writeData(`posts/${day}.json`, [old])
    writeData('shown.json', {...readData('shown.json'), [old.id]: day})
    await call('mark', {id: old.id, verdict: 'like', stars: 5})
    const {beforeCards, cards} = (await feedbackNow()).music
    assert.deepEqual(
        [beforeCards.likes[0].title, beforeCards.shown[0].band],
        ['Old Jar', 'The Old Examples'],
    )
    assert.ok(cards.every((c) => !c.likes.length))
})
await ok('reactions to jams are forgotten after 12 months', async () => {
    const f = await feedbackNow()
    const thirteen = new Date()
    thirteen.setUTCMonth(thirteen.getUTCMonth() - 13)
    const eleven = new Date()
    eleven.setUTCMonth(eleven.getUTCMonth() - 11)
    const at = (date) => date.toISOString().slice(0, 19) + '+00:00'
    const mark = (date, more) => ({
        verdict: 'dislike',
        stars: 0,
        reasons: ['this band'],
        note: '',
        at: at(date),
        url: 'https://example.com/x',
        topic: 'Jams',
        subjects: [],
        ...more,
    })
    const marks = readData('marks.json')
    const about = (title) => ({kind: 'music', card: country, title})
    writeData('marks.json', {
        ...marks,
        aaaaaaaaaaaaa1: mark(thirteen, about('forgotten')),
        aaaaaaaaaaaaa2: mark(eleven, about('remembered')),
        aaaaaaaaaaaaa3: mark(thirteen, {title: 'an article', topic: 'Garden'}),
    })
    moveJamsTo(at(thirteen).slice(0, 10))
    const now = await feedbackNow()
    const [card] = now.music.cards
    const titles = (list) => list.map((m) => m.title)
    assert.deepEqual(titles(card.dislikes), ['Warm Tape', 'remembered'])
    assert.deepEqual(card.tags, ['old country', '70s'], 'the card stays')
    assert.deepEqual(card.shown, [], 'the band may come again')
    assert.ok(titles(now.dislikes).includes('an article'))
    assert.equal(now.dislikes.length, f.dislikes.length + 1)

    // The import deletes them, the same video still can't come back.
    const r = await send(jam(ID, country), jam('country-003', country))
    assert.deepEqual([r.added, r.duplicates.length], [1, 1])
    const kept = readData('marks.json')
    assert.deepEqual(
        [1, 2, 3].map((n) => `aaaaaaaaaaaaa${n}` in kept),
        [false, true, true],
    )
})
await ok('the newest 100 reactions of every card are kept', async () => {
    const marks = readData('marks.json')
    const articles = Object.values(marks).filter((m) => !m.kind).length
    const many = (card, count) =>
        Array.from({length: count}, (_, i) => [
            `${card}-${i}`,
            {
                ...marks.aaaaaaaaaaaaa2,
                verdict: 'like',
                card,
                title: `${i}`,
                at: new Date(Date.now() - (i + 1) * 60000)
                    .toISOString()
                    .replace(/\..+/, '+00:00'),
            },
        ])
    writeData('marks.json', {
        ...marks,
        ...Object.fromEntries([...many(country, 130), ...many(techno, 7)]),
    })
    const {id} = (await call('feed&topic=Jams')).data.posts.find(
        (p) => p.card === country,
    )
    await call('mark', {id, verdict: 'like'})
    const kept = Object.values(readData('marks.json'))
    const of = (card) => kept.filter((m) => m.card === card)
    assert.deepEqual(
        [of(country).length, of(techno).length, articles],
        [100, 7, kept.filter((m) => !m.kind).length],
    )
    assert.ok(of(country).some((m) => m.title === 'Warm Tape'))
    assert.ok(!of(country).some((m) => m.title === '129'))
    // An old jam may have had such a reaction, so only new ones are asked about.
    await send(jam('techno-0002', techno))
    const unrated = (await call('feed&view=unrated&through=2020-01-01')).data
    assert.deepEqual(
        unrated.posts.filter((p) => p.kind).map((p) => p.url.slice(-11)),
        ['techno-0002'],
    )
})
await ok('a removed card takes its reactions along', async () => {
    await call('card', {id: country, remove: true})
    const {cards, beforeCards} = (await feedbackNow()).music
    assert.deepEqual(
        cards.map((c) => c.id),
        [techno],
    )
    assert.equal(beforeCards.likes.length, 1, 'only the one from before')
    for (const card of (await musicNow()).cards)
        await call('card', {id: card.id, remove: true})
    const left = (await musicNow()).cards
    assert.deepEqual([left.length, left[0].tags], [1, []])
    assert.notEqual(left[0].id, techno)
    // The likes counted below are those of articles.
    writeData(
        'marks.json',
        Object.fromEntries(
            Object.entries(readData('marks.json')).filter(([, m]) => !m.kind),
        ),
    )
})
// --- what the cards wait for
const dayOf = (at) => at.slice(0, 10)
const TODAY = dayOf(new Date().toISOString())
/** The state of the cards by id, the same in every answer that has it. */
const statusNow = async () => {
    const music = await musicNow()
    assert.deepEqual((await call('feed')).data.music, music)
    assert.deepEqual((await call('feed&view=saved')).data.music, music)
    return music
}
/** Pretends that everything so far was some days ago. */
const daysPass = (n) => {
    moveJamsTo(dayOf(daysAgo(n).toISOString()))
    const back = (value) =>
        typeof value === 'string' && /^\d{4}-.+T.+\+00:00$/.test(value)
            ? new Date(Date.parse(value) - n * 24 * 60 * 60 * 1000)
                  .toISOString()
                  .replace(/\..+/, '+00:00')
            : value
    writeData(
        'jams.json',
        JSON.parse(JSON.stringify(readData('jams.json')), (_, v) => back(v)),
    )
}
/** New cards with these tags, all others are gone. */
const fillCards = async (...tags) => {
    for (const c of (await musicNow()).cards)
        await call('card', {id: c.id, remove: true})
    await call('jams', {on: true, count: tags.length})
    const ids = (await musicNow()).cards.map((c) => c.id)
    for (const [i, id] of ids.entries())
        await call('card', {id, tags: [tags[i]]})
    return ids
}
/** The same, and the AI has read them. */
const freshCards = async (...tags) => {
    const ids = await fillCards(...tags)
    await feedbackNow()
    return ids
}
const article = (name) => ({
    url: `https://example.com/status/${encodeURIComponent(name)}`,
    title: name,
    topic: 'Garden',
})
const upload = async (body, headers) =>
    (await call('import', body, headers)).data

await ok('a filled card waits, then it has a jam', async () => {
    const [a, b] = await freshCards('swing', 'ska')
    let {status, silent} = await statusNow()
    assert.deepEqual([status, silent], [{}, false])
    await send(jam('status-0001', a), article('with a jam'))
    ;({status, silent} = await statusNow())
    assert.equal(status[a].jam.band, 'The Example Tones')
    assert.equal(dayOf(status[a].jam.at), TODAY)
    assert.equal(status[a].left, undefined)
    assert.equal(status[b].left.reason, '', 'left out without a reason')
    assert.equal(silent, false, 'the AI knows about jams')

    // The rest of the batch, and the same file once more.
    await send(article('a fixed one'))
    await send(jam('status-0001', a), article('with a jam'))
    assert.equal((await statusNow()).status[a].left, undefined)

    daysPass(2)
    await send(jam('status-0002', b))
    ;({status, silent} = await statusNow())
    assert.equal(dayOf(status[a].left.at), TODAY, 'newer posts, no jam')
    assert.equal(status[a].jam.band, 'The Example Tones', 'the last one stays')
    assert.equal(status[b].left, undefined)
    assert.equal(silent, false)

    // The cards go to the AI without it.
    const f = await feedbackNow()
    assert.ok(!('status' in f.music) && !('silent' in f.music))
    assert.ok(f.music.cards.every((c) => !('left' in c) && !('filled' in c)))
    await call('settings', {wishes: 'Ford Capri'})
    assert.deepEqual(Object.keys(readData('settings.json').music), [
        'on',
        'cards',
    ])
})
await ok('the AI says why a card got no jam', async () => {
    const [a, b, c] = await freshCards('swing', 'ska', 'dub')
    await upload(
        {
            posts: [article('reasons')],
            noJam: [
                {card: a, reason: `<b>Nothing</b>\n good ${'x'.repeat(300)}`},
                {card: b, reason: ['no text']},
                {card: 'c0000000', reason: 'unknown card'},
                'nonsense',
                null,
            ],
        },
        ai,
    )
    const {status, silent} = await statusNow()
    assert.match(status[a].left.reason, /^Nothing good x+$/)
    assert.equal(status[a].left.reason.length, 200)
    assert.deepEqual([status[b].left.reason, status[c].left.reason], ['', ''])
    assert.deepEqual(Object.keys(status).sort(), [a, b, c].sort())
    assert.equal(silent, false)
    await send(article('reasons, second part'))
    assert.deepEqual((await statusNow()).status, status, 'the reason stays')

    // Somebody who changes the card answers the reason.
    await call('card', {id: a, tags: ['swing', '40s']})
    assert.equal((await statusNow()).status[a], undefined)
    for (const noJam of ['x', {a: 1}, [[]], 5])
        assert.equal((await call('import', {posts: [], noJam}, ai)).status, 200)
})
await ok('a refused jam leaves its card out, with the reason', async () => {
    const [a, b, c, d] = await freshCards('swing', 'ska', 'dub', 'folk')
    await call('card', {id: a, tags: ['swing'], badBands: 'Sour Plums'})
    await send(
        jam('status-0003', a, {author: 'Sour Plums'}),
        jam('status-0001', b),
        jam('x', c, {url: 'https://example.com/song'}),
        jam('x', d, {url: 'https://example.com/song'}),
        jam('status-0004', d),
    )
    const {status, silent} = await statusNow()
    assert.match(status[a].left.reason, /dislikes this band/)
    assert.match(status[b].left.reason, /in the feed before/)
    assert.match(status[c].left.reason, /YouTube video/)
    assert.deepEqual([status[d].left, !!status[d].jam], [undefined, true])
    assert.equal(silent, false)
})
await ok(
    'a prompt without jams is noticed, a file by hand is not',
    async () => {
        const [a, b] = await freshCards('swing', 'ska')
        daysPass(1)
        const before = await statusNow()
        await upload({posts: [article('by hand')]})
        assert.deepEqual(await statusNow(), before, 'articles by hand')
        await send(article('by hand'))
        assert.deepEqual(await statusNow(), before, 'nothing new came')

        await send(article('from an old prompt'))
        const {status, silent} = await statusNow()
        assert.deepEqual(
            [status[a].left.reason, status[b].left.reason],
            ['', ''],
        )
        assert.equal(silent, true)

        // By hand it works the same as soon as the file is about jams.
        await upload({posts: [], noJam: [{card: a, reason: 'found nothing'}]})
        const after = await statusNow()
        assert.equal(after.status[a].left.reason, 'found nothing')
        assert.equal(after.silent, false)

        await call('jams', {on: false})
        daysPass(1)
        await send(article('while jams are off'))
        await call('jams', {on: true})
        assert.ok(
            Object.values((await statusNow()).status).every((s) => !s.left),
        )
    },
)
await ok('a card filled in while the AI works is not its fault', async () => {
    await feedbackNow()
    await nextSecond()
    const [a] = await fillCards('swing')
    await send(article('the AI did not know the card'))
    const {status, silent} = await statusNow()
    assert.match(status[a].left.reason, /after your AI had read/)
    assert.equal(silent, false)
})
await ok('cards from before this was remembered work too', async () => {
    const [a, b] = await freshCards('swing', 'ska')
    await send(jam('status-0005', a))
    rmSync(join(dataFolder(), 'jams.json'))
    const {status, silent} = await statusNow()
    assert.equal(status[a].jam.band, 'The Example Tones')
    assert.deepEqual(
        [status[a].left, status[b], silent],
        [undefined, undefined, false],
    )
    assert.ok(!existsSync(join(dataFolder(), 'jams.json')), 'reading only')
    await send(article('an old file'))
    assert.equal((await statusNow()).status[b].left.reason, '')
    assert.equal((await statusNow()).status[a].left, undefined)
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
