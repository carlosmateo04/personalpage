// Builds the same app as plain files in preview/, for hosts that only serve static pages.
// No sign-in, no server: it is the phase 1 app with its data in the browser that opens it.
import { build } from 'esbuild'
import { mkdir, rm, writeFile } from 'node:fs/promises'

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
await writeFile(
  `${out}/index.html`,
  `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Stoop</title>
<meta name="claude:search" content="A phone-first calculator that tests whether a house bought and renovated with two loans can be refinanced into one loan that the rent can carry. The person enters price, repairs, rent and loan terms along a street of seven rowhouses, moves sliders, and gets a verdict of Go, Negotiate, Check first or Pass. White, bright green and sky blue, with a hermit crab mascot.">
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
