/**
 * Validate term-page agent CTA prompts (general vs codebase audit).
 */
import {
  isCodebaseAuditPrompt,
  termDataDeclaresCodebaseAudit,
} from "../../lib/term-cta-presentation.mjs";

export { isCodebaseAuditPrompt, termDataDeclaresCodebaseAudit as generalConceptOptsIntoCodebaseAudit };

/** Whether TermLayout passes an explicit agentPrompt override (not the default). */
export function termLayoutHasAgentPromptProp(astroSource) {
  const open = astroSource.match(/<TermLayout[\s\S]*?>/);
  if (!open) return false;
  return /\bagentPrompt\s*=/.test(open[0]);
}

/** Best-effort extraction of agent prompt string literals from a term .astro file. */
export function extractAgentPromptText(astroSource) {
  const inline = astroSource.match(/\bagentPrompt\s*=\s*"([^"]+)"/);
  if (inline) return inline[1];

  const block = astroSource.match(/const\s+agentPrompt\s*=\s*([\s\S]*?);/);
  if (block) {
    const parts = [...block[1].matchAll(/"([^"]*)"/g)].map((m) => m[1]);
    if (parts.length > 0) return parts.join("");
  }
  return null;
}

/**
 * @returns {string|null} failure message, or null if OK
 */
export function checkGeneralConceptTermPageCta(astroSource, slug) {
  if (!termLayoutHasAgentPromptProp(astroSource)) return null;

  const prompt = extractAgentPromptText(astroSource);
  if (!prompt) {
    return `${slug}: general-concept page sets agentPrompt but prompt text could not be parsed — remove the prop to use the apply default, or use a string literal`;
  }
  if (!isCodebaseAuditPrompt(prompt)) return null;
  if (termDataDeclaresCodebaseAudit(astroSource)) return null;

  return (
    `${slug}: general-concept page still has a copied codebase-audit agentPrompt. ` +
    `Remove agentPrompt from TermLayout (apply default) or replace with a prompt that applies ${slug} to the reader's situation. ` +
    `If a repo audit genuinely fits, add cta=codebase-audit to the @termData block and codebaseAuditCta on TermLayout.`
  );
}