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
  async redirects() {
    // Canonical host: every path on the bare apex permanently redirects to www.
    // Auth cookies are host-scoped, so serving the app on both hosts breaks the
    // PKCE flow ("code verifier missing"). Only the apex matches here, so www
    // (and localhost) are untouched and cannot loop.
    return [
      {
        source: "/:path*",
        has: [{ type: "host", value: "jaydi.fit" }],
        destination: "https://www.jaydi.fit/:path*",
        permanent: true,
      },
    ];
  },
  async headers() {
    // Ask Vercel not to inject the Toolbar (and its comment/feedback overlay)
    // into this app. The header is honoured for every route, so the result does
    // not depend on a per-project dashboard toggle.
    return [
      {
        source: "/(.*)",
        headers: [{ key: "x-vercel-skip-toolbar", value: "1" }],
      },
    ];
  },
};

export default nextConfig;
