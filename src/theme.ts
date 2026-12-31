// Night mode is kept in this browser, not on the server: it is needed before
// the login, and the AI has no use for it. index.html sets it on the page
// before anything is drawn. No data-theme means Auto: style.css follows the
// device.

const KEY = 'kompotto-theme'

export type Theme = 'auto' | 'light' | 'dark'

export const readTheme = () =>
    (document.documentElement.dataset.theme ?? 'auto') as Theme

export function saveTheme(theme: Theme) {
    if (theme === 'auto') delete document.documentElement.dataset.theme
    else document.documentElement.dataset.theme = theme
    try {
        localStorage.setItem(KEY, theme)
    } catch {
        // Private browsing: it works, it just won't be remembered.
    }
}
