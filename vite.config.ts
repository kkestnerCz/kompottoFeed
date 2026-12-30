import {defineConfig} from 'vite'
import react from '@vitejs/plugin-react'

// base './' because nobody knows the name of the folder at build time.
// server/ (PHP, .htaccess, icons) is copied into dist/ as it is.
export default defineConfig({
    base: './',
    publicDir: 'server',
    plugins: [react()],
    server: {
        proxy: {
            '/api': 'http://localhost:8099',
            '/install.php': 'http://localhost:8099',
        },
    },
})
