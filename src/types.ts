export type Verdict = 'like' | 'dislike' | ''

export interface Mark {
    verdict: Verdict
    stars: number
    reasons: string[]
    note: string
}

export interface Post {
    id: string
    /** Only jams have these, see docs/format.md. */
    kind?: 'music'
    card?: string
    from?: string
    similar?: string[]
    traits?: string[]
    url: string
    title: string
    summary: string
    topic: string
    subjects: string[]
    photo: string
    author: string
    source: string
    published: string
    effort: string
    why: string
    added: string
    mark: Mark | null
    saved: boolean
}

export type View = 'feed' | 'unrated' | 'saved'

/** The last time the reader reached the end, and the newest post by then. */
export interface LastEnd {
    at: string
    newest: string
}

/** The card the reader stopped at, a post id survives new posts above it. */
export interface Place {
    id: string
    added: string
    at: string
}

export interface Page {
    posts: Post[]
    next: string | null
    topics: string[]
    end?: LastEnd | null
    place?: Place | null
    music: Music
}

/** One taste. With at least one tag it brings one jam a day. */
export interface MusicCard {
    id: string
    tags: string[]
    goodBands: string
    badBands: string
    fame: string[]
    avoid: string
}

export interface Music {
    on: boolean
    cards: MusicCard[]
}

export interface Settings {
    perDay: number
    similarDays: number
    surprises: number
    packs: string[]
    sites: string[]
    wishes: string
    never: string
    music: Music
}

export interface SiteReport {
    status: 'works' | 'no photos' | 'blocked'
    note: string
    at: string
}

export interface Pack {
    id: string
    name: string
    sites: string[]
}

export interface ImportResult {
    added: number
    duplicates: string[]
    rejected: {number: number; title: string; reason: string}[]
}
