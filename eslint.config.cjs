const js = require('@eslint/js');
const globals = require('globals');
const importPlugin = require('eslint-plugin-import');
const jsxA11yPlugin = require('eslint-plugin-jsx-a11y');
const meteorPlugin = require('eslint-plugin-meteor');
const reactPlugin = require('eslint-plugin-react');
const reactHooksPlugin = require('eslint-plugin-react-hooks');
const prettierConfig = require('eslint-config-prettier');

const sourceFiles = ['**/*.js', '**/*.jsx', 'eslint.config.cjs'];

module.exports = [
  {
    ignores: [
      '.meteor/**',
      'node_modules/**',
      '.scripts/archive/**',
      '_build/**',
      '**/build-assets/**',
      '**/build-chunks/**',
      '.rsdoctor/**',
    ],
  },
  js.configs.recommended,
  {
    ...reactPlugin.configs.flat.recommended,
    files: sourceFiles,
  },
  {
    files: sourceFiles,
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      parserOptions: {
        ecmaFeatures: {
          jsx: true,
        },
      },
      globals: {
        ...globals.browser,
        ...globals.meteor,
        ...globals.node,
        Factory: 'readonly',
        Roles: 'readonly',
      },
    },
    plugins: {
      import: importPlugin,
      'jsx-a11y': jsxA11yPlugin,
      meteor: meteorPlugin,
      'react-hooks': reactHooksPlugin,
    },
    settings: {
      'import/resolver': 'meteor',
      react: {
        version: 'detect',
      },
    },
    rules: {
      ...importPlugin.configs.recommended.rules,
      ...jsxA11yPlugin.configs.recommended.rules,
      ...meteorPlugin.configs.recommended.rules,
      ...reactHooksPlugin.configs.recommended.rules,
      'array-callback-return': 'off',
      'eol-last': ['error', 'always'],
      'func-names': ['error', 'as-needed'],
      'function-paren-newline': 'off',
      'implicit-arrow-linebreak': 'off',
      indent: 'off',
      'import/no-extraneous-dependencies': ['error', { devDependencies: true }],
      'jsx-a11y/label-has-associated-control': ['warn', { assert: 'either' }],
      'jsx-quotes': ['error', 'prefer-single'],
      'key-spacing': ['error', { mode: 'strict' }],
      'max-len': 'off',
      'no-alert': 'off',
      'no-await-in-loop': 'off',
      'no-confusing-arrow': 'off',
      'no-return-assign': 'off',
      'no-return-await': 'off',
      'no-tabs': 'off',
      'no-underscore-dangle': 'off',
      'object-curly-newline': 'off',
      'object-curly-spacing': ['error', 'always'],
      'operator-linebreak': 'off',
      'padded-blocks': ['error', 'never'],
      'quote-props': ['error', 'as-needed'],
      quotes: [
        'error',
        'single',
        {
          allowTemplateLiterals: true,
          avoidEscape: true,
        },
      ],
      'react/jsx-boolean-value': 'off',
      'react/jsx-filename-extension': ['warn', { extensions: ['.js', '.jsx'] }],
      'react/jsx-fragments': 'off',
      'react/jsx-indent': 'off',
      'react/jsx-indent-props': 'off',
      'react/jsx-one-expression-per-line': 'warn',
      'react/no-did-update-set-state': 'warn',
      'react/require-default-props': 'off',
      semi: ['error', 'always'],
      'consistent-return': 'off',
    },
  },
  {
    files: ['**/*.test.js', 'server/test/**/*.js'],
    languageOptions: {
      globals: {
        ...globals.mocha,
        ensureAllRolesExist: 'readonly',
      },
    },
    rules: {
      'func-names': 'off',
    },
  },
  {
    files: [
      '.scripts/**/*.mongo.js',
      '.scripts/dataMigration2021_Feb.js',
      '.scripts/getPatternsToFix.js',
      '.scripts/getPatternsWithoutAWSPreview.js',
      '.scripts/importTwistValues.js',
    ],
    languageOptions: {
      globals: {
        cat: 'readonly',
        conn: 'writable',
        databaseName: 'readonly',
        db: 'writable',
        load: 'readonly',
        migrationOptions: 'readonly',
        mongoAddress: 'readonly',
        PatternDerivedFields: 'readonly',
        quit: 'readonly',
        username: 'readonly',
      },
    },
  },
  {
    files: ['imports/modules/patternDerivedFields.js'],
    languageOptions: {
      globals: {
        PatternSearchFeatures: 'readonly',
        ThreadColorCounts: 'readonly',
      },
    },
  },
  prettierConfig,
];
