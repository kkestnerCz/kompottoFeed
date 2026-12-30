import {useCallback, useEffect, useRef, useState} from 'react'
import {ApiError, get, message, post} from './api.ts'
import {Card} from './Card.tsx'
import {readPlace, savePlace, swapNewest} from './place.ts'
import type {Page, Post, View} from './types.ts'

const VIEWS: {id: View; name: string}[] = [
    {id: 'feed', name: 'Feed'},
    {id: 'unrated', name: 'Not rated'},
    {id: 'saved', name: 'In the jar'},
]

interface Props {
    onSettings: () => void
    onLogout: () => void
}

export function Feed({onSettings, onLogout}: Props) {
    const [view, setView] = useState<View>('feed')
    const [topic, setTopic] = useState('')
    const [topics, setTopics] = useState<string[]>([])
    const [posts, setPosts] = useState<Post[]>([])
    const [next, setNext] = useState<string | null>(null)
    const [state, setState] = useState<'loading' | 'ready' | 'failed'>(
        'loading',
    )
    const [error, setError] = useState('')
    const [place, setPlace] = useState(readPlace)
    const [fresh, setFresh] = useState(0)
    const [target, setTarget] = useState('')
    const request = useRef(0)
    const end = useRef<HTMLDivElement>(null)
    const bottomLogged = useRef(false)

    const load = useCallback(
        async (before: string, through = '') => {
            const mine = ++request.current
            setState('loading')
            try {
                const page = await get<Page>('feed', {
                    view,
                    topic,
                    before,
                    through,
                })
                if (mine !== request.current) return null
                setTopics(page.topics)
                setPosts((old) =>
                    before ? [...old, ...page.posts] : page.posts,
                )
                setNext(page.next)
                setState('ready')
                return page
            } catch (e) {
                if (mine !== request.current) return null
                if (e instanceof ApiError && e.status === 401) onLogout()
                setError(message(e))
                setState('failed')
                return null
            }
        },
        [view, topic, onLogout],
    )

    useEffect(() => {
        bottomLogged.current = false
        window.scrollTo(0, 0)
        // Loading is the point of this effect: the list follows the filters.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        load('').then((page) => {
            if (!page?.posts.length || view !== 'feed' || topic) return
            const newest = page.posts.reduce(
                (max, p) => (p.added > max ? p.added : max),
                '',
            )
            const last = swapNewest(newest)
            if (last) setFresh(page.posts.filter((p) => p.added > last).length)
        })
    }, [load, view, topic])

    // Load more well before the end, so the scrolling never stops.
    useEffect(() => {
        const mark = end.current
        if (!mark || state !== 'ready') return
        const watcher = new IntersectionObserver(
            ([entry]) => {
                if (!entry.isIntersecting) return
                if (next) load(next)
            },
            {rootMargin: '1500px'},
        )
        watcher.observe(mark)
        return () => watcher.disconnect()
    }, [state, next, load])

    // Reaching the real end is worth knowing: the AI should bring more.
    useEffect(() => {
        const mark = end.current
        if (!mark || state !== 'ready' || next || !posts.length) return
        const watcher = new IntersectionObserver(([entry]) => {
            if (!entry.isIntersecting || bottomLogged.current) return
            bottomLogged.current = true
            post('event', {
                type: 'bottom',
                view,
                topic,
                seen: posts.length,
            }).catch(() => (bottomLogged.current = false))
        })
        watcher.observe(mark)
        return () => watcher.disconnect()
    }, [state, next, posts.length, view, topic])

    // Remember the first card still on the screen.
    useEffect(() => {
        if (view !== 'feed' || topic) return
        let timer = 0
        const remember = () => {
            clearTimeout(timer)
            timer = window.setTimeout(() => {
                if (window.scrollY < 300) return
                // A strip still peeking out under the top bar doesn't count.
                const bar = document.querySelector('.top')!
                const edge = bar.getBoundingClientRect().bottom + 80
                const card = [
                    ...document.querySelectorAll<HTMLElement>('article'),
                ].find((c) => c.getBoundingClientRect().bottom > edge)
                if (card?.dataset.id && card.dataset.day)
                    savePlace({id: card.dataset.id, day: card.dataset.day})
            }, 250)
        }
        window.addEventListener('scroll', remember, {passive: true})
        return () => {
            clearTimeout(timer)
            window.removeEventListener('scroll', remember)
        }
    }, [view, topic])

    useEffect(() => {
        if (!target) return
        const card = document.querySelector(`[data-id="${target}"]`)
        if (!card) return
        card.scrollIntoView()
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setTarget('')
    }, [target, posts])

    async function resume() {
        if (!place) return
        setPlace(null)
        if (!posts.some((p) => p.id === place.id)) await load('', place.day)
        setTarget(place.id)
    }

    const change = useCallback(
        (id: string, patch: Partial<Post>) =>
            setPosts((all) =>
                all.map((p) => (p.id === id ? {...p, ...patch} : p)),
            ),
        [],
    )

    const canResume = place && view === 'feed' && !topic && posts.length > 0

    return (
        <>
            <header className="top">
                <div className="row">
                    <strong className="logo">Kompotto</strong>
                    <nav aria-label="Lists">
                        {VIEWS.map((v) => (
                            <button
                                key={v.id}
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
                <div className="cards">
                    {posts.map((p) => (
                        <Card key={p.id} post={p} onChange={change} />
                    ))}
                </div>
                <div ref={end} className="end" role="status">
                    {state === 'loading' && 'Loading…'}
                    {state === 'failed' && (
                        <>
                            <p className="error">{error}</p>
                            <button onClick={() => load(next ?? '')}>
                                Try again
                            </button>
                        </>
                    )}
                    {state === 'ready' && !next && (
                        <End
                            view={view}
                            topic={topic}
                            empty={!posts.length}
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

function End(props: {
    view: View
    topic: string
    empty: boolean
    onView: (view: View) => void
}) {
    const {view, topic, empty, onView} = props
    if (empty && view === 'saved')
        return <p>Nothing here yet. Tap Save on a post to keep it.</p>
    if (empty && view === 'unrated' && !topic)
        return <p>You have rated everything.</p>
    if (empty && !topic)
        return (
            <p>
                The jar is empty. Let your AI fill it, or add a posts file in
                Settings.
            </p>
        )
    return (
        <>
            <p>That's the bottom of the jar.</p>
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
