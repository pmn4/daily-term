/** Defaults for the per-term agent CTA (override via TermLayout `agentPrompt`). */
export function defaultAgentPrompt(term: string): string {
  return `Audit this codebase for ${term}: find every place it shows up (or should), list each with file and line, explain briefly why it matters there, and propose a concrete fix.`;
}

export function buildXIntentUrl(term: string, pageUrl: string): string {
  const text = `Today I learned about ${term} — ${pageUrl} (@pnewell4)`;
  return `https://x.com/intent/post?text=${encodeURIComponent(text)}`;
}

export const X_PROFILE_URL = "https://x.com/pnewell4";