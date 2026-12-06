const nextConfig = {
  // `pdf-parse` and `pdfjs-dist` must stay unbundled: the pdf.js Node build loads
  // its worker, fonts, cmaps and wasm from real files next to itself with a
  // runtime dynamic `import()`, which a bundled copy cannot resolve.
  serverExternalPackages: ["pdf-parse", "pdfjs-dist"],
  // Those files are only reached through runtime code that the bundler cannot
  // see, so force them into the resume-parsing function bundle. Without this the
  // deployed function can be missing `pdfjs-dist` entirely and crash on import,
  // which Vercel serves as an empty 500 body.
  outputFileTracingIncludes: {
    "/api/parse-resume": [
      "./node_modules/pdfjs-dist/legacy/build/pdf.mjs",
      "./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs",
      "./node_modules/pdfjs-dist/package.json",
      "./node_modules/pdf-parse/dist/**/*",
      "./node_modules/pdf-parse/package.json",
    ],
  },
};

export default nextConfig;
