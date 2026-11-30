module.exports = {
  root: true,
  env: {
    node: true,
    es2022: true,
  },
  parserOptions: {
    ecmaVersion: 2022,
    sourceType: 'module',
  },
  plugins: ['promise'],
  ignorePatterns: ['node_modules/', 'prisma/', 'temp/', 'assets/', '*.cjs'],
  rules: {
    'no-unused-vars': [
      'warn',
      {
        argsIgnorePattern: '^_',
        varsIgnorePattern: '^_',
        caughtErrorsIgnorePattern: '^_',
      },
    ],
    'promise/catch-or-return': [
      'warn',
      {
        allowFinally: true,
        terminationMethod: ['catch', 'then'],
      },
    ],
    'promise/no-nesting': 'warn',
    'promise/param-names': 'warn',
  },
};
