import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: ['dist/**/*', 'frontend/dist/**/*', 'node_modules/**/*', '.gmp_cache/**/*'],
  },
  firebaseRulesPlugin.configs['flat/recommended'],
];
