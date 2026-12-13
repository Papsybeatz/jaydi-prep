import { reportError } from "@/lib/monitoring";

/**
 * Resume text extraction, kept out of the route so it can be exercised by a
 * standalone script and so the route only has to deal with HTTP concerns.
 *
 * PDFs go through `unpdf`, which ships a serverless PDF.js build inside the
 * package: no worker file, no standard-fonts/cmaps directory and no native
 * DOM polyfills (`@napi-rs/canvas`) to resolve at runtime. That matters because
 * our previous pdf.js wiring depended on files Next's output tracing could not
 * see, so the deployed function threw `ReferenceError: DOMMatrix is not defined`
 * while the same code worked locally. docs/resume-extraction.md records the
 * reduced-tree reproduction and the verified fix.
 *
 * DOCX stays on mammoth, unchanged.
 */

export type ResumeExtraction = { text: string } | { error: string };

type UnpdfModule = typeof import("unpdf");

// Loaded lazily so a broken/missing PDF reader is a JSON error the caller can
// report, not a module-load crash that Vercel serves as an empty 500 body.
let unpdfModule: Promise<UnpdfModule> | null = null;
function loadUnpdf(): Promise<UnpdfModule> {
  unpdfModule ??= import("unpdf");
  return unpdfModule;
}

const MAX_RESUME_CHARS = 20_000;

const MESSAGES = {
  encrypted:
    "This PDF is password-protected. Remove the password (or export an unlocked copy) and upload it again.",
  invalid:
    "This PDF appears to be corrupt or is not a real PDF. Try re-exporting it from your editor, or paste your resume text instead.",
  // Genuinely parsed, genuinely empty: an image-only scan. No OCR by design.
  imageOnly:
    "This PDF has no text layer — it looks like a scanned or image-only document. Scanned resumes need to be pasted as text; copy your resume into the text box instead.",
  // The reader itself failed to start or threw. Distinct from imageOnly: we do
  // not know anything about the file's contents, so do not blame the document.
  extractorFailed:
    "Our PDF reader failed to process this file on the server — the problem is on our side, not necessarily with your document. Please try again in a moment; if it keeps happening, paste your resume text instead.",
  docxCorrupt:
    "This DOCX file appears to be corrupt or is not a real Word document. Try saving it again as .docx, or paste your resume text instead.",
  docxNoText:
    "This DOCX contains no extractable text (it may be made of images). Upload a text-based document, or paste your resume text instead.",
  docxUnknown:
    "We couldn't read this DOCX file. Try saving it again as .docx, or paste your resume text instead.",
} as const;

function errorInfo(error: unknown): { name: string; message: string; stack?: string } {
  if (error instanceof Error) {
    return { name: error.name || "Error", message: error.message || "", stack: error.stack };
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

/**
 * Log a PDF SDK failure with enough detail to be diagnosable in Vercel logs
 * (error name, message, stack and the input size).
 */
async function logPdfFailure(
  stage: string,
  error: unknown,
  bytes: Uint8Array,
): Promise<void> {
  await reportError(`PDF extraction failed at stage "${stage}".`, error, {
    area: "resume.pdf",
    extra: { stage, bytes: bytes.byteLength },
  });
}

export function normalizeExtractedText(text: string): string {
  return text
    .replace(/\u0000/g, "")
    // Some readers insert "-- 1 of 3 --" page markers even for pages with no
    // text; they must not make an image-only scan look like a text resume.
    .replace(/^--\s*\d+\s+of\s+\d+\s*--$/gm, "")
    .trim();
}

export async function extractPdfText(bytes: Uint8Array): Promise<ResumeExtraction> {
  let unpdf: UnpdfModule;
  try {
    unpdf = await loadUnpdf();
  } catch (error) {
    // The reader could not even be loaded — say so instead of blaming the file.
    await reportError("The PDF reader failed to load.", error, {
      area: "resume.pdf",
      extra: { stage: "load", bytes: bytes.byteLength },
    });
    return { error: MESSAGES.extractorFailed };
  }

  let doc;
  try {
    // Pass a copy: PDF.js hands the buffer to its worker, which can detach the
    // caller's view.
    doc = await unpdf.getDocumentProxy(new Uint8Array(bytes));
  } catch (error) {
    await logPdfFailure("open", error, bytes);
    if (isEncryptedError(error)) {
      return { error: MESSAGES.encrypted };
    }
    if (isInvalidPdfError(error)) {
      return { error: MESSAGES.invalid };
    }
    return { error: MESSAGES.extractorFailed };
  }

  try {
    const { text } = await unpdf.extractText(doc, { mergePages: true });
    const normalized = normalizeExtractedText(text || "");
    if (!normalized) {
      // The document opened and parsed cleanly, it simply has no text layer.
      return { error: MESSAGES.imageOnly };
    }
    return { text: normalized };
  } catch (error) {
    await logPdfFailure("extract-text", error, bytes);
    return { error: MESSAGES.extractorFailed };
  } finally {
    // `extractText` leaves the document open; release PDF.js's worker.
    try {
      await doc.loadingTask.destroy();
    } catch {
      // Cleanup only — never mask the extraction result.
    }
  }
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
    await reportError("Resume DOCX extraction failed.", error, {
      area: "resume.docx",
      extra: { bytes: buffer.byteLength },
    });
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

export { MAX_RESUME_CHARS, MESSAGES as RESUME_MESSAGES };
