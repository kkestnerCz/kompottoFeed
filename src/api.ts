export class ApiError extends Error {
    status: number
    constructor(status: number, message: string) {
        super(message)
        this.status = status
    }
}

async function read<T>(response: Response): Promise<T> {
    const data = await response.json().catch(() => null)
    if (!response.ok || data === null) {
        throw new ApiError(
            response.status,
            data?.error ?? 'The server gave a strange answer.',
        )
    }
    return data as T
}

function address(action: string, params: Record<string, string> = {}) {
    return `./api/index.php?${new URLSearchParams({do: action, ...params})}`
}

// Some hosts change the cache headers, and then old likes and posts come back.
// "no-store" skips the browser's cache, the time skips one on the way.
export async function get<T>(
    action: string,
    params?: Record<string, string>,
): Promise<T> {
    const url = address(action, {...params, t: String(Date.now())})
    return read<T>(await fetch(url, {cache: 'no-store'}))
}

// keepalive lets the last change finish even when the app is being closed.
export async function post<T>(action: string, body: object = {}): Promise<T> {
    const json = JSON.stringify(body)
    return read<T>(
        await fetch(address(action), {
            method: 'POST',
            headers: {'Content-Type': 'application/json', 'X-Kompotto': '1'},
            body: json,
            keepalive: json.length < 50_000,
        }),
    )
}

export const photoUrl = (id: string) => address('photo', {id})

export const message = (error: unknown) =>
    error instanceof ApiError
        ? error.message
        : 'No connection. Check your internet and try again.'
