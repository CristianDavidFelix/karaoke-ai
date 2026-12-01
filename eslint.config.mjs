import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import prettier from 'eslint-config-prettier';
import globals from 'globals';

export default tseslint.config(
  {
    ignores: ['**/node_modules/**', '**/dist/**', 'electron/renderer/**', 'ai-services/**'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      // `_name` marks a value that is deliberately unused
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_', ignoreRestSiblings: true },
      ],
      // best-effort cleanup (closing audio nodes, sockets) ignores errors on purpose
      'no-empty': ['error', { allowEmptyCatch: true }],
      // reported, but not a CI failure: tightening these types is ongoing work
      '@typescript-eslint/no-explicit-any': 'warn',
    },
  },
  {
    // the backend loads some modules lazily inside route handlers
    files: ['backend/src/**/*.ts'],
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
  {
    files: ['frontend/src/**/*.{ts,tsx}'],
    languageOptions: { globals: globals.browser },
    plugins: { 'react-hooks': reactHooks },
    rules: reactHooks.configs.recommended.rules,
  },
  {
    files: ['backend/src/**/*.ts'],
    languageOptions: { globals: globals.node },
  },
  {
    // CommonJS: Electron main/preload, setup scripts, self-checks
    files: ['**/*.js', '**/*.cjs'],
    languageOptions: { sourceType: 'commonjs', globals: globals.node },
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
  {
    files: ['frontend/*.{js,ts}', 'frontend/vite.config.ts'],
    languageOptions: { globals: globals.node },
  },
  prettier,
);
