import {useCallback, useEffect, useMemo, useRef, useState} from 'react'
import {ApiError, get, message, post} from './api.ts'
import {Card} from './Card.tsx'
import {topicTints} from './theme.ts'
import type {LastEnd, Page, Place, Post, View} from './types.ts'

const VIEWS: {id: View; name: string}[] = [
    {id: 'feed', name: 'Feed'},
    {id: 'unrated', name: 'Not rated'},
    {id: 'saved', name: 'In the jar'},
]
const LONG_AWAY = 3 * 60 * 60 * 1000
// So many cards are drawn at once. Even, for the two columns on a tablet.
const BATCH = 12

interface Props {
    onSettings: () => void
    onLogout: () => void
}

export function Feed({onSettings, onLogout}: Props) {
    const [view, setView] = useState<View>('feed')
    const [topic, setTopic] = useState('')
    const [topics, setTopics] = useState<string[]>([])
    const [posts, setPosts] = useState<Post[]>([])
    // A page has whole days, so not all of its cards are drawn right away.
    const [drawn, setDrawn] = useState(BATCH)
    const waiting = posts.length > drawn
    const [next, setNext] = useState<string | null>(null)
    const [state, setState] = useState<'loading' | 'ready' | 'failed'>(
        'loading',
    )
    const [error, setError] = useState('')
    const [place, setPlace] = useState<Place | null>(null)
    const [lastEnd, setLastEnd] = useState<LastEnd | null>(null)
    // Set once the older posts are shown too: the end they go up to.
    const [older, setOlder] = useState('')
    const [target, setTarget] = useState('')
    const [visit, setVisit] = useState(0)
    // One song at a time: starting another one takes the player away here.
    const [playing, setPlaying] = useState('')
    const request = useRef(0)
    const loaded = useRef(0)
    // The card Continue jumped to. The posts above it were not seen.
    const resumedAt = useRef('')
    const end = useRef<HTMLDivElement>(null)
    const bottomLogged = useRef(false)

    const load = useCallback(
        async (before: string, through = '', upTo = '') => {
            const mine = ++request.current
            setState('loading')
            try {
                const page = await get<Page>('feed', {
                    view,
                    topic,
                    before,
                    through,
                    older: upTo,
                })
                if (mine !== request.current) return
                loaded.current = mine
                setTopics(page.topics)
                if (before || upTo) {
                    setPosts((old) => [...old, ...page.posts])
                } else {
                    setPosts(page.posts)
                    setPlace(page.place ?? null)
                    setLastEnd(page.end ?? null)
                }
                setNext(page.next)
                setState('ready')
            } catch (e) {
                if (mine !== request.current) return
                if (e instanceof ApiError && e.status === 401) onLogout()
                setError(message(e))
                setState('failed')
            }
        },
        [view, topic, onLogout],
    )

    useEffect(() => {
        bottomLogged.current = false
        resumedAt.current = ''
        window.scrollTo(0, 0)
        // Loading is the point of this effect: the list follows the filters.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setOlder('')
        setDrawn(BATCH)
        setPlaying('')
        load('')
    }, [load, visit])

    // On a Home Screen the app wakes up with the posts of the last visit.
    useEffect(() => {
        let left = Date.now()
        const turn = () => {
            if (document.visibilityState === 'hidden') left = Date.now()
            else if (Date.now() - left > LONG_AWAY) setVisit((v) => v + 1)
        }
        document.addEventListener('visibilitychange', turn)
        return () => document.removeEventListener('visibilitychange', turn)
    }, [])

    // Draw more well before the end, so the scrolling never stops. The next
    // page is loaded once there is nothing left to draw.
    useEffect(() => {
        const mark = end.current
        if (!mark || (!waiting && state !== 'ready')) return
        const watcher = new IntersectionObserver(
            ([entry]) => {
                if (!entry.isIntersecting) return
                if (waiting) setDrawn(drawn + BATCH)
                else if (next) load(next, '', older)
            },
            {rootMargin: '1500px'},
        )
        watcher.observe(mark)
        return () => watcher.disconnect()
    }, [state, next, older, load, drawn, waiting])

    // Reaching the real end is worth knowing: these posts won't come back in
    // the feed, and the AI should bring more.
    useEffect(() => {
        const mark = end.current
        if (!mark || state !== 'ready' || waiting || next || !posts.length)
            return
        const watcher = new IntersectionObserver(([entry]) => {
            if (!entry.isIntersecting || bottomLogged.current) return
            // Right after a switch the posts still belong to the last list.
            if (loaded.current !== request.current) return
            bottomLogged.current = true
            const from = posts.findIndex((p) => p.id === resumedAt.current)
            const newest = posts
                .slice(Math.max(from, 0))
                .reduce((a, b) => (b.added > a.added ? b : a))
            post('event', {
                type: 'bottom',
                view,
                topic,
                seen: posts.length,
                newest: newest.id,
            }).catch(() => (bottomLogged.current = false))
        })
        watcher.observe(mark)
        return () => watcher.disconnect()
    }, [state, next, posts, waiting, view, topic])

    // Remember the first card still on the screen.
    useEffect(() => {
        if (view !== 'feed' || topic) return
        let timer = 0
        let stored = ''
        const store = () => {
            clearTimeout(timer)
            timer = 0
            if (window.scrollY < 300) return
            // A strip still peeking out under the top bar doesn't count.
            const bar = document.querySelector('.top')!
            const edge = bar.getBoundingClientRect().bottom + 80
            const id = [
                ...document.querySelectorAll<HTMLElement>('article'),
            ].find((c) => c.getBoundingClientRect().bottom > edge)?.dataset.id
            if (!id || id === stored) return
            stored = id
            post('event', {type: 'place', id}).catch(() => (stored = ''))
        }
        const remember = () => {
            clearTimeout(timer)
            timer = window.setTimeout(store, 1000)
        }
        const leave = () => {
            if (timer && document.visibilityState === 'hidden') store()
        }
        window.addEventListener('scroll', remember, {passive: true})
        document.addEventListener('visibilitychange', leave)
        return () => {
            clearTimeout(timer)
            window.removeEventListener('scroll', remember)
            document.removeEventListener('visibilitychange', leave)
        }
    }, [view, topic])

    useEffect(() => {
        const at = posts.findIndex((p) => p.id === target)
        if (at < 0) return
        // With cards below it too, or it couldn't scroll up to the top.
        if (waiting && drawn < at + BATCH) {
            // eslint-disable-next-line react-hooks/set-state-in-effect
            setDrawn(at + BATCH)
            return
        }
        document.querySelector(`[data-id="${target}"]`)?.scrollIntoView()
        setTarget('')
    }, [target, posts, drawn, waiting])

    async function resume() {
        if (!place) return
        if (!posts.some((p) => p.id === place.id))
            await load('', place.added.slice(0, 10))
        resumedAt.current = place.id
        setPlace(null)
        setTarget(place.id)
    }

    function showOlder(end: LastEnd) {
        setOlder(end.newest)
        load('', '', end.newest)
    }

    const change = useCallback(
        (id: string, patch: Partial<Post>) =>
            setPosts((all) =>
                all.map((p) => (p.id === id ? {...p, ...patch} : p)),
            ),
        [],
    )

    const tints = useMemo(() => topicTints(topics), [topics])
    const canResume = place && view === 'feed' && !topic && posts.length > 0
    const fresh = posts.filter((p) => place && p.added > place.at).length
    const reached = view === 'feed' && !canResume ? lastEnd : null
    const cards = posts.slice(0, drawn)
    const seen = older ? cards.filter((p) => p.added <= older) : []
    const unseen = older ? cards.filter((p) => p.added > older) : cards

    return (
        <>
            <header className="top">
                <div className="row">
                    <a className="logo" href="./">
                        Kompotto
                    </a>
                    <nav aria-label="Lists">
                        {VIEWS.map((v) => (
                            <button
                                key={v.id}
                                className={`to-${v.id}`}
                                aria-pressed={view === v.id}
                                onClick={() => setView(v.id)}
                            >
                                {v.name}
                            </button>
                        ))}
                    </nav>
                    <button className="gear" onClick={onSettings}>
                        Settings
                    </button>
                </div>
                {topics.length > 1 && (
                    <div className="topics" role="group" aria-label="Mood">
                        {['', ...topics].map((t) => (
                            <button
                                key={t}
                                data-tint={tints.get(t)}
                                aria-pressed={topic === t}
                                onClick={() => setTopic(t)}
                            >
                                {t || 'Everything'}
                            </button>
                        ))}
                    </div>
                )}
            </header>
            <main className="feed">
                {canResume && (
                    <div className="resume">
                        {fresh > 0 && <span>{fresh} new</span>}
                        <button className="main" onClick={resume}>
                            Continue where I stopped
                        </button>
                        <button onClick={() => setPlace(null)}>
                            Start from the top
                        </button>
                    </div>
                )}
                {reached && (posts.length > 0 || state === 'ready') && (
                    <p className="note">
                        You reached the end on {when(reached.at)}.{' '}
                        {unseen.length
                            ? 'New since then:'
                            : 'Nothing new here since then.'}
                    </p>
                )}
                <div className="cards">
                    {unseen.map((p) => (
                        <Card
                            key={p.id}
                            post={p}
                            tint={tints.get(p.topic)}
                            playing={playing === p.id}
                            onChange={change}
                            onPlay={setPlaying}
                        />
                    ))}
                </div>
                {seen.length > 0 && (
                    <>
                        <h2 className="note">Posts you have already seen</h2>
                        <div className="cards">
                            {seen.map((p) => (
                                <Card
                                    key={p.id}
                                    post={p}
                                    tint={tints.get(p.topic)}
                                    playing={playing === p.id}
                                    onChange={change}
                                    onPlay={setPlaying}
                                />
                            ))}
                        </div>
                    </>
                )}
                <div ref={end} className="end" role="status">
                    {state === 'loading' && 'Loading…'}
                    {state === 'failed' && (
                        <>
                            <p className="error">{error}</p>
                            <button onClick={() => load(next ?? '', '', older)}>
                                Try again
                            </button>
                        </>
                    )}
                    {state === 'ready' && !waiting && !next && (
                        <End
                            view={view}
                            topic={topic}
                            empty={!posts.length}
                            onOlder={
                                view === 'feed' && lastEnd && !older
                                    ? () => showOlder(lastEnd)
                                    : undefined
                            }
                            onView={(v) => {
                                setTopic('')
                                setView(v)
                            }}
                        />
                    )}
                </div>
            </main>
        </>
    )
}

const when = (at: string) =>
    new Date(at).toLocaleString([], {dateStyle: 'medium', timeStyle: 'short'})

function End(props: {
    view: View
    topic: string
    empty: boolean
    onOlder?: () => void
    onView: (view: View) => void
}) {
    const {view, topic, empty, onOlder, onView} = props
    if (empty && view === 'saved')
        return <p>Nothing here yet. Tap Save on a post to keep it.</p>
    if (empty && view === 'unrated' && !topic)
        return <p>You have rated everything.</p>
    if (empty && !topic && !onOlder)
        return (
            <p>
                The jar is empty. Let your AI fill it, or add a posts file in
                Settings.
            </p>
        )
    return (
        <>
            {!onOlder && <p>That's the bottom of the jar.</p>}
            {onOlder && !empty && <p>That's everything new.</p>}
            {onOlder && (
                <button className="main" onClick={onOlder}>
                    Show older posts
                </button>
            )}
            {(view !== 'feed' || topic) && (
                <button onClick={() => onView('feed')}>Back to the feed</button>
            )}
            {view !== 'unrated' && (
                <button onClick={() => onView('unrated')}>
                    Posts I haven't rated
                </button>
            )}
            {view !== 'saved' && (
                <button onClick={() => onView('saved')}>Saved posts</button>
            )}
        </>
    )
}
