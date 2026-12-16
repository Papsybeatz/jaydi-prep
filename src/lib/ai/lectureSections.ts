/**
 * The ordered spine of every Jaydi lecture.
 *
 * A lecture is generated one section at a time (see /api/train/[id]/section)
 * so a single provider call never has to fit the whole lecture into one output
 * budget. This module is the single source of truth for both the order and the
 * wording of each section; the API assembles stored section bodies in this
 * order, which is what makes out-of-order section writes safe.
 *
 * Depth target: ~350-550 words per section (roughly 2,300-3,600 words total).
 */

export type LectureSection = {
  /** Stable id used in the API and the `sections` jsonb column. */
  id: string;
  /** Short title shown in the UI progress line. */
  title: string;
  /** Markdown heading inserted by the assembler. */
  heading: string;
  /** Approximate word count the model is asked to hit. */
  targetWords: string;
  /** Precise generation instruction, sent verbatim to the model. */
  instruction: string;
};

export const LECTURE_SECTIONS: readonly LectureSection[] = [
  {
    id: "understanding-the-role",
    title: "Understanding the role",
    heading: "1. UNDERSTANDING THE ROLE",
    targetWords: "350-450",
    instruction:
      "Decode what this job actually is day to day, not what the title says. Name the team's real mission, the business problem the role exists to solve, the handful of outcomes the hiring manager will judge them on, and the constraints of the environment (domain, scale, compliance, legacy systems, stakeholders). Call out what the job description emphasises versus what it only mentions in passing, and flag the two or three phrases that reveal the team's pain. Write 350-450 words of specific prose grounded in this job description. Do not restate the job description line by line and do not talk about the candidate yet.",
  },
  {
    id: "resume-vs-role",
    title: "Resume vs role",
    heading: "2. RESUME VS ROLE",
    targetWords: "400-500",
    instruction:
      "Do an honest gap analysis between the candidate's resume and this role. Cite the candidate's ACTUAL resume items by name (employers, projects, technologies, metrics) — never invent experience. For each of 4-6 significant requirements, say what the resume shows, whether that is a strong match, a partial match or a gap, and the precise evidence that supports the verdict. A markdown table is welcome here, followed by a short 'bottom line' paragraph stating where the candidate is strongest and where they will be challenged. Be honest: do not inflate a partial match into a match. Write 400-500 words.",
  },
  {
    id: "skill-gaps",
    title: "Skill gaps",
    heading: "3. SKILL GAPS",
    targetWords: "400-500",
    instruction:
      "Take the gaps identified in the resume comparison and make each one actionable. For every gap (3-5 of them): name the missing skill or experience exactly as the role frames it, explain why the employer cares, describe the closest transferable thing the candidate has actually done, and give a concrete, honest way to bridge it before the interview (a small project, a specific concept to learn, a way to reframe existing work). Never suggest lying or inventing experience. Include one short paragraph on how to answer 'you don't have X' directly and confidently. Write 400-500 words.",
  },
  {
    id: "think-like-the-role",
    title: "How to think like this role",
    heading: "4. HOW TO THINK LIKE THIS ROLE",
    targetWords: "350-450",
    instruction:
      "Describe the mental models and decision instincts this role rewards: the trade-offs the team argues about, how they decide between speed and correctness, what 'good' looks like in their domain, and the questions a strong candidate would ask before writing code or proposing a plan. Give 3-4 concrete scenarios from this role's world and narrate how someone in the role would reason through each one, including what they would rule out and why. Write 350-450 words in prose with clear examples, not generic advice.",
  },
  {
    id: "speak-like-the-role",
    title: "How to speak like this role",
    heading: "5. HOW TO SPEAK LIKE THIS ROLE",
    targetWords: "350-450",
    instruction:
      "Build the candidate's vocabulary for this role. List 8-12 domain terms, tools or metrics from this job description with a one-line plain-English explanation and a natural sentence the candidate could actually say using the term. Then give 4-6 phrasing patterns that make answers sound senior in this domain (for example how to frame a trade-off, how to describe impact, how to admit a limitation), each with a before/after example. Keep it usable out loud, not academic. Write 350-450 words.",
  },
  {
    id: "interview-strategy",
    title: "Interview strategy",
    heading: "6. INTERVIEW STRATEGY",
    targetWords: "450-550",
    instruction:
      "Give the candidate a strategy for this specific interview loop. Predict 3-5 probable questions for THIS role and this candidate's background — a mix of technical, behavioural and role-specific questions — and for each one give a short model answer outline that draws on the candidate's real resume items. Add guidance on how to open the interview, how to handle a question they cannot answer, and 3-4 sharp questions to ask the interviewer that show they understand the team's real problems. Write 450-550 words. Every predicted question must be specific to this job description, not a generic list.",
  },
  {
    id: "embodiment-exercises",
    title: "Embodiment exercises",
    heading: "7. EMBODIMENT EXERCISES",
    targetWords: "350-450",
    instruction:
      "Turn the lecture into practice. Give 4-5 concrete drills the candidate can do in the days before the interview (for example a 2-minute spoken answer recorded on a phone, a whiteboard sketch, a story to rehearse), each with a clear success check. Name 3 stories from the candidate's real resume that they must have ready, with a one-line prompt for each and the point it should prove. Finish with 3-5 questions to ask the interviewer and a short 'the night before' checklist. Write 350-450 words.",
  },
  {
    id: "execute-the-role",
    title: "How to execute the role",
    heading: "8. HOW TO EXECUTE THE ROLE",
    targetWords: "400-550",
    instruction:
      "Turn everything above into the concrete plan this candidate would bring to the role, using this profession's own language. The same plan has to make sense for a backend engineer, a nurse, a teacher, a marketing manager or a finance analyst, so never assume software, a specific tool or a specific industry — use the vocabulary of the job description. Quality bar: be specific and opinionated; prefer named systems, components and measures over generic wording; if the resume mentions real tools or past work, use them as evidence rather than restating them as intentions; never hedge a trade-off; never end on 'I would spend time learning' — end on the committed first move. Cover these in this exact order: (1) a sequenced 30 / 60 / 90 days plan that moves from learning to shipping a first owned deliverable, saying what they would do, learn and ship in each window and why that order; (2) the first, concrete thing they would build or change — name the actual system, process or artefact and its real components, never a category — and why that one unlocks everything downstream; (3) the workstreams or components it breaks into, using this profession's own vocabulary, and what each one owns; (4) at least three trade-offs, each stated as a real choice with the side the candidate would take and why — for example build versus buy, speed versus correctness, centralise versus federate — expressed in this role's own terms, never a neutral 'whether X or Y'; (5) how they would measure success, using the measures a hiring manager in this role would actually use; (6) two or three risks that would stop a good plan from working, each paired with the mitigation they would put in place; (7) a 60-second version of the plan written as something the candidate could say out loud in the interview room, first person, no bullet points, opening with the first move and closing with a commitment — a decisive claim about what they would build first and the outcome it makes possible, not a plan to decide or to learn first. Ground it in this specific job description and the candidate's real experience; do not give generic career advice. Write 400-550 words.",
  },
] as const;

export const LECTURE_SECTION_COUNT = LECTURE_SECTIONS.length;

export function getLectureSection(sectionId: string): LectureSection | undefined {
  return LECTURE_SECTIONS.find((section) => section.id === sectionId);
}

/** Stored section bodies, keyed by section id so writes may arrive out of order. */
export type LectureSectionMap = Record<string, string>;

export const LECTURE_TITLE = "# ROLE EMBODIMENT LECTURE";

/**
 * Build the markdown lecture from whatever sections have been generated so far.
 * Assembly always follows LECTURE_SECTIONS order, so sections can be written in
 * any order (or retried) without corrupting the lecture.
 */
export function assembleLecture(sections: LectureSectionMap | null | undefined): string {
  if (!sections) {
    return "";
  }

  const body = LECTURE_SECTIONS.flatMap((section) => {
    const text = sections[section.id]?.trim();
    if (!text) {
      return [];
    }
    // Models sometimes repeat the heading despite being asked not to; drop a
    // leading duplicate so the assembled lecture has exactly one heading.
    const withoutHeading = text.replace(
      new RegExp(`^#{1,3}\\s*${section.heading.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\n+`, "i"),
      "",
    );
    return [`## ${section.heading}\n\n${withoutHeading}`];
  });

  if (body.length === 0) {
    return "";
  }

  return `${LECTURE_TITLE}\n\n${body.join("\n\n---\n\n")}\n`;
}
