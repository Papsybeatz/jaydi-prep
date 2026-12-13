# Resume PDF extraction

`/api/parse-resume` extracts text from PDFs with [`unpdf`](https://github.com/unjs/unpdf)
and from DOCX files with `mammoth`.

## Why not pdf.js / pdf-parse directly

The route used to run `pdf-parse@2` with a `pdfjs-dist@5` fallback, both listed
in `serverExternalPackages` with `outputFileTracingIncludes` entries for
`pdf.mjs`, `pdf.worker.mjs` and `pdf-parse/dist/**`.

That worked locally and failed in production with the misleading "we couldn't
extract text from this PDF" message. Reproduced by rebuilding the production
bundle, copying **only** the files listed in
`.next/server/app/api/parse-resume/route.js.nft.json` into an empty directory and
running the extraction against that reduced tree:

```
Warning: Cannot load "@napi-rs/canvas" package: Cannot find module '@napi-rs/canvas'
Warning: Cannot polyfill `DOMMatrix`, rendering may be broken.
Resume PDF extraction (pdf-parse) failed: ReferenceError: DOMMatrix is not defined
Resume PDF extraction (pdfjs-dist fallback) failed: ReferenceError: DOMMatrix is not defined
-> generic "We couldn't extract text from this PDF." (no text-layer message)
```

Root cause: PDF.js v5's Node build needs the optional native
`@napi-rs/canvas` package to polyfill `DOMMatrix`/`ImageData`/`Path2D`. It
`require`s it lazily inside a `try/catch`, so Next's file tracing never sees it
and the function bundle ships without it. Both readers therefore threw during
module initialisation, before a single page was parsed — which is also why the
route could not tell "reader broken" from "no text layer".

The same extraction against the full (untraced) `node_modules` returned 574
characters from the test resume, which is why local tests passed.

## The fix

`unpdf` bundles its own serverless-ready PDF.js build inside the package: no
worker file, no `standard_fonts/`, `cmaps/` or `wasm/` directory outside
`dist/`, and no native canvas polyfills. With only `unpdf/dist` present (no
`pdfjs-dist`, no `@napi-rs/canvas`) the reduced-tree run extracts the same 574
characters. `pdf-parse`/`pdfjs-dist` and their tracing entries were removed;
keeping the broken reader as a fallback would have shipped ~80 MB of dead
dependencies that still cannot initialise in the traced bundle.

## Reproducing the reduced-tree check

```bash
npm run build
python3 - <<'PY'
import json, os, shutil
repo, rel = "/path/to/repo", ".next/server/app/api/parse-resume"
nft = json.load(open(os.path.join(repo, rel, "route.js.nft.json")))
out = "/tmp/reduced"
shutil.rmtree(out, ignore_errors=True)
for f in nft["files"]:
    norm = os.path.normpath(os.path.join(rel, f))
    src, dst = os.path.join(repo, norm), os.path.join(out, norm)
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    shutil.copytree(src, dst) if os.path.isdir(src) else shutil.copy2(src, dst)
PY
```

Then compile `src/lib/resume/extract.ts` (CommonJS) into `/tmp/reduced/lib/resume/`
and call `extractPdfText()` on a real text PDF from a runner placed in
`/tmp/reduced`: if `node_modules/` there lacks something the reader needs, it
fails exactly as the deployed function would.

## Error messages

- `imageOnly`: the PDF opened and parsed, and it genuinely has no text layer
  (scanned/image-only). No OCR is performed by design.
- `extractorFailed`: the reader failed to initialise or threw. This is a
  server-side problem, not evidence about the document. The underlying error
  (name, message, stack, byte length) is logged and sent to Sentry.
- Unchanged: password-protected (`encrypted`), corrupt/not-a-PDF (`invalid`),
  and the DOCX messages.
