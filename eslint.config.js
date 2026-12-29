import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/** Forbid imports that would break the dependency rules in docs/architecture.md. */
const boundary = (files, forbidden) => ({
  files,
  rules: {
    'no-restricted-imports': ['error', { patterns: forbidden }],
  },
});

export default tseslint.config(
  { ignores: ['**/dist/**', '**/coverage/**'] },
  js.configs.recommended,
  tseslint.configs.strict,
  { languageOptions: { globals: globals.node } },
  {
    files: ['apps/editor/src/**/*.{ts,tsx}'],
    languageOptions: { globals: globals.browser },
    plugins: { 'react-hooks': reactHooks },
    rules: reactHooks.configs.recommended.rules,
  },
  boundary(['packages/timeline/src/**'], ['@video-editor/*', 'node:*']),
  boundary(['apps/editor/src/**'], ['@video-editor/media', 'node:*']),
  boundary(['apps/mcp-server/src/**'], ['@video-editor/media', '@video-editor/render']),
);
