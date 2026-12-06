import type { PDFParse as PDFParseType } from "pdf-parse";

/**
 * Resume text extraction, kept out of the route so it can be exercised by a
 * standalone script and so the route only has to deal with HTTP concerns.
 *
 * pdf-parse (pdf.js under the hood) is the primary PDF reader. If it throws or
 * returns no text we retry with pdfjs-dist's own text layer walker before
 * telling the user the file is unreadable. That means an ordinary text PDF that
 * pdf-parse mishandles can still succeed, while a real image-only scan is
 * reported as exactly that instead of a generic "we couldn't read this file".
 */

export type ResumeExtraction = { text: string } | { error: string };

const MAX_RESUME_CHARS = 20_000;

const MESSAGES = {
  encrypted:
    "This PDF is password-protected. Remove the password (or export an unlocked copy) and upload it again.",
  invalid:
    "This PDF appears to be corrupt or is not a real PDF. Try re-exporting it from your editor, or paste your resume text instead.",
  imageOnly:
    "This PDF has no text layer — it looks like a scanned or image-only document. Scanned resumes need to be pasted as text; copy your resume into the text box instead.",
  pdfUnknown:
    "We couldn't extract text from this PDF. Try re-exporting it, or paste your resume text instead.",
  docxCorrupt:
    "This DOCX file appears to be corrupt or is not a real Word document. Try saving it again as .docx, or paste your resume text instead.",
  docxNoText:
    "This DOCX contains no extractable text (it may be made of images). Upload a text-based document, or paste your resume text instead.",
  docxUnknown:
    "We couldn't read this DOCX file. Try saving it again as .docx, or paste your resume text instead.",
} as const;

function errorInfo(error: unknown): { name: string; message: string } {
  if (error instanceof Error) {
    return { name: error.name || "Error", message: error.message || "" };
  }
  return { name: typeof error, message: String(error) };
}

function isEncryptedError(error: unknown): boolean {
  const { name, message } = errorInfo(error);
  return (
    name === "PasswordException" ||
    /password|encrypt/i.test(name) ||
    /password|encrypt/i.test(message)
  );
}

function isInvalidPdfError(error: unknown): boolean {
  const { name, message } = errorInfo(error);
  return (
    name === "InvalidPDFException" ||
    name === "FormatError" ||
    /invalid pdf|malformed|xref|unexpected end of file/i.test(message)
  );
}

async function loadPdfParse(): Promise<typeof PDFParseType> {
  // Side-effect import: pdf.js's Node worker bundle publishes itself on
  // `globalThis.pdfjsWorker`, which PDFWorker prefers over its own runtime
  // dynamic import. Its failure is non-fatal — pdf.js falls back to importing
  // the worker relative to its own file.
  try {
    await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
  } catch (error) {
    console.warn("pdf.js worker module could not be preloaded.", error);
  }

  const { PDFParse } = await import("pdf-parse");
  return PDFParse;
}

/** Fallback: walk pdfjs-dist's text layer directly, page by page. */
async function extractPdfTextWithPdfjs(bytes: Uint8Array): Promise<string> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await pdfjs.getDocument({
    data: bytes,
    isEvalSupported: false,
    disableFontFace: true,
    useSystemFonts: false,
  }).promise;

  try {
    const pages: string[] = [];
    for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
      const page = await doc.getPage(pageNumber);
      try {
        const content = await page.getTextContent();
        const text = content.items
          .map((item) => ("str" in item && typeof item.str === "string" ? item.str : ""))
          .filter((item) => item.trim().length > 0)
          .join(" ")
          .replace(/[ \t]+/g, " ")
          .trim();
        if (text) {
          pages.push(text);
        }
      } finally {
        page.cleanup();
      }
    }
    return pages.join("\n\n").trim();
  } finally {
    await doc.destroy();
  }
}

export function normalizeExtractedText(text: string): string {
  return text
    .replace(/\u0000/g, "")
    // pdf-parse inserts "-- 1 of 3 --" page markers even for pages with no
    // text; they must not make an image-only scan look like a text resume.
    .replace(/^--\s*\d+\s+of\s+\d+\s*--$/gm, "")
    .trim();
}

export async function extractPdfText(bytes: Uint8Array): Promise<ResumeExtraction> {
  let primaryError: unknown = null;
  let text = "";

  try {
    const PDFParse = await loadPdfParse();
    // Pass a copy: pdf.js transfers the input buffer to its worker, which
    // detaches the caller's view and would leave the fallback with zero bytes.
    const parser = new PDFParse({ data: new Uint8Array(bytes) });
    try {
      const result = await parser.getText();
      text = normalizeExtractedText(result.text || "");
    } finally {
      await parser.destroy();
    }
  } catch (error) {
    primaryError = error;
    const info = errorInfo(error);
    console.error(
      `Resume PDF extraction (pdf-parse) failed: ${info.name}: ${info.message}`,
      error,
    );
  }

  if (text) {
    return { text };
  }

  let fallbackError: unknown = null;
  try {
    text = normalizeExtractedText(await extractPdfTextWithPdfjs(bytes));
    if (text) {
      console.info("Resume PDF extracted with the pdfjs-dist fallback.");
      return { text };
    }
  } catch (error) {
    fallbackError = error;
    const info = errorInfo(error);
    console.error(
      `Resume PDF extraction (pdfjs-dist fallback) failed: ${info.name}: ${info.message}`,
      error,
    );
  }

  const relevantError = primaryError ?? fallbackError;
  if (relevantError) {
    if (isEncryptedError(primaryError) || isEncryptedError(fallbackError)) {
      return { error: MESSAGES.encrypted };
    }
    if (isInvalidPdfError(primaryError) || isInvalidPdfError(fallbackError)) {
      return { error: MESSAGES.invalid };
    }
  }

  // Both readers ran without a useful error and still produced nothing, so the
  // file is most likely an image-only scan.
  if (!primaryError && !fallbackError) {
    return { error: MESSAGES.imageOnly };
  }

  return { error: MESSAGES.pdfUnknown };
}

export async function extractDocxText(buffer: Buffer): Promise<ResumeExtraction> {
  try {
    const mammoth = (await import("mammoth")).default;
    const result = await mammoth.extractRawText({ buffer });
    const text = normalizeExtractedText(result.value || "");
    if (text) {
      return { text };
    }
    return { error: MESSAGES.docxNoText };
  } catch (error) {
    const info = errorInfo(error);
    console.error(`Resume DOCX extraction failed: ${info.name}: ${info.message}`, error);
    if (/zip|central directory|main document|corrupt/i.test(info.message)) {
      return { error: MESSAGES.docxCorrupt };
    }
    return { error: MESSAGES.docxUnknown };
  }
}

export function validateExtractedLength(text: string): { error?: string } {
  if (text.length > MAX_RESUME_CHARS) {
    return {
      error:
        "The extracted resume is over 20,000 characters. Shorten the document and upload it again.",
    };
  }
  return {};
}

export { MAX_RESUME_CHARS };
