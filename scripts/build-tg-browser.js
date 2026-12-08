const path = require('path');
const esbuild = require('esbuild');
const { NodeGlobalsPolyfillPlugin } = require('@esbuild-plugins/node-globals-polyfill');
const { NodeModulesPolyfillPlugin } = require('@esbuild-plugins/node-modules-polyfill');

(async () => {
  await esbuild.build({
    entryPoints: [path.join(__dirname, '..', 'src', 'tg-browser-entry.js')],
    bundle: true,
    minify: true,
    platform: 'browser',
    target: ['es2020'],
    outfile: path.join(__dirname, '..', 'public', 'tg-browser.js'),
    define: {
      global: 'globalThis',
      'process.env.NODE_ENV': '"production"',
    },
    plugins: [
      NodeGlobalsPolyfillPlugin({
        process: true,
        buffer: true,
      }),
      NodeModulesPolyfillPlugin(),
    ],
  });
  console.log('✅ Built public/tg-browser.js successfully!');
})();
