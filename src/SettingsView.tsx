import {useEffect, useRef, useState} from 'react'
import type {ChangeEvent, FormEvent} from 'react'
import {get, message, post} from './api.ts'
import {LOOKS, readLook, readTheme, saveTheme, showLook} from './theme.ts'
import type {Theme} from './theme.ts'
import type {ImportResult, Music, Pack, Settings, SiteReport} from './types.ts'

interface Props {
    onClose: () => void
    onLogout: () => void
}

type Note = {text: string; bad?: boolean} | null

const THEMES: {id: Theme; name: string}[] = [
    {id: 'auto', name: 'Auto'},
    {id: 'dark', name: 'On'},
    {id: 'light', name: 'Off'},
]

const FAME = [
    'big hits',
    'well-known bands',
    'small bands',
    'garage and home recordings',
]

export function SettingsView({onClose, onLogout}: Props) {
    const [settings, setSettings] = useState<Settings | null>(null)
    const [sites, setSites] = useState('')
    const [reports, setReports] = useState<Record<string, SiteReport>>({})
    const [packs, setPacks] = useState<Pack[]>([])
    const [note, setNote] = useState<Note>(null)

    useEffect(() => {
        window.scrollTo(0, 0)
        Promise.all([
            get<{settings: Settings; siteReports: Record<string, SiteReport>}>(
                'settings',
            ),
            fetch('./packs.json').then(
                (r) => r.json() as Promise<{packs: Pack[]}>,
            ),
        ])
            .then(([saved, list]) => {
                setSettings(saved.settings)
                setSites(saved.settings.sites.join('\n'))
                setReports(saved.siteReports)
                setPacks(list.packs)
            })
            .catch((e) => setNote({text: message(e), bad: true}))
    }, [])

    async function save(event: FormEvent) {
        event.preventDefault()
        const list = sites
            .split(/\s+/)
            .filter(Boolean)
            .map((s) => (/^https?:\/\//i.test(s) ? s : `https://${s}`))
        try {
            const saved = await post<{settings: Settings}>('settings', {
                ...settings,
                sites: list,
            })
            setSettings(saved.settings)
            setSites(saved.settings.sites.join('\n'))
            setNote({text: 'Saved. The next batch will follow it.'})
        } catch (e) {
            setNote({text: message(e), bad: true})
        }
    }

    const set = (patch: Partial<Settings>) =>
        setSettings((old) => old && {...old, ...patch})

    return (
        <main className="narrow settings">
            <div className="row">
                <h1>Settings</h1>
                <button onClick={onClose}>Back to the feed</button>
            </div>
            <LookPicker />
            <NightMode />
            {settings && (
                <form onSubmit={save}>
                    <h2>What I want</h2>
                    <label htmlFor="wishes">More of this</label>
                    <textarea
                        id="wishes"
                        rows={4}
                        placeholder="Small weekend projects, old stone houses…"
                        value={settings.wishes}
                        onChange={(e) => set({wishes: e.target.value})}
                    />
                    <label htmlFor="never">Never show</label>
                    <textarea
                        id="never"
                        rows={3}
                        placeholder="Politics, ads, some people, some websites…"
                        value={settings.never}
                        onChange={(e) => set({never: e.target.value})}
                    />
                    <h2>Where to look</h2>
                    <fieldset>
                        <legend>Ready-made groups</legend>
                        {packs.map((pack) => (
                            <label key={pack.id}>
                                <input
                                    type="checkbox"
                                    checked={settings.packs.includes(pack.id)}
                                    onChange={(e) =>
                                        set({
                                            packs: e.target.checked
                                                ? [...settings.packs, pack.id]
                                                : settings.packs.filter(
                                                      (p) => p !== pack.id,
                                                  ),
                                        })
                                    }
                                />
                                {pack.name}
                            </label>
                        ))}
                    </fieldset>
                    <label htmlFor="sites">My websites, one on each line</label>
                    <textarea
                        id="sites"
                        rows={5}
                        inputMode="url"
                        autoCapitalize="off"
                        spellCheck={false}
                        placeholder="hackaday.com"
                        value={sites}
                        onChange={(e) => setSites(e.target.value)}
                    />
                    {Object.keys(reports).length > 0 && (
                        <details>
                            <summary>How the websites went last time</summary>
                            <ul>
                                {Object.entries(reports).map(([url, r]) => (
                                    <li key={url}>
                                        {url}: <strong>{r.status}</strong>
                                        {r.note && `, ${r.note}`}
                                    </li>
                                ))}
                            </ul>
                        </details>
                    )}
                    <h2>How much</h2>
                    <NumberLine
                        label="New posts a day"
                        min={1}
                        max={100}
                        value={settings.perDay}
                        onChange={(perDay) => set({perDay})}
                    />
                    <NumberLine
                        label="Days before a very similar post"
                        min={0}
                        max={60}
                        value={settings.similarDays}
                        onChange={(similarDays) => set({similarDays})}
                    />
                    <NumberLine
                        label="Surprises outside my taste, in %"
                        min={0}
                        max={100}
                        value={settings.surprises}
                        onChange={(surprises) => set({surprises})}
                    />
                    <Jams
                        music={settings.music}
                        onChange={(patch) =>
                            set({music: {...settings.music, ...patch}})
                        }
                    />
                    <button className="main">Save settings</button>
                </form>
            )}
            {note && (
                <p role="status" className={note.bad ? 'error' : 'good'}>
                    {note.text}
                </p>
            )}
            <Import />
            <Access onLogout={onLogout} />
        </main>
    )
}

function NumberLine(props: {
    label: string
    min: number
    max: number
    value: number
    onChange: (value: number) => void
}) {
    const {label, min, max, value, onChange} = props
    return (
        <label className="line">
            {label}
            <input
                type="number"
                inputMode="numeric"
                min={min}
                max={max}
                value={value}
                onChange={(e) => onChange(Number(e.target.value))}
            />
        </label>
    )
}

/** Songs. Whoever leaves them off sees one checkbox and nothing else. */
function Jams(props: {
    music: Music
    onChange: (patch: Partial<Music>) => void
}) {
    const {music, onChange} = props
    return (
        <section>
            <h2>Jams</h2>
            <fieldset>
                <label>
                    <input
                        type="checkbox"
                        checked={music.on}
                        onChange={(e) => onChange({on: e.target.checked})}
                    />
                    Bring me songs too
                </label>
            </fieldset>
            <p className="meta">
                A few songs a day from YouTube, on top of the other posts.
            </p>
            {music.on && (
                <>
                    <p>
                        What do you like? Every answer is optional, and you can
                        change it any time.
                    </p>
                    <label htmlFor="artists">Bands and artists I like</label>
                    <textarea
                        id="artists"
                        rows={3}
                        placeholder="A few names are enough…"
                        value={music.artists}
                        onChange={(e) => onChange({artists: e.target.value})}
                    />
                    <label htmlFor="styles">Genres and years</label>
                    <textarea
                        id="styles"
                        rows={3}
                        placeholder="80s hits, lo-fi garage, old country…"
                        value={music.styles}
                        onChange={(e) => onChange({styles: e.target.value})}
                    />
                    <fieldset>
                        <legend>How famous</legend>
                        {FAME.map((level) => (
                            <label key={level}>
                                <input
                                    type="checkbox"
                                    checked={music.fame.includes(level)}
                                    onChange={(e) =>
                                        onChange({
                                            fame: e.target.checked
                                                ? [...music.fame, level]
                                                : music.fame.filter(
                                                      (f) => f !== level,
                                                  ),
                                        })
                                    }
                                />
                                {level}
                            </label>
                        ))}
                    </fieldset>
                    <label htmlFor="avoid">Bands and genres to avoid</label>
                    <textarea
                        id="avoid"
                        rows={2}
                        placeholder="Christmas songs, anything too loud…"
                        value={music.avoid}
                        onChange={(e) => onChange({avoid: e.target.value})}
                    />
                    <NumberLine
                        label="Songs a day"
                        min={1}
                        max={10}
                        value={music.perDay}
                        onChange={(perDay) => onChange({perDay})}
                    />
                </>
            )}
        </section>
    )
}

function LookPicker() {
    const [look, setLook] = useState(readLook)
    const [error, setError] = useState('')
    const queue = useRef(Promise.resolve())

    function pick(id: string) {
        setLook(showLook(id))
        // One after another, so an older choice never wins.
        queue.current = queue.current.then(async () => {
            try {
                await post('look', {look: id})
                setError('')
            } catch (e) {
                setError(`Not saved. ${message(e)}`)
            }
        })
    }

    return (
        <section>
            <h2>
                <label htmlFor="look">Theme</label>
            </h2>
            <select
                id="look"
                aria-describedby="look-hint"
                value={look.id}
                onChange={(e) => pick(e.target.value)}
            >
                {LOOKS.map((l) => (
                    <option key={l.id} value={l.id}>
                        {l.name}
                    </option>
                ))}
            </select>
            <p id="look-hint" className="meta">
                {look.hint} It is the same on all your devices.
            </p>
            {error && (
                <p role="alert" className="error">
                    {error}
                </p>
            )}
        </section>
    )
}

function NightMode() {
    const [theme, setTheme] = useState(readTheme)
    return (
        <section>
            <h2>Night mode</h2>
            <div className="actions" role="group" aria-label="Night mode">
                {THEMES.map((t) => (
                    <button
                        key={t.id}
                        aria-pressed={theme === t.id}
                        onClick={() => {
                            saveTheme(t.id)
                            setTheme(t.id)
                        }}
                    >
                        {t.name}
                    </button>
                ))}
            </div>
            <p className="meta">
                Auto follows your phone or computer. Each device keeps its own
                choice.
            </p>
        </section>
    )
}

function Import() {
    const [note, setNote] = useState<Note>(null)

    async function pick(event: ChangeEvent<HTMLInputElement>) {
        const input = event.target
        const file = input.files?.[0]
        if (!file) return
        try {
            const data = JSON.parse(await file.text())
            const r = await post<ImportResult>('import', data)
            const bad = r.rejected
                .map((x) => `number ${x.number} (${x.reason})`)
                .join(', ')
            setNote({
                text:
                    `${r.added} added, ${r.duplicates.length} already known.` +
                    (bad ? ` Left out: ${bad}.` : ''),
                bad: r.added === 0,
            })
        } catch (e) {
            setNote({
                text:
                    e instanceof SyntaxError
                        ? 'This file is not valid JSON.'
                        : message(e),
                bad: true,
            })
        }
        input.value = ''
    }

    return (
        <section>
            <h2>By hand</h2>
            <p>
                Give the feedback file and the prompt from the docs to any AI,
                then add the posts file it makes.
            </p>
            <a
                className="button"
                href="./api/index.php?do=feedback"
                download="feedback.json"
            >
                Download feedback.json
            </a>
            <label htmlFor="file">Add a posts file</label>
            <input
                id="file"
                type="file"
                accept=".json,application/json"
                onChange={pick}
            />
            {note && (
                <p role="status" className={note.bad ? 'error' : 'good'}>
                    {note.text}
                </p>
            )}
        </section>
    )
}

function Access({onLogout}: {onLogout: () => void}) {
    const [key, setKey] = useState('')
    const [old, setOld] = useState('')
    const [fresh, setFresh] = useState('')
    const [note, setNote] = useState<Note>(null)

    async function run(work: () => Promise<void>) {
        try {
            await work()
        } catch (e) {
            setNote({text: message(e), bad: true})
        }
    }

    const newKey = () =>
        run(async () => {
            if (!confirm('The old key stops working. Make a new one?')) return
            setKey((await post<{key: string}>('newkey')).key)
        })
    const changePassword = (event: FormEvent) => {
        event.preventDefault()
        run(async () => {
            await post('password', {old, new: fresh})
            setOld('')
            setFresh('')
            setNote({
                text: 'Password changed. Other devices are logged out.',
            })
        })
    }

    return (
        <section>
            <h2>Access</h2>
            <button onClick={newKey}>Make a new key for my AI</button>
            {key && (
                <p>
                    Copy it now, it is shown only once: <code>{key}</code>
                </p>
            )}
            <form onSubmit={changePassword}>
                <label htmlFor="old">Current password</label>
                <input
                    id="old"
                    type="password"
                    autoComplete="current-password"
                    required
                    value={old}
                    onChange={(e) => setOld(e.target.value)}
                />
                <label htmlFor="new">New password</label>
                <input
                    id="new"
                    type="password"
                    autoComplete="new-password"
                    minLength={10}
                    required
                    value={fresh}
                    onChange={(e) => setFresh(e.target.value)}
                />
                <button>Change password</button>
            </form>
            {note && (
                <p role="status" className={note.bad ? 'error' : 'good'}>
                    {note.text}
                </p>
            )}
            <button
                onClick={() =>
                    run(async () => {
                        await post('logout')
                        onLogout()
                    })
                }
            >
                Log out on this device
            </button>
        </section>
    )
}
