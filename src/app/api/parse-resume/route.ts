import type { PDFParse as PDFParseType } from "pdf-parse";
import { SupabaseConfigurationError } from "@/lib/supabase/config";
import { getAuthenticatedUser } from "@/lib/supabase/server";

export const runtime = "nodejs";

// Lecture generation plus several speech chunks can run well past the default
// function timeout. Hobby caps at 60s; raise this on a Pro plan if you narrate
// very long lectures.
export const maxDuration = 60;

const MAX_FILE_SIZE = 4 * 1024 * 1024;
const MAX_RESUME_CHARS = 20_000;

type ParseResponse = { text: string; fileName: string } | { error: string };

function jsonResponse(body: ParseResponse, status = 200): Response {
  return Response.json(body, { status });
}

/**
 * Load the PDF stack lazily, inside the handler, so a missing/broken dependency
 * can never crash the module at import time (which Vercel turns into an empty
 * 500 body) — it becomes a readable JSON error instead.
 *
 * `pdf-parse` and `pdfjs-dist` are kept in `serverExternalPackages` because the
 * pdf.js Node build loads its worker (and fonts/cmaps/wasm) from real files on
 * disk via a runtime dynamic `import()`, which only works when the package is
 * not bundled. `pdfjs-dist` is therefore also declared as a direct dependency in
 * package.json and force-included via `outputFileTracingIncludes` in
 * next.config.ts: an externalized transitive-only dependency can be missing from
 * the deployed function bundle, which is what produced MODULE_NOT_FOUND there.
 */
async function loadPdfParse(): Promise<typeof PDFParseType> {
  // Side-effect import: pdf.js's Node worker bundle publishes itself on
  // `globalThis.pdfjsWorker`, which PDFWorker prefers over its own runtime
  // dynamic import. It also guarantees this file is included in the function
  // trace. Its failure is non-fatal — pdf.js falls back to importing the worker
  // relative to its own file.
  try {
    await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
  } catch (error) {
    console.warn("pdf.js worker module could not be preloaded.", error);
  }

  const { PDFParse } = await import("pdf-parse");
  return PDFParse;
}

export async function POST(request: Request): Promise<Response> {
  try {
    return await handleParseResume(request);
  } catch (error) {
    // Last line of defence: the client always gets JSON, never an empty body.
    console.error("Unhandled error while parsing an uploaded resume.", error);
    return jsonResponse(
      { error: "Something went wrong while reading your resume. Please try again." },
      500,
    );
  }
}

async function handleParseResume(request: Request): Promise<Response> {
  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return jsonResponse({ error: "Sign in to upload a resume." }, 401);
    }
  } catch (error) {
    if (error instanceof SupabaseConfigurationError) {
      return jsonResponse({ error: error.message }, 503);
    }
    console.error("Could not validate session for resume upload.", error);
    return jsonResponse({ error: "Could not verify your session." }, 500);
  }

  if (!request.headers.get("content-type")?.includes("multipart/form-data")) {
    return jsonResponse({ error: "Upload a PDF or DOCX resume file." }, 415);
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch (error) {
    console.warn("Could not read uploaded resume form data.", error);
    return jsonResponse({ error: "The uploaded file could not be read." }, 400);
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return jsonResponse({ error: "Choose a PDF or DOCX resume file." }, 400);
  }
  if (file.size === 0) {
    return jsonResponse({ error: "The selected file is empty." }, 400);
  }
  if (file.size > MAX_FILE_SIZE) {
    return jsonResponse(
      { error: "The file is too large. Please choose a file smaller than 4 MB." },
      413,
    );
  }

  const extension = file.name.split(".").pop()?.toLowerCase();
  if (extension !== "pdf" && extension !== "docx") {
    return jsonResponse(
      { error: "Unsupported file type. Upload a PDF or DOCX resume." },
      415,
    );
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  let text: string;

  try {
    if (extension === "pdf") {
      if (new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-") {
        return jsonResponse({ error: "This file is not a valid PDF." }, 400);
      }

      const PDFParse = await loadPdfParse();
      const parser = new PDFParse({ data: bytes });
      try {
        const result = await parser.getText();
        text = result.text;
      } finally {
        await parser.destroy();
      }
    } else {
      if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
        return jsonResponse({ error: "This file is not a valid DOCX document." }, 400);
      }

      const mammoth = (await import("mammoth")).default;
      const result = await mammoth.extractRawText({ buffer: Buffer.from(bytes) });
      text = result.value;
    }
  } catch (error) {
    console.error("Failed to extract text from uploaded resume.", error);
    return jsonResponse(
      {
        error:
          "We couldn't read this file. It may be damaged, password-protected, or contain no extractable text.",
      },
      422,
    );
  }

  const extractedText = text.replace(/\u0000/g, "").trim();
  if (!extractedText) {
    return jsonResponse(
      {
        error:
          "No text could be extracted. Scanned or image-only resumes need OCR; try a text-based PDF or DOCX.",
      },
      422,
    );
  }
  if (extractedText.length > MAX_RESUME_CHARS) {
    return jsonResponse(
      {
        error:
          "The extracted resume is over 20,000 characters. Shorten the document and upload it again.",
      },
      413,
    );
  }

  return jsonResponse({ text: extractedText, fileName: file.name });
}
