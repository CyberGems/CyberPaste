import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

// Focused guard for the React frontend: TypeScript already checks the rest of
// the tree, and these two rules catch hook mistakes the compiler cannot see.
// The React Compiler rules are not enabled yet: they are their own migration.
export default tseslint.config(
  {
    ignores: ['dist/**', 'node_modules/**', 'src-tauri/**', 'artifacts/**'],
  },
  {
    files: ['frontend/src/**/*.{ts,tsx}'],
    languageOptions: { parser: tseslint.parser },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
    },
  },
);
