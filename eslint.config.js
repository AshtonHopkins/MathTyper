// @ts-check
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';

/**
 * Layering rule (ADR-0001): `src/core/**` is the pure compiler. It must not
 * import the DOM, React, KaTeX, CodeMirror, or any sibling layer. This is the
 * lint half of the enforcement; `tests/architecture.test.ts` is the other half
 * and catches things lint cannot (e.g. dynamic imports, global usage).
 */
const CORE_FORBIDDEN_PACKAGES = [
  'react',
  'react-dom',
  'react/*',
  'react-dom/*',
  'katex',
  'katex/*',
  '@codemirror/*',
  '@lezer/*',
];

export default tseslint.config(
  {
    // `.venv/**` matters more than it looks: a Python virtualenv in the project
    // root ships vendored JavaScript (pip, torch), and linting it produced 134
    // errors in third-party code — enough to bury a real one. The venv carries
    // its own `.gitignore`, so git never saw it and only ESLint noticed.
    ignores: [
      'dist/**',
      'node_modules/**',
      'coverage/**',
      'playwright-report/**',
      'test-results/**',
      '.venv/**',
      '**/site-packages/**',
      // Tauri generates JavaScript into its Rust build directory.
      'src-tauri/target/**',
      'src-tauri/gen/**',
    ],
  },

  js.configs.recommended,
  ...tseslint.configs.recommended,

  {
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.browser, ...globals.node },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/consistent-type-imports': ['error', { prefer: 'type-imports' }],
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'no-console': ['warn', { allow: ['warn', 'error'] }],
    },
  },

  // --- The layering boundary -------------------------------------------------
  {
    files: ['src/core/**/*.ts'],
    languageOptions: {
      // No browser globals in core: `window`/`document` become undefined names.
      globals: {},
    },
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: CORE_FORBIDDEN_PACKAGES.filter((p) => !p.includes('*')).map((name) => ({
            name,
            message: 'src/core must stay pure — no UI or rendering dependencies. See ADR-0001.',
          })),
          patterns: [
            {
              group: [
                '@codemirror/*',
                '@lezer/*',
                '@ui/*',
                '@editor/*',
                '@render/*',
                '@ai/*',
                '../ui/*',
                '../editor/*',
                '../render/*',
                '../ai/*',
                '../../ui/*',
                '../../editor/*',
                '../../render/*',
                '../../ai/*',
              ],
              message: 'src/core must stay pure — no imports outside core. See ADR-0001.',
            },
          ],
        },
      ],
    },
  },

  // Config files and tooling run in Node.
  {
    files: ['*.config.{js,ts}', 'tools/**/*.{mjs,ts}', 'bench/**/*.ts'],
    languageOptions: { globals: globals.node },
    rules: { 'no-console': 'off' },
  },

  // Tests may reach anywhere and log freely.
  {
    files: ['tests/**/*.{ts,tsx}', 'e2e/**/*.ts', 'src/**/*.test.ts'],
    rules: { 'no-console': 'off', 'no-restricted-imports': 'off' },
  },
);
