import {chromium} from 'playwright'
// Set KOMPOTTO_CHROMIUM to use a browser you already have.
export const openBrowser = () =>
    chromium.launch({
        executablePath: process.env.KOMPOTTO_CHROMIUM || undefined,
    })
