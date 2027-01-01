import {useEffect, useId, useRef, useState} from 'react'
import type {FormEvent, KeyboardEvent} from 'react'
import {message, post} from './api.ts'
import type {JamStatus, Music, MusicCard} from './types.ts'

// The limits are in server/api/music.php too.
const MAX_CARDS = 10
const MAX_TAGS = 20
const TAG_LENGTH = 60

const FAME = [
    'big hits',
    'well-known bands',
    'small bands',
    'garage and home recordings',
]

const isFilled = (card: MusicCard) => card.tags.length > 0

const day = (at: string) =>
    new Date(at).toLocaleDateString([], {dateStyle: 'medium'})

/** What a filled card waits for, or what it brought last. */
function statusText({jam, left}: JamStatus = {}) {
    const last = jam && `Last jam: ${jam.band}, ${day(jam.at)}.`
    if (!left) return last ?? 'No jam yet. The next posts can bring one.'
    const why = left.reason.replace(/[.\s]+$/, '') || 'no reason given'
    return [`No jam on ${day(left.at)}: ${why}.`, last]
        .filter(Boolean)
        .join(' ')
}

const PROMPT_HINT =
    'The prompt of your AI probably misses the part about jams. It is part 4 of prompts/find-posts.md.'

/** One line in the feed for all the cards that never had a jam, or nothing. */
function waitingText({on, cards, status, silent}: Music) {
    const waiting = cards.filter((c) => isFilled(c) && !status[c.id]?.jam)
    if (!on || !waiting.length) return ''
    const one = waiting.length === 1
    const who = one
        ? `Your music card “${waiting[0].tags[0]}” has`
        : `${waiting.length} of your music cards have`
    const why = silent
        ? PROMPT_HINT
        : waiting.some((c) => status[c.id]?.left)
          ? 'See why in Settings, under Jams.'
          : `The next posts can bring ${one ? 'it' : 'them'}.`
    return `${who} no jam yet. ${why}`
}

/** Sends one change and gives back all the cards as the server has them now. */
const send = async (action: 'jams' | 'card', body: object) =>
    (await post<{music: Music}>(action, body)).music

const mayRemove = (card: MusicCard) =>
    !isFilled(card) ||
    confirm(
        `Remove the card “${card.tags.join(', ')}”? What you wrote on it and what it learned will be gone.`,
    )

/** What a card asks for. The same in the feed, on a jam and in Settings. */
export function CardForm(props: {
    card: MusicCard
    canRemove: boolean
    onDone: (music: Music, note: string) => void
    onCancel?: () => void
}) {
    const {card, canRemove, onDone, onCancel} = props
    const [taste, setTaste] = useState(card)
    const [tag, setTag] = useState('')
    const [error, setError] = useState('')
    const [busy, setBusy] = useState(false)
    // Decided once, so it doesn't close while somebody deletes a text in it.
    const [more] = useState(
        () =>
            card.fame.length > 0 ||
            [card.goodBands, card.badBands, card.avoid].some(Boolean),
    )
    const id = useId()
    const set = (patch: Partial<MusicCard>) => {
        setTaste({...taste, ...patch})
        setError('')
    }

    /** A comma ends a tag, so a pasted list becomes several. */
    function withTags(text: string) {
        const tags = [...taste.tags]
        for (const part of text.split(',')) {
            const name = part.trim().slice(0, TAG_LENGTH)
            const known = tags.some(
                (t) => t.toLowerCase() === name.toLowerCase(),
            )
            if (name && !known && tags.length < MAX_TAGS) tags.push(name)
        }
        return tags
    }

    function add(text: string, rest = '') {
        set({tags: withTags(text)})
        setTag(rest)
    }

    function type(text: string) {
        const comma = text.lastIndexOf(',')
        if (comma < 0) setTag(text)
        else add(text.slice(0, comma), text.slice(comma + 1).trimStart())
    }

    function enter(event: KeyboardEvent) {
        if (event.key !== 'Enter') return
        // Enter adds the tag, the card is saved with its button.
        event.preventDefault()
        add(tag)
    }

    async function run(work: () => Promise<void>) {
        setBusy(true)
        try {
            await work()
        } catch (e) {
            setError(`Not saved. ${message(e)}`)
            setBusy(false)
        }
    }

    function save(event: FormEvent) {
        event.preventDefault()
        // Also the tag that is written but not added yet.
        const tags = withTags(tag)
        if (!tags.length) {
            setError('Add at least one tag, such as a genre.')
            return
        }
        run(async () =>
            onDone(
                await send('card', {...taste, tags}),
                isFilled(card)
                    ? 'Saved. The next jam from this card follows it.'
                    : `Saved. The first jam for “${tags.join(', ')}” comes with the next new posts.`,
            ),
        )
    }

    function remove() {
        if (!mayRemove(card)) return
        run(async () =>
            onDone(
                await send('card', {id: card.id, remove: true}),
                'The music card is removed.',
            ),
        )
    }

    const area = (
        name: 'goodBands' | 'badBands' | 'avoid',
        label: string,
        placeholder: string,
    ) => (
        <>
            <label htmlFor={id + name}>{label}</label>
            <textarea
                id={id + name}
                rows={2}
                maxLength={4000}
                placeholder={placeholder}
                value={taste[name]}
                onChange={(e) => set({[name]: e.target.value})}
            />
        </>
    )

    return (
        <form className="taste" onSubmit={save}>
            <label htmlFor={`${id}tag`}>Genre, style or years</label>
            {taste.tags.length > 0 && (
                <ul className="tags">
                    {taste.tags.map((t) => (
                        <li key={t}>
                            <button
                                type="button"
                                aria-label={`Remove ${t}`}
                                onClick={() =>
                                    set({
                                        tags: taste.tags.filter((x) => x !== t),
                                    })
                                }
                            >
                                {t}
                            </button>
                        </li>
                    ))}
                </ul>
            )}
            <div className="add">
                <input
                    id={`${id}tag`}
                    aria-describedby={`${id}hint`}
                    autoComplete="off"
                    enterKeyHint="done"
                    maxLength={1000}
                    disabled={taste.tags.length >= MAX_TAGS}
                    value={tag}
                    onChange={(e) => type(e.target.value)}
                    onKeyDown={enter}
                />
                <button type="button" onClick={() => add(tag)}>
                    Add
                </button>
            </div>
            <p id={`${id}hint`} className="meta">
                Short tags, one by one: “old country”, “70s”, “like The Example
                Tones”.
            </p>
            <details open={more}>
                <summary>Optional: bands, fame, what to avoid</summary>
                {area(
                    'goodBands',
                    'Bands I like',
                    'They show the way, new ones will come…',
                )}
                {area(
                    'badBands',
                    'Bands I dislike',
                    'These never come. One on each line…',
                )}
                <fieldset>
                    <legend>How famous (nothing ticked means any)</legend>
                    {FAME.map((level) => (
                        <label key={level}>
                            <input
                                type="checkbox"
                                checked={taste.fame.includes(level)}
                                onChange={(e) =>
                                    set({
                                        fame: e.target.checked
                                            ? [...taste.fame, level]
                                            : taste.fame.filter(
                                                  (f) => f !== level,
                                              ),
                                    })
                                }
                            />
                            {level}
                        </label>
                    ))}
                </fieldset>
                {area('avoid', 'What to avoid', 'No singer, no covers…')}
            </details>
            {error && (
                <p role="alert" className="error">
                    {error}
                </p>
            )}
            <div className="buttons">
                <button className="main" disabled={busy}>
                    Save this card
                </button>
                {onCancel && (
                    <button type="button" onClick={onCancel}>
                        Cancel
                    </button>
                )}
                {canRemove && (
                    <button type="button" disabled={busy} onClick={remove}>
                        Remove
                    </button>
                )}
            </div>
        </form>
    )
}

/** What the music cards wait for, on top of the feed. None of it is a post. */
export function WaitingCards(props: {
    music: Music
    onChange: (music: Music) => void
}) {
    const {music, onChange} = props
    const [note, setNote] = useState({text: ''})
    const told = useRef<HTMLParagraphElement>(null)
    const empty = music.on ? music.cards.filter((c) => !isFilled(c)) : []
    const waiting = waitingText(music)

    // The card that was just saved is gone and the page moved up under it.
    // In braces: new browsers give a Promise back, and React would call it.
    useEffect(() => {
        told.current?.scrollIntoView({block: 'center'})
    }, [note])

    return (
        <section className="tastes">
            {note.text && (
                <p ref={told} role="status" className="note good">
                    {note.text}
                </p>
            )}
            {/* The message above says the same about the card just saved. */}
            {waiting && !note.text && <p className="note meta">{waiting}</p>}
            {empty.length > 0 && (
                <>
                    <p className="note">
                        One music card is one taste. Fill it in, and it brings
                        you one jam a day, mostly a band you don't know yet.
                    </p>
                    <div className="cards">
                        {empty.map((card) => (
                            <div key={card.id} className="slot">
                                <h2>
                                    Music card {music.cards.indexOf(card) + 1}
                                </h2>
                                <CardForm
                                    card={card}
                                    canRemove={music.cards.length > 1}
                                    onDone={(now, text) => {
                                        onChange(now)
                                        setNote({text})
                                    }}
                                />
                            </div>
                        ))}
                    </div>
                </>
            )}
        </section>
    )
}

/** Jams in Settings. Whoever leaves them off sees one checkbox and nothing else. */
export function JamsSettings(props: {
    music: Music
    onChange: (music: Music) => void
}) {
    const {music, onChange} = props
    const {on, cards} = music
    const [open, setOpen] = useState('')
    const [note, setNote] = useState<{text: string; bad?: boolean} | null>(null)
    // A number under the filled cards waits until some of them are removed.
    const [wanted, setWanted] = useState(MAX_CARDS)
    const tooMany = cards.length - wanted

    async function run(work: () => Promise<Music>, text: string) {
        try {
            onChange(await work())
            setNote({text})
        } catch (e) {
            onChange(music)
            setNote({text: `Not saved. ${message(e)}`, bad: true})
        }
    }

    function turn(value: boolean) {
        onChange({...music, on: value})
        run(
            () => send('jams', {on: value}),
            !value
                ? 'Saved. No new jams will come, your cards stay.'
                : cards.every(isFilled)
                  ? 'Saved.'
                  : 'Saved. Fill in the empty cards here or on top of the feed.',
        )
    }

    function resize(count: number) {
        const filled = cards.filter(isFilled).length
        const next = Math.max(count, filled)
        setWanted(count < filled ? count : MAX_CARDS)
        setNote(null)
        if (next !== cards.length)
            run(
                () => send('jams', {count: next}),
                next < cards.length ? 'Empty cards are removed.' : 'Saved.',
            )
    }

    function remove(card: MusicCard) {
        if (!mayRemove(card)) return
        run(
            () => send('card', {id: card.id, remove: true}),
            'The music card is removed.',
        )
    }

    return (
        <section>
            <h2>Jams</h2>
            <fieldset>
                <label>
                    <input
                        type="checkbox"
                        checked={on}
                        onChange={(e) => turn(e.target.checked)}
                    />
                    Bring me new bands too
                </label>
            </fieldset>
            <p className="meta">
                Every music card is its own taste and brings one jam a day: a
                video from YouTube, mostly by a band you don't know yet.
            </p>
            {on && (
                <>
                    <label className="line">
                        Number of music cards
                        <select
                            value={tooMany > 0 ? wanted : cards.length}
                            onChange={(e) => resize(Number(e.target.value))}
                        >
                            {Array.from({length: MAX_CARDS}, (_, i) => (
                                <option key={i}>{i + 1}</option>
                            ))}
                        </select>
                    </label>
                    {tooMany > 0 && (
                        <div role="alert" className="ask">
                            <p>
                                You have {cards.length} filled cards. Which{' '}
                                {tooMany > 1 ? tooMany : 'one'} should go?
                                Remove {tooMany > 1 ? 'them' : 'it'} here.
                            </p>
                            <button onClick={() => setWanted(MAX_CARDS)}>
                                Keep them all
                            </button>
                        </div>
                    )}
                    {music.silent && (
                        <p className="ask">
                            The last posts came without jams. {PROMPT_HINT} A
                            scheduled job has its own copy of it.
                        </p>
                    )}
                    <ol className="mycards">
                        {cards.map((card) => (
                            <li key={card.id}>
                                <div className="row">
                                    <p>
                                        {isFilled(card)
                                            ? card.tags.join(' · ')
                                            : 'Empty'}
                                    </p>
                                    {open !== card.id && (
                                        <button
                                            onClick={() => {
                                                setNote(null)
                                                setOpen(card.id)
                                            }}
                                        >
                                            {isFilled(card)
                                                ? 'Change'
                                                : 'Fill in'}
                                        </button>
                                    )}
                                    {open !== card.id &&
                                        (cards.length > 1 ||
                                            isFilled(card)) && (
                                            <button
                                                onClick={() => remove(card)}
                                            >
                                                Remove
                                            </button>
                                        )}
                                </div>
                                {isFilled(card) && (
                                    <p className="meta">
                                        {statusText(music.status[card.id])}
                                    </p>
                                )}
                                {open === card.id && (
                                    <CardForm
                                        card={card}
                                        canRemove={false}
                                        onCancel={() => setOpen('')}
                                        onDone={(now, text) => {
                                            onChange(now)
                                            setNote({text})
                                            setOpen('')
                                        }}
                                    />
                                )}
                            </li>
                        ))}
                    </ol>
                </>
            )}
            {note && (
                <p role="status" className={note.bad ? 'error' : 'good'}>
                    {note.text}
                </p>
            )}
        </section>
    )
}
