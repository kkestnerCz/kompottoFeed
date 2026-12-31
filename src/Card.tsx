import {memo, useEffect, useRef, useState} from 'react'
import {message, photoUrl, post as send} from './api.ts'
import type {Mark, Post} from './types.ts'

const LIKE_REASONS = [
    'topic',
    'this exact subject',
    'author',
    'website',
    'photos',
    'writing',
    'I want to try this',
]
const DISLIKE_REASONS = [
    'boring',
    'wrong topic',
    'not this exact subject',
    'too shallow',
    'too hard',
    'looks like AI',
    'selling something',
    'seen it before',
    'author',
    'website',
]
// Only what fits any music, also without a singer or guitars. What is special
// about one song comes from the AI, in its traits.
const SONG_REASONS = [
    'mood',
    'energy',
    'melody',
    'rhythm',
    'sound',
    'this artist',
    'this style',
    'I know it already',
]
const SONG_DISLIKE_REASONS = [
    ...SONG_REASONS,
    'too slow',
    'too hectic',
    'too polished',
    'too rough',
    'too mainstream',
]
const BLANK: Mark = {verdict: '', stars: 0, reasons: [], note: ''}

interface Props {
    post: Post
    tint?: number
    playing: boolean
    onChange: (id: string, patch: Partial<Post>) => void
    /** Starts this song, or stops the one that plays when the id is ''. */
    onPlay: (id: string) => void
}

export const Card = memo(function Card(props: Props) {
    const {post, tint, playing, onChange, onPlay} = props
    const song = post.kind === 'music'
    const [mark, setMark] = useState<Mark>(post.mark ?? BLANK)
    const [open, setOpen] = useState(false)
    const [error, setError] = useState('')
    const unsent = useRef<Mark | null>(null)
    const timer = useRef(0)
    const queue = useRef(Promise.resolve())
    const leftAt = useRef(0)

    function flush() {
        clearTimeout(timer.current)
        const value = unsent.current
        if (!value) return
        unsent.current = null
        // One after another, so an older answer never wins.
        queue.current = queue.current.then(async () => {
            try {
                await send('mark', {id: post.id, ...value})
                setError('')
            } catch (e) {
                setError(`Not saved. ${message(e)}`)
            }
        })
    }

    function change(patch: Partial<Mark>, wait = 0) {
        const value = {...mark, ...patch}
        setMark(value)
        onChange(post.id, {mark: value.verdict ? value : null})
        unsent.current = value
        clearTimeout(timer.current)
        if (wait) timer.current = window.setTimeout(flush, wait)
        else flush()
    }

    // A note still being typed is sent when the app closes or the card goes.
    const latestFlush = useRef(flush)
    useEffect(() => {
        latestFlush.current = flush
    })
    useEffect(() => {
        const leave = () => {
            if (document.visibilityState === 'hidden') latestFlush.current()
        }
        const back = () => {
            if (document.visibilityState !== 'visible' || !leftAt.current)
                return
            const seconds = Math.round((Date.now() - leftAt.current) / 1000)
            leftAt.current = 0
            send('event', {type: 'back', id: post.id, seconds}).catch(() => {})
        }
        document.addEventListener('visibilitychange', leave)
        document.addEventListener('visibilitychange', back)
        return () => {
            document.removeEventListener('visibilitychange', leave)
            document.removeEventListener('visibilitychange', back)
            latestFlush.current()
        }
    }, [post.id])

    function vote(verdict: 'like' | 'dislike') {
        if (mark.verdict === verdict) {
            setOpen(false)
            change(BLANK)
        } else {
            setOpen(true)
            change({...BLANK, verdict})
        }
    }

    async function toggleSave() {
        const saved = !post.saved
        onChange(post.id, {saved})
        try {
            await send('save', {id: post.id, saved})
            setError('')
        } catch (e) {
            onChange(post.id, {saved: !saved})
            setError(`Not saved. ${message(e)}`)
        }
    }

    function opened() {
        leftAt.current = Date.now()
        if (playing) onPlay('')
        send('event', {type: 'open', id: post.id}).catch(() => {})
    }

    // A band often has a channel of the same name.
    const facts = [post.author, post.source, post.published, post.effort]
    const link = {
        href: post.url,
        target: '_blank',
        rel: 'noopener noreferrer',
        onClick: opened,
    }

    return (
        <article
            data-id={post.id}
            data-tint={tint}
            className={song ? 'song' : undefined}
        >
            {playing ? (
                <Player post={post} />
            ) : song ? (
                <div className="photo">
                    <Photo post={post} />
                    <button
                        className="play"
                        aria-label={`Play ${post.title}`}
                        onClick={() => onPlay(post.id)}
                    >
                        <span>Play</span>
                    </button>
                </div>
            ) : (
                <a {...link} className="photo" tabIndex={-1} aria-hidden="true">
                    <Photo post={post} />
                </a>
            )}
            <div className="text">
                <p className="kicker">{post.topic}</p>
                <h2>
                    <a {...link}>{post.title}</a>
                </h2>
                {post.summary && <p>{post.summary}</p>}
                <p className="meta">
                    {[...new Set(facts)].filter(Boolean).join(' · ')}
                </p>
                {post.why && <p className="meta">Picked because: {post.why}</p>}
                {song && (
                    <a {...link} className="button quiet">
                        Open on YouTube
                    </a>
                )}
                <div className="actions">
                    <button
                        className="like"
                        aria-pressed={mark.verdict === 'like'}
                        onClick={() => vote('like')}
                    >
                        Like
                    </button>
                    <button
                        className="dislike"
                        aria-pressed={mark.verdict === 'dislike'}
                        onClick={() => vote('dislike')}
                    >
                        Dislike
                    </button>
                    <button
                        className="save"
                        aria-pressed={post.saved}
                        onClick={toggleSave}
                    >
                        {post.saved ? 'Saved' : 'Save'}
                    </button>
                </div>
                {error && (
                    <p role="alert" className="error">
                        {error}{' '}
                        {mark.verdict && (
                            <button onClick={() => change({})}>
                                Try again
                            </button>
                        )}
                    </p>
                )}
                {mark.verdict && !open && (
                    <button className="quiet" onClick={() => setOpen(true)}>
                        {summary(mark)}
                    </button>
                )}
                {mark.verdict && open && (
                    <Why
                        post={post}
                        mark={mark}
                        onChange={change}
                        onClose={() => {
                            flush()
                            setOpen(false)
                        }}
                    />
                )}
            </div>
        </article>
    )
})

function summary({stars, reasons, note}: Mark) {
    const parts = [stars ? '★'.repeat(stars) : '', ...reasons, note]
    return parts.filter(Boolean).join(' · ') || 'Say why'
}

/**
 * The official player. It needs to know which website it is on, so here the
 * browser may send the origin. The secret folder name stays out of it.
 */
function Player({post}: {post: Post}) {
    const video = new URL(post.url).searchParams.get('v')
    return (
        <iframe
            className="player"
            title={post.title}
            src={`https://www.youtube.com/embed/${video}?autoplay=1&playsinline=1&rel=0`}
            referrerPolicy="strict-origin-when-cross-origin"
            allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
        />
    )
}

function Photo({post}: {post: Post}) {
    const song = post.kind === 'music'
    // First our own small copy, then the original, then just the title. A song
    // skips the original: nothing is loaded from YouTube before a tap on Play.
    const sources = post.photo
        ? [
              photoUrl(post.id),
              ...(post.photo.startsWith('https:') && !song ? [post.photo] : []),
          ]
        : []
    const [attempt, setAttempt] = useState(0)
    if (attempt >= sources.length)
        return <span className="nophoto">{!song && post.title}</span>
    return (
        <img
            src={sources[attempt]}
            alt=""
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setAttempt(attempt + 1)}
        />
    )
}

function questions({kind}: Post, like: boolean) {
    if (kind === 'music')
        return like
            ? {common: SONG_REASONS, example: 'Same mood, but a smaller band…'}
            : {
                  common: SONG_DISLIKE_REASONS,
                  example: 'I would rather hear…',
              }
    return like
        ? {common: LIKE_REASONS, example: 'Same, but about a different car…'}
        : {common: DISLIKE_REASONS, example: 'I would rather see…'}
}

function Why(props: {
    post: Post
    mark: Mark
    onChange: (patch: Partial<Mark>, wait?: number) => void
    onClose: () => void
}) {
    const {post, mark, onChange, onClose} = props
    const like = mark.verdict === 'like'
    const {common, example} = questions(post, like)
    // A reason that was renamed since can still be unticked.
    const reasons = new Set([
        ...(post.traits ?? []),
        ...common,
        ...mark.reasons,
    ])
    const toggle = (reason: string) =>
        onChange({
            reasons: mark.reasons.includes(reason)
                ? mark.reasons.filter((r) => r !== reason)
                : [...mark.reasons, reason],
        })
    return (
        <div className="why">
            {like && (
                <div role="group" aria-label="How much" className="stars">
                    {[1, 2, 3, 4, 5].map((n) => (
                        <button
                            key={n}
                            aria-label={`${n} of 5 stars`}
                            aria-pressed={mark.stars === n}
                            className={n <= mark.stars ? 'on' : ''}
                            onClick={() =>
                                onChange({stars: mark.stars === n ? 0 : n})
                            }
                        >
                            {n <= mark.stars ? '★' : '☆'}
                        </button>
                    ))}
                </div>
            )}
            <fieldset>
                <legend>
                    {like ? 'What do you like?' : 'Why not?'} (optional)
                </legend>
                {[...reasons].map((reason) => (
                    <label key={reason}>
                        <input
                            type="checkbox"
                            checked={mark.reasons.includes(reason)}
                            onChange={() => toggle(reason)}
                        />
                        {reason}
                    </label>
                ))}
            </fieldset>
            <label htmlFor={`note-${post.id}`}>Tell your AI more</label>
            <textarea
                id={`note-${post.id}`}
                rows={2}
                maxLength={500}
                placeholder={example}
                value={mark.note}
                onChange={(e) => onChange({note: e.target.value}, 800)}
            />
            <button className="main" onClick={onClose}>
                Done
            </button>
        </div>
    )
}
