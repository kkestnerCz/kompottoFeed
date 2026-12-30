// Remembers, on this device only, where the reader stopped.
// A post id survives new posts above it, a scroll position would not.

const PLACE = 'kompotto-place'
const VISIT = 'kompotto-newest'

export interface Place {
    id: string
    day: string
}

export function readPlace(): Place | null {
    try {
        const place = JSON.parse(localStorage.getItem(PLACE) ?? 'null')
        return typeof place?.id === 'string' && typeof place?.day === 'string'
            ? place
            : null
    } catch {
        return null
    }
}

export function savePlace(place: Place) {
    try {
        localStorage.setItem(PLACE, JSON.stringify(place))
    } catch {
        // Private browsing: the feed works, it just won't remember.
    }
}

/** Returns the newest post time of the last visit and stores the new one. */
export function swapNewest(newest: string): string {
    try {
        const last = localStorage.getItem(VISIT) ?? ''
        if (newest > last) localStorage.setItem(VISIT, newest)
        return last
    } catch {
        return ''
    }
}
