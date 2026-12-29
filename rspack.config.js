const { defineConfig } = require('@meteorjs/rspack');

module.exports = defineConfig((Meteor) => ({
  ...(Meteor.isServer ? Meteor.compileWithMeteor(['sharp']) : {}),
  ...(Meteor.isReactEnabled
    ? Meteor.extendSwcConfig({
        jsc: {
          transform: {
            react: {
              runtime: 'automatic',
            },
          },
        },
      })
    : {}),
  resolve: {
    fallback: Meteor.isServer ? {} : { stream: false },
  },
  module: {
    rules: [
      {
        test: /\.scss$/i,
        use: [
          {
            loader: 'sass-loader',
            options: {
              api: 'modern-compiler',
              implementation: require.resolve('sass-embedded'),
            },
          },
        ],
        type: 'css/auto',
      },
    ],
  },
}));
