// The theme and the night mode are kept in this browser, not on the server:
// they are needed before the login, and the AI has no use for them. index.html
// sets them on the page before anything is drawn.

const KEY = 'kompotto-theme'
const LOOK_KEY = 'kompotto-look'

export type Theme = 'auto' | 'light' | 'dark'

export interface Look {
    id: string
    name: string
    hint: string
}

/** Settings calls them themes. Each one but Classic is a block in looks.css. */
export const LOOKS: Look[] = [
    {
        id: 'classic',
        name: 'Classic',
        hint: 'Warm paper and cherry red, the look from the start.',
    },
    {
        id: 'clean',
        name: 'Clean',
        hint: 'White cards, soft shadows and one switch for the lists.',
    },
    {
        id: 'gallery',
        name: 'Gallery',
        hint: 'Big photos from edge to edge, icons right under them.',
    },
    {
        id: 'app',
        name: 'App',
        hint: 'The lists are at the bottom of a phone, close to your thumb.',
    },
    {
        id: 'cover',
        name: 'Cover',
        hint: 'The title is on a tall photo, like the cover of a book.',
    },
    {
        id: 'compact',
        name: 'Compact',
        hint: 'Small photos and short texts, so more posts fit the screen.',
    },
    {
        id: 'magazine',
        name: 'Magazine',
        hint: 'Big headlines and thin lines, no boxes.',
    },
    {
        id: 'glass',
        name: 'Glass',
        hint: 'See-through cards on a soft blend of colours.',
    },
    {
        id: 'pastel',
        name: 'Pastel',
        hint: 'Round cards, each in another soft fruit colour.',
    },
    {
        id: 'neon',
        name: 'Neon',
        hint: 'Black and lime. At night the background is fully black.',
    },
    {
        id: 'bold',
        name: 'Bold',
        hint: 'Yellow, thick lines and hard shadows.',
    },
    {
        id: 'blueprint',
        name: 'Blueprint',
        hint: 'A workshop drawing on squared paper.',
    },
    {
        id: 'plum',
        name: 'Plum',
        hint: 'Soft plum tones and round buttons, close to Android.',
    },
]

/** No data-theme means Auto: style.css follows the device. */
export const readTheme = () =>
    (document.documentElement.dataset.theme ?? 'auto') as Theme

export function saveTheme(theme: Theme) {
    if (theme === 'auto') delete document.documentElement.dataset.theme
    else document.documentElement.dataset.theme = theme
    store(KEY, theme)
}

const findLook = (id?: string) => LOOKS.find((l) => l.id === id) ?? LOOKS[0]

/** A look that was removed since is drawn as Classic, so it is Classic. */
export const readLook = () => findLook(document.documentElement.dataset.look)

export function saveLook(id: string) {
    document.documentElement.dataset.look = id
    store(LOOK_KEY, id)
    return findLook(id)
}

function store(key: string, value: string) {
    try {
        localStorage.setItem(key, value)
    } catch {
        // Private browsing: it works, it just won't be remembered.
    }
}
