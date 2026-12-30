// Last step of the build: makes sure nothing private is inside dist/.
import {readdirSync} from 'node:fs'

const bad = readdirSync('dist', {recursive: true}).filter((f) =>
    /(^|\/)(config\.php|setup-code\.php|data-)/.test(f),
)
if (bad.length) {
    console.error('Private files in dist/:', bad.join(', '))
    process.exit(1)
}
console.log('dist/ is ready. Upload everything in it, also .htaccess.')
