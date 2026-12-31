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
const BLANK: Mark = {verdict: '', stars: 0, reasons: [], note: ''}

interface Props {
    post: Post
    tint?: number
    onChange: (id: string, patch: Partial<Post>) => void
}

export const Card = memo(function Card({post, tint, onChange}: Props) {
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
        send('event', {type: 'open', id: post.id}).catch(() => {})
    }

    const link = {
        href: post.url,
        target: '_blank',
        rel: 'noopener noreferrer',
        onClick: opened,
    }

    return (
        <article data-id={post.id} data-tint={tint}>
            <a {...link} className="photo" tabIndex={-1} aria-hidden="true">
                <Photo post={post} />
            </a>
            <div className="text">
                <p className="kicker">{post.topic}</p>
                <h2>
                    <a {...link}>{post.title}</a>
                </h2>
                {post.summary && <p>{post.summary}</p>}
                <p className="meta">
                    {[post.author, post.source, post.published, post.effort]
                        .filter(Boolean)
                        .join(' · ')}
                </p>
                {post.why && <p className="meta">Picked because: {post.why}</p>}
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
                        id={post.id}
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

function Photo({post}: {post: Post}) {
    // First our own small copy, then the original, then just the title.
    const sources = post.photo
        ? [
              photoUrl(post.id),
              ...(post.photo.startsWith('https:') ? [post.photo] : []),
          ]
        : []
    const [attempt, setAttempt] = useState(0)
    if (attempt >= sources.length)
        return <span className="nophoto">{post.title}</span>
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

function Why(props: {
    id: string
    mark: Mark
    onChange: (patch: Partial<Mark>, wait?: number) => void
    onClose: () => void
}) {
    const {id, mark, onChange, onClose} = props
    const like = mark.verdict === 'like'
    // A reason that was renamed since can still be unticked.
    const reasons = new Set([
        ...(like ? LIKE_REASONS : DISLIKE_REASONS),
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
            <label htmlFor={`note-${id}`}>Tell your AI more</label>
            <textarea
                id={`note-${id}`}
                rows={2}
                maxLength={500}
                placeholder={
                    like
                        ? 'Same, but about a different car…'
                        : 'I would rather see…'
                }
                value={mark.note}
                onChange={(e) => onChange({note: e.target.value}, 800)}
            />
            <button className="main" onClick={onClose}>
                Done
            </button>
        </div>
    )
}
