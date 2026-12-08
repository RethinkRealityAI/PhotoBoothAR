// Deliberately narrow: one rule, as an error. A hooks-order bug once crashed
// the whole guest booth for every event with zero challenges (ChallengeSelector,
// fixed in PR #26), and tsc cannot see that class of bug. Add rules one at a
// time, each green on the whole tree first; React Compiler rules stay off.
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';

// Four existing `eslint-disable-next-line jsx-a11y/...` comments document real
// a11y decisions; ESLint errors on a disable for an unknown rule, so the two
// names are declared here as no-ops until eslint-plugin-jsx-a11y is adopted.
const noop = { meta: { type: 'suggestion', schema: [] }, create: () => ({}) };
const a11yNames = { rules: { 'media-has-caption': noop, 'no-noninteractive-element-interactions': noop } };

export default [
  { ignores: ['dist/**', 'public/**', 'node_modules/**', 'supabase/**', 'hyperframes/**'] },
  {
    files: ['src/**/*.{ts,tsx}'],
    languageOptions: { parser: tseslint.parser, parserOptions: { ecmaFeatures: { jsx: true } } },
    plugins: { 'react-hooks': reactHooks, 'jsx-a11y': a11yNames },
    linterOptions: { reportUnusedDisableDirectives: 'off' },
    rules: { 'react-hooks/rules-of-hooks': 'error' },
  },
];
