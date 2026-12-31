// Last step of the build: adds the licences of the fonts and makes sure nothing
// private is inside dist/.
import {readFileSync, readdirSync, writeFileSync} from 'node:fs'

const {dependencies} = JSON.parse(readFileSync('package.json', 'utf8'))
writeFileSync(
    'dist/font-licenses.txt',
    Object.keys(dependencies)
        .filter((name) => name.startsWith('@fontsource'))
        .map((name) => readFileSync(`node_modules/${name}/LICENSE`, 'utf8'))
        .join('\n\n----------\n\n'),
)

const bad = readdirSync('dist', {recursive: true}).filter((f) =>
    /(^|\/)(config\.php|setup-code\.php|data-)/.test(f),
)
if (bad.length) {
    console.error('Private files in dist/:', bad.join(', '))
    process.exit(1)
}
console.log('dist/ is ready. Upload everything in it, also .htaccess.')
