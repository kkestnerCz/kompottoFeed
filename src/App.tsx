import {useEffect, useState} from 'react'
import {get, message} from './api.ts'
import {Feed} from './Feed.tsx'
import {Login} from './Login.tsx'
import {SettingsView} from './SettingsView.tsx'

type Screen = 'loading' | 'install' | 'login' | 'feed' | 'settings'

export function App() {
    const [screen, setScreen] = useState<Screen>('loading')
    const [error, setError] = useState('')

    useEffect(() => {
        get<{installed: boolean; loggedIn: boolean}>('status')
            .then((status) =>
                setScreen(
                    !status.installed
                        ? 'install'
                        : status.loggedIn
                          ? 'feed'
                          : 'login',
                ),
            )
            .catch((e) => setError(message(e)))
    }, [])

    if (error)
        return (
            <main className="narrow">
                <p role="alert" className="error">
                    {error}
                </p>
                <button onClick={() => location.reload()}>Try again</button>
            </main>
        )
    if (screen === 'loading') return <p className="narrow">Opening the jar…</p>
    if (screen === 'install')
        return (
            <main className="narrow">
                <h1>Kompotto</h1>
                <p>This feed isn't set up yet.</p>
                <a className="button main" href="./install.php">
                    Start the setup
                </a>
            </main>
        )
    if (screen === 'login') return <Login onDone={() => setScreen('feed')} />
    if (screen === 'settings')
        return (
            <SettingsView
                onClose={() => setScreen('feed')}
                onLogout={() => setScreen('login')}
            />
        )
    return (
        <Feed
            onSettings={() => setScreen('settings')}
            onLogout={() => setScreen('login')}
        />
    )
}
