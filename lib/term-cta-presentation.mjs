/**
 * Shared CTA presentation rules (apply vs repo audit). No I/O — safe for Node check and Astro.
 */

export function isCodebaseAuditPrompt(text) {
  if (!text || typeof text !== "string") return false;
  const t = text.trim();
  if (/^Audit this codebase\b/i.test(t)) return true;
  if (/\bfind\b[\s\S]{0,120}\bfile and line\b/i.test(t)) return true;
  return false;
}

/** @termData cta=codebase-audit on general-concept pages (deliberate repo-audit CTA). */
export function termDataDeclaresCodebaseAudit(astroSource) {
  return (
    /@termData[^\n]*\bcta=codebase-audit\b/.test(astroSource) ||
    /\bcta=codebase-audit\b/.test(astroSource.slice(0, 600))
  );
}

/**
 * @returns {"apply" | "repo"}
 */
export function resolveTermCtaPresentation({
  isGeneralConcept,
  resolvedPrompt,
  codebaseAuditOptIn = false,
}) {
  if (!isGeneralConcept) return "repo";
  if (codebaseAuditOptIn || isCodebaseAuditPrompt(resolvedPrompt)) return "repo";
  return "apply";
}