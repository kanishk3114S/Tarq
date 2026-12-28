import js from '@eslint/js';
import a11y from 'eslint-plugin-jsx-a11y';
import react from 'eslint-plugin-react';
import hooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import { documentedExports, noLiteralCopy, noRawValues } from './infra/eslint/rules.js';

const tarq = {
  rules: { 'no-raw-values': noRawValues, 'no-literal-copy': noLiteralCopy, 'documented-exports': documentedExports },
};

export default [
  {
    ignores: [
      '**/node_modules/',
      '**/dist/',
      '**/dist-*/',
      '**/.venv/',
      '**/.vite/',
      'e2e/test-results/',
      'e2e/playwright-report/',
      // Written by an editor extension on this computer. Git ignores it too.
      '.github/modernize/',
    ],
  },
  js.configs.recommended,
  {
    files: ['**/*.{js,jsx,mjs}'],
    languageOptions: { ecmaVersion: 2024, sourceType: 'module', globals: globals.node },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' }],
      'no-empty': ['error', { allowEmptyCatch: false }],
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'prefer-const': 'error',
    },
  },
  {
    files: ['services/api/src/**'],
    plugins: { tarq },
    rules: { 'no-console': 'error', 'tarq/documented-exports': 'error' },
  },
  // Parts of these files run inside the page.
  {
    files: ['e2e/**', 'infra/scripts/lighthouse.mjs'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  {
    files: ['infra/scripts/mongo-init.js'],
    languageOptions: { globals: { db: 'readonly', rs: 'readonly', quit: 'readonly' } },
  },
  { files: ['apps/web/src/lib/**'], plugins: { tarq }, rules: { 'tarq/documented-exports': 'error' } },
  {
    files: ['apps/web/{src,test}/**/*.{js,jsx}'],
    plugins: { react, 'react-hooks': hooks, 'jsx-a11y': a11y, tarq },
    languageOptions: {
      globals: { ...globals.browser, __DEV_PAGES__: 'readonly' },
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    settings: { react: { version: 'detect' } },
    rules: {
      ...react.configs.flat.recommended.rules,
      ...react.configs.flat['jsx-runtime'].rules,
      ...hooks.configs.recommended.rules,
      ...a11y.flatConfigs.recommended.rules,
      'react/prop-types': 'off',
      'react/no-danger': 'error',
      'react/jsx-no-target-blank': 'error',
      'no-console': 'error',
    },
  },
  {
    files: ['apps/web/src/**/*.{js,jsx}'],
    plugins: { tarq },
    rules: { 'tarq/no-raw-values': 'error', 'tarq/no-literal-copy': 'error' },
  },
  // React Three Fiber elements have their own attributes.
  { files: ['apps/web/src/features/landing/HeroScene.jsx'], rules: { 'react/no-unknown-property': 'off' } },
];
