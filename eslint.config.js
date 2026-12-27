// The types find most mistakes. These rules find what types allow: promises that nobody waits for, and code that
// nobody uses.
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist/', 'web/', 'site/*.js', 'engine/target/'] },
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: { allowDefaultProject: ['eslint.config.js'] },
        tsconfigRootDir: import.meta.dirname
      }
    },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }
      ],
      // The tests of Node.js answer with a promise that the runner itself waits for.
      '@typescript-eslint/no-floating-promises': [
        'error',
        {
          allowForKnownSafeCalls: [
            { from: 'package', name: ['test', 'before', 'after', 'beforeEach', 'afterEach'], package: 'node:test' }
          ]
        }
      ],
      '@typescript-eslint/no-empty-function': 'off',
      '@typescript-eslint/no-unused-expressions': ['error', { allowTernary: true, allowShortCircuit: true }],
      '@typescript-eslint/only-throw-error': ['error', { allowThrowingUnknown: true }],
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true, allowArray: true }],
      // Whatever somebody else sends is made into a text first, and looked at after that.
      '@typescript-eslint/no-base-to-string': 'off',
      // The page that is looked at has methods that are taken out and put back.
      '@typescript-eslint/unbound-method': 'off',
      // Many small parts promise something, so that a real one can take their place.
      '@typescript-eslint/require-await': 'off'
    }
  }
);
