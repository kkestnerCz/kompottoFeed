// Clicks through the reader like a person: node dev/test-ui.mjs (after a build)
import assert from 'node:assert/strict'
import {mkdirSync, readFileSync, readdirSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {openBrowser} from './browser.mjs'
import {PASSWORD, install, samplePosts, testSite} from './test-site.mjs'

const site = await testSite(8102)
const {base, dir} = site
const key = await install(site)
const send = (posts) =>
    fetch(`${base}/api/index.php?do=import`, {
        method: 'POST',
        headers: {'X-Kompotto-Key': key},
        body: JSON.stringify({posts}),
    })
await send(samplePosts(40, 'old'))
// Pretend these came some days ago.
const data = join(
    dir,
    readdirSync(dir).find((f) => f.startsWith('data-')),
)
const file = join(data, 'posts', readdirSync(join(data, 'posts'))[0])
const old = JSON.parse(readFileSync(file)).map((p) => ({
    ...p,
    added: '2026-01-01T06:00:00+00:00',
}))
writeFileSync(join(data, 'posts/2026-01-01.json'), JSON.stringify(old))
writeFileSync(file, '[]')
writeFileSync(
    join(data, 'shown.json'),
    JSON.stringify(Object.fromEntries(old.map((p) => [p.id, '2026-01-01']))),
)
mkdirSync('local/shots', {recursive: true})

const browser = await openBrowser()
const problems = []
const context = await browser.newContext({
    viewport: {width: 390, height: 844},
    hasTouch: true,
    isMobile: true,
})
const page = await context.newPage()
page.setDefaultTimeout(8000)
page.on('pageerror', (e) => problems.push(e.message))
page.on(
    'console',
    (m) =>
        m.type() === 'error' &&
        !/40[14]/.test(m.text()) &&
        problems.push(m.text()),
)
const step = (name) => console.log('ok  ', name)
const card = (n) => page.locator('article').nth(n)

await page.goto(base)
await page.getByLabel('Password').fill(PASSWORD)
await page.getByRole('button', {name: 'Log in'}).click()
await card(0).waitFor()
step('log in')

await card(0).getByRole('button', {name: 'Like', exact: true}).click()
await card(0).getByRole('button', {name: '4 of 5 stars'}).click()
await card(0).getByLabel('this exact subject').check()
await card(0).getByLabel('Tell your AI more').fill('Same, but about Ford Capri')
await page.screenshot({path: 'local/shots/phone-like.png'})
await card(0).getByRole('button', {name: 'Done'}).click()
await card(1).getByRole('button', {name: 'Dislike'}).click()
assert.equal(await card(1).getByRole('group', {name: 'How much'}).count(), 0)
await card(1).getByLabel('boring').check()
await card(2).getByRole('button', {name: 'Save'}).click()
await card(2).getByRole('button', {name: 'Saved'}).waitFor()
await page.waitForLoadState('networkidle')
await page.reload()
await card(0)
    .getByText('★★★★ · this exact subject · Same, but about Ford Capri')
    .waitFor()
await card(1).getByText('boring').waitFor()
step('like with stars, dislike and save survive a reload')

const title = await card(12).locator('h2').innerText()
await card(12).evaluate((e) => e.scrollIntoView())
await page.waitForTimeout(2500)
await send(samplePosts(31, 'new'))
await page.reload()
await page.getByText('31 new').waitFor()
await page.screenshot({path: 'local/shots/phone-top.png'})
await page.getByRole('button', {name: 'Continue where I stopped'}).click()
await page.waitForFunction((t) => {
    const c = [...document.querySelectorAll('article')].find(
        (a) => a.querySelector('h2').innerText === t,
    )
    const top = c?.getBoundingClientRect().top
    return top > 0 && top < 400
}, title)
await page.screenshot({path: 'local/shots/phone-scrolled.png'})
step('new posts are counted and Continue finds the old place')

// A fresh start, so that the pages load one by one while scrolling.
await page.evaluate(() => scrollTo(0, 0))
await page.reload()
await card(0).waitFor()
assert.ok((await page.locator('article').count()) < 71)
const atBottom = () =>
    page.evaluate(() => innerHeight + scrollY >= document.body.scrollHeight - 5)
const scrollToBottom = async () => {
    for (
        let i = 0;
        i < 40 &&
        !(
            (await page
                .getByText(/That's (the bottom|everything new)/)
                .count()) && (await atBottom())
        );
        i++
    ) {
        await page.evaluate(() => scrollTo(0, document.body.scrollHeight))
        await page.waitForTimeout(150)
    }
}
await scrollToBottom()
assert.equal(await page.locator('article').count(), 71)
const log = () =>
    readFileSync(join(data, 'log', readdirSync(join(data, 'log'))[0]), 'utf8')
for (let i = 0; i < 20 && !log().includes('"bottom"'); i++)
    await page.waitForTimeout(100)
assert.match(log(), /"bottom".*"seen":71/)
step('scrolling loads everything and the bottom is logged')

await page.reload()
await page.getByText(/You reached the end on .+ Nothing new here/).waitFor()
assert.equal(await page.locator('article').count(), 0)
await page.screenshot({path: 'local/shots/phone-nothing-new.png'})
await page.getByRole('button', {name: 'Show older posts'}).click()
await card(0).waitFor()
await scrollToBottom()
assert.equal(await page.locator('article').count(), 71)
const pressed = (name, button) =>
    page
        .locator('article')
        .filter({has: page.getByRole('heading', {name, exact: true})})
        .getByRole('button', {name: button, exact: true, pressed: true})
        .waitFor()
await pressed('old number 1', 'Like')
await pressed('old number 2', 'Dislike')
await pressed('old number 3', 'Saved')
step('read posts stay away, the older ones keep likes and saves')

await send(samplePosts(5, 'today'))
// The next morning the phone wakes the app up instead of opening it again.
await page.evaluate(() => {
    const turn = (value) => {
        Object.defineProperty(document, 'visibilityState', {
            value,
            configurable: true,
        })
        document.dispatchEvent(new Event('visibilitychange'))
    }
    const now = Date.now
    turn('hidden')
    Date.now = () => now() + 12 * 60 * 60 * 1000
    turn('visible')
    Date.now = now
})
await page.getByText('New since then:').waitFor()
assert.equal(await page.locator('article').count(), 5)
await page.screenshot({path: 'local/shots/phone-new-since.png'})
step('the next batch shows only the new posts')

await card(3).evaluate((e) => e.scrollIntoView())
await page.waitForTimeout(2500)
await send(samplePosts(4, 'late'))
await page.reload()
await page.getByText('4 new').waitFor()
await page.getByRole('button', {name: 'Continue where I stopped'}).click()
await scrollToBottom()
await page.waitForLoadState('networkidle')
await page.reload()
await card(0).waitFor()
assert.deepEqual(await page.locator('article h2').allInnerTexts(), [
    'late number 1',
    'late number 2',
    'late number 3',
    'late number 4',
])
step('posts that Continue jumped over are still new')

await page.getByRole('button', {name: 'Garden'}).click()
await page.waitForFunction(
    () =>
        [...document.querySelectorAll('.kicker')].every(
            (k) => k.innerText === 'Garden',
        ) && document.querySelector('article'),
)
await page.getByRole('button', {name: 'Everything'}).click()
await page.getByRole('button', {name: 'In the jar'}).click()
await page.waitForFunction(
    () => document.querySelectorAll('article').length === 1,
)
step('moods and saved posts')
await page.getByRole('link', {name: 'Kompotto'}).click()
await page.waitForFunction(
    () => document.querySelectorAll('article').length === 4,
)
await page.getByRole('button', {name: 'Feed', pressed: true}).waitFor()
step('the name leads to the feed')

await page.getByRole('button', {name: 'Settings'}).click()
await page.getByLabel('More of this').fill('Ford Capri')
await page.getByLabel('Old cars').check()
await page.getByLabel('My websites').fill('hackaday.com\nhttps://woodgears.ca')
await page.getByRole('button', {name: 'Save settings'}).click()
await page.getByText('Saved. The next batch').waitFor()
await page
    .getByLabel('Add a posts file')
    .setInputFiles('examples/posts.example.json')
await page.getByText(/^\d+ added/).waitFor()
await page.screenshot({path: 'local/shots/phone-settings.png'})
step('settings and a posts file')
assert.ok(
    await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
    ),
    'no sideways scrolling',
)

const background = () =>
    page.evaluate(() => getComputedStyle(document.body).backgroundColor)
const isNight = async () => (await background()) === 'rgb(27, 22, 21)'
const nightMode = (name) =>
    page
        .getByRole('group', {name: 'Night mode'})
        .getByRole('button', {name, exact: true})
assert.equal(await isNight(), false)
await page.emulateMedia({colorScheme: 'dark'})
assert.equal(await isNight(), true, 'Auto follows the device')
await nightMode('Off').click()
assert.equal(await isNight(), false, 'Off wins over a dark device')
await page.emulateMedia({colorScheme: 'light'})
await nightMode('On').click()
assert.equal(await isNight(), true, 'On wins over a light device')
// Without the app's script this is how the page looks in the first moment.
const reloadWithoutScript = async () => {
    await page.route('**/assets/*.js', (route) =>
        route.fulfill({contentType: 'text/javascript', body: ''}),
    )
    await page.reload()
    await page.unroute('**/assets/*.js')
}
await reloadWithoutScript()
assert.equal(await isNight(), true, 'no light flash while opening')
await page.reload()
await card(0).waitFor()
await page.screenshot({path: 'local/shots/phone-night.png'})
await page.getByRole('button', {name: 'Settings'}).click()
await nightMode('On').and(page.locator('[aria-pressed=true]')).waitFor()
await nightMode('Auto').click()
assert.equal(await isNight(), false, 'Auto again')
step('night mode follows the device or the choice in Settings')

const theme = page.getByLabel('Theme', {exact: true})
const classic = await background()
assert.equal(await theme.inputValue(), 'classic', 'Classic is the default')
for (const name of await theme.locator('option').allInnerTexts()) {
    await theme.selectOption(name)
    if (name !== 'Classic') assert.notEqual(await background(), classic, name)
    assert.ok(
        await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
        ),
        `no sideways scrolling in ${name}`,
    )
}
await theme.selectOption('Neon')
await page.waitForFunction(async () => {
    const status = await fetch('./api/index.php?do=status')
    return (await status.json()).look === 'neon'
})
await nightMode('On').click()
assert.equal(await background(), 'rgb(0, 0, 0)', 'a theme has its own night')
await reloadWithoutScript()
assert.equal(await background(), 'rgb(0, 0, 0)', 'no Classic flash')
await page.reload()
await card(0).getByRole('button', {name: 'Like', exact: true}).waitFor()
await page.screenshot({path: 'local/shots/phone-theme.png'})
step('themes work by day and night and survive a reload')

const tablet = await (await browser.newContext()).newPage()
await tablet.goto(base)
const lookOf = (p) => p.evaluate(() => document.documentElement.dataset.look)
assert.equal(await lookOf(tablet), undefined, 'before the login: Classic')
await tablet.getByLabel('Password').fill(PASSWORD)
await tablet.getByRole('button', {name: 'Log in'}).click()
await tablet.locator('article').first().waitFor()
assert.equal(await lookOf(tablet), 'neon')
// A theme that a later version doesn't have any more.
await tablet.evaluate(() =>
    fetch('./api/index.php?do=look', {
        method: 'POST',
        headers: {'X-Kompotto': '1'},
        body: JSON.stringify({look: 'gone'}),
    }),
)
await tablet.close()
await page.reload()
await page.getByRole('button', {name: 'Settings'}).click()
assert.equal(await theme.inputValue(), 'classic', 'an unknown theme is Classic')
await nightMode('Auto').click()
assert.equal(await background(), classic)
step('the theme is the same on every device')

await page.setViewportSize({width: 820, height: 1180})
await page.getByRole('button', {name: 'Back to the feed'}).click()
await card(3).waitFor()
await page.waitForTimeout(300)
const [left, right] = await page
    .locator('article')
    .evaluateAll((a) =>
        a.slice(0, 2).map((c) => c.getBoundingClientRect().left),
    )
assert.ok(right > left + 200, 'two columns on a tablet')
await page.screenshot({path: 'local/shots/tablet.png'})
step('two columns on a tablet')

assert.deepEqual(problems, [])
console.log('UI checks passed, pictures are in local/shots/')
await browser.close()
process.exit()
