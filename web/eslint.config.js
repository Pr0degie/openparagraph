// ESLint 9 reads this "flat" config; the old `eslint . --ext .ts` call had
// nothing to read and failed. Type-aware rules are left out on purpose: `tsc`
// (strict) already runs in `pnpm build`, this is for what tsc does not flag.
import tsPlugin from '@typescript-eslint/eslint-plugin'

export default [
  { ignores: ['dist/**', 'archive/**', 'node_modules/**'] },
  ...tsPlugin.configs['flat/recommended'].map((config) => ({
    ...config,
    files: ['src/**/*.ts', 'tests/**/*.ts', 'vite.config.ts'],
  })),
]
