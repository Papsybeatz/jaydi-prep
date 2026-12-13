import { getJobTitle } from "../jobTitle";

/**
 * Human-readable filename for a training's downloaded narration.
 *
 * The storage object is named after the training UUID (`<uuid>.mp3`), and a
 * browser cannot rename a cross-origin response. Routing the download through
 * our own endpoint lets us set `Content-Disposition`, so the saved file is
 * named after the role it prepares the candidate for.
 *
 * Everything here is pure: no storage and no clock beyond the fallback date,
 * so the naming rules can be tested on their own.
 */

/** Keep the filename readable in a file manager and inside a mail attachment. */
const MAX_SLUG_LENGTH = 60;

const FALLBACK_SLUG = "interview-training";

/**
 * Lowercase ASCII slug: accents are folded, everything that is not a letter or
 * digit becomes a single hyphen, and the result never starts or ends with one.
 */
function slugify(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Cut to `MAX_SLUG_LENGTH` on a word boundary where possible, so a long title
 * ends on a whole word instead of half of one (and never on a hyphen).
 */
function capSlug(slug: string): string {
  if (slug.length <= MAX_SLUG_LENGTH) {
    return slug;
  }
  const clipped = slug.slice(0, MAX_SLUG_LENGTH);
  const lastHyphen = clipped.lastIndexOf("-");
  return (lastHyphen > 0 ? clipped.slice(0, lastHyphen) : clipped).replace(
    /-+$/,
    "",
  );
}

function formatDate(createdAt: string | null | undefined): string {
  const parsed = createdAt ? new Date(createdAt) : null;
  const date = parsed && !Number.isNaN(parsed.getTime()) ? parsed : new Date();
  // UTC, so the name does not change with the viewer's time zone.
  return date.toISOString().slice(0, 10);
}

/**
 * `jaydi-<slug>-YYYY-MM-DD.mp3`, or the generic name when the job description
 * carries no usable title. Output is ASCII and free of characters that are
 * illegal on Windows or macOS.
 */
export function buildTrainingAudioFilename(
  jobDescription: string,
  createdAt: string | null | undefined,
): string {
  const title = jobDescription.trim() ? getJobTitle(jobDescription) : "";
  const slug = capSlug(slugify(title));
  return `jaydi-${slug || FALLBACK_SLUG}-${formatDate(createdAt)}.mp3`;
}

/**
 * RFC 5987 value for the `filename*` parameter. The filename is already ASCII,
 * but encoding it keeps a non-ASCII title safe if the rules ever loosen.
 */
export function encodeFilenameForHeader(filename: string): string {
  return encodeURIComponent(filename).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}
