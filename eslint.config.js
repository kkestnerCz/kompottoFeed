import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import prettier from 'eslint-plugin-prettier/recommended'
import tseslint from 'typescript-eslint'

export default tseslint.config(
    {ignores: ['dist', 'local']},
    {
        extends: [js.configs.recommended, ...tseslint.configs.recommended],
        files: ['src/**/*.{ts,tsx}', 'vite.config.ts'],
        languageOptions: {ecmaVersion: 2022, globals: globals.browser},
        plugins: {'react-hooks': reactHooks},
        rules: reactHooks.configs.recommended.rules,
    },
    {
        extends: [js.configs.recommended],
        files: ['dev/**/*.mjs'],
        languageOptions: {globals: {...globals.node, ...globals.browser}},
    },
    prettier,
)
