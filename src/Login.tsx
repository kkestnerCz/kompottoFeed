import {useState} from 'react'
import type {FormEvent} from 'react'
import {message, post} from './api.ts'

export function Login({onDone}: {onDone: () => void}) {
    const [password, setPassword] = useState('')
    const [error, setError] = useState('')
    const [busy, setBusy] = useState(false)

    async function submit(event: FormEvent) {
        event.preventDefault()
        setBusy(true)
        try {
            await post('login', {password})
            onDone()
        } catch (e) {
            setError(message(e))
            setBusy(false)
        }
    }

    return (
        <main className="narrow">
            <h1>Kompotto</h1>
            <form onSubmit={submit}>
                <label htmlFor="password">Password</label>
                <input
                    id="password"
                    type="password"
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                />
                {error && (
                    <p role="alert" className="error">
                        {error}
                    </p>
                )}
                <button className="main" disabled={busy}>
                    Log in
                </button>
            </form>
        </main>
    )
}
