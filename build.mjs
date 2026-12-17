import { build } from 'esbuild';
await build({
  entryPoints: { app: 'src/client/main.ts' }, outdir: 'public', bundle: true, minify: true,
  format: 'esm', target: 'es2022', loader: { '.woff2': 'file', '.woff': 'empty' }, assetNames: '[name]', logLevel: 'info',
});
