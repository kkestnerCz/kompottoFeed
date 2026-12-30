export type Verdict = 'like' | 'dislike' | ''

export interface Mark {
    verdict: Verdict
    stars: number
    reasons: string[]
    note: string
}

export interface Post {
    id: string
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

export interface Page {
    posts: Post[]
    next: string | null
    topics: string[]
}

export interface Settings {
    perDay: number
    similarDays: number
    surprises: number
    packs: string[]
    sites: string[]
    wishes: string
    never: string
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
