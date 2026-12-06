/**
 * Derive a human-readable job title from a pasted job description.
 *
 * Used by the history list and by the training reader so both name a training
 * the same way. Prefers an explicit "Job title:" / "Position:" / "Role:" label,
 * otherwise falls back to the first non-empty line, truncated to a sane length.
 */
export function getJobTitle(jobDescription: string): string {
  const lines = jobDescription
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const labeledTitle = lines.find((line) =>
    /^(job title|position|role)\s*:/i.test(line),
  );
  const title = labeledTitle
    ? labeledTitle.replace(/^(job title|position|role)\s*:\s*/i, "")
    : lines[0];

  if (!title) {
    return "Untitled role";
  }
  return title.length > 100 ? `${title.slice(0, 97)}…` : title;
}
