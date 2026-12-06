// pdf.js ships the Node worker bundle without type declarations. It is imported
// for its side effect only (it publishes `globalThis.pdfjsWorker`).
declare module "pdfjs-dist/legacy/build/pdf.worker.mjs";
