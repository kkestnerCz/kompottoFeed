// Draws the PNG icons from server/icon.svg: node dev/icons.mjs
import {readFileSync} from 'node:fs'
import {openBrowser} from './browser.mjs'
const browser = await openBrowser()
for (const size of [192, 512]) {
    const page = await browser.newPage({viewport: {width: size, height: size}})
    await page.setContent(
        `<style>*{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${readFileSync('server/icon.svg', 'utf8')}`,
    )
    await page.screenshot({path: `server/icon-${size}.png`})
}
await browser.close()
