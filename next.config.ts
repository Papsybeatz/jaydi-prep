const nextConfig = {
  // `unpdf` must stay unbundled: it ships its own serverless PDF.js build and
  // loads parts of its own dist/ tree at runtime, which a bundled copy cannot
  // resolve. It needs no worker file, cmaps, standard-fonts directory or native
  // canvas polyfills, so this is the only PDF package the function needs.
  serverExternalPackages: ["unpdf"],
  // Belt and braces: the PDF reader is reached through runtime code the bundler
  // cannot fully see, so force the whole package into the resume function.
  outputFileTracingIncludes: {
    "/api/parse-resume": [
      "./node_modules/unpdf/dist/**/*",
      "./node_modules/unpdf/package.json",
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
