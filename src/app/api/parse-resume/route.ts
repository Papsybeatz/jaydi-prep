import { SupabaseConfigurationError } from "@/lib/supabase/config";
import { getAuthenticatedUser } from "@/lib/supabase/server";
import {
  extractDocxText,
  extractPdfText,
  validateExtractedLength,
} from "@/lib/resume/extract";
import { reportError } from "@/lib/monitoring";

export const runtime = "nodejs";

// PDF/DOCX extraction is fast, but a large PDF can still take a few seconds.
export const maxDuration = 60;

const MAX_FILE_SIZE = 4 * 1024 * 1024;

type ParseResponse = { text: string; fileName: string } | { error: string };

function jsonResponse(body: ParseResponse, status = 200): Response {
  return Response.json(body, { status });
}

export async function POST(request: Request): Promise<Response> {
  try {
    return await handleParseResume(request);
  } catch (error) {
    // Last line of defence: the client always gets JSON, never an empty body.
    await reportError("Unhandled error while parsing an uploaded resume.", error, {
      area: "api/parse-resume",
    });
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
    await reportError("Could not validate session for resume upload.", error, {
      area: "api/parse-resume",
    });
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

  if (extension === "pdf") {
    if (new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-") {
      return jsonResponse({ error: "This file is not a valid PDF." }, 400);
    }

    const extraction = await extractPdfText(bytes);
    if ("error" in extraction) {
      // The helper already logged the provider error name/message, which is
      // what shows up in Vercel runtime logs.
      return jsonResponse({ error: extraction.error }, 422);
    }
    text = extraction.text;
  } else {
    if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
      return jsonResponse({ error: "This file is not a valid DOCX document." }, 400);
    }

    const extraction = await extractDocxText(Buffer.from(bytes));
    if ("error" in extraction) {
      return jsonResponse({ error: extraction.error }, 422);
    }
    text = extraction.text;
  }

  const extractedText = text;
  if (!extractedText) {
    return jsonResponse(
      {
        error:
          "No text could be extracted. Scanned or image-only resumes need OCR; try a text-based PDF or DOCX.",
      },
      422,
    );
  }
  const lengthProblem = validateExtractedLength(extractedText);
  if (lengthProblem.error) {
    return jsonResponse({ error: lengthProblem.error }, 413);
  }

  return jsonResponse({ text: extractedText, fileName: file.name });
}
