/** Defaults for the per-term agent CTA (override via TermLayout `agentPrompt`). */
export function defaultAgentPrompt(term: string): string {
  return `Audit this codebase for ${term}: find every place it shows up (or should), list each with file and line, explain briefly why it matters there, and propose a concrete fix.`;
}

/** Apply-to-life prompt for approved general-concept pages (override when a repo audit fits better). */
export function defaultApplyAgentPrompt(term: string): string {
  return `I'm working on a real decision, argument, or piece of writing. Apply ${term} to my situation: point to where the idea shows up, what I'm missing, and give specific feedback I can act on — do not re-explain the concept. I'll paste my context below:`;
}

export function buildXIntentUrl(term: string, pageUrl: string): string {
  const text = `Today I learned about ${term} — ${pageUrl} (@pnewell4)`;
  return `https://x.com/intent/post?text=${encodeURIComponent(text)}`;
}

export const X_PROFILE_URL = "https://x.com/pnewell4";