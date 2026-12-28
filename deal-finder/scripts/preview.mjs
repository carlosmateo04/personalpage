// Builds the same app as plain files in preview/, for hosts that only serve static pages.
// No sign-in, no server: it is the same app with its data in the browser that opens it,
// and the houses the finder found last in houses.json beside it. Run npm run hunt first.
import { build } from 'esbuild'
import { copyFile, mkdir, rm, writeFile } from 'node:fs/promises'

const out = 'preview'
await rm(out, { recursive: true, force: true })
await mkdir(out)
await build({
  stdin: {
    contents: `
      import { createRoot } from 'react-dom/client'
      import '@fontsource-variable/fredoka/wght.css'
      import './src/app/globals.css'
      import { App } from './src/ui/app'
      createRoot(document.getElementById('root')).render(<App />)`,
    loader: 'tsx',
    resolveDir: process.cwd(),
  },
  bundle: true,
  minify: true,
  format: 'esm',
  target: 'es2022',
  jsx: 'automatic',
  outfile: `${out}/app.js`,
  loader: { '.woff2': 'dataurl' },
  define: { 'process.env.NODE_ENV': '"production"' },
  logLevel: 'warning',
})
await copyFile('public/houses.json', `${out}/houses.json`)
await writeFile(
  `${out}/index.html`,
  `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Stoop</title>
<meta name="claude:search" content="A phone-first finder of houses to renovate and rent in Baltimore. After eight one-tap questions it goes through houses for sale each morning, estimates value, rent and repairs from public records, and shows at most five that one loan could pay back, or the closest misses. Saved houses get a plan along a street of seven rowhouses. White, bright green and sky blue, with a hermit crab mascot.">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<link rel="stylesheet" href="app.css">
</head>
<body>
<div id="root"></div>
<script type="module" src="app.js"></script>
</body>
</html>
`,
)
