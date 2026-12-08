/** Defaults for the per-term agent CTA (override via TermLayout `agentPrompt`). */
export function defaultAgentPrompt(term: string): string {
  return `Search this codebase for instances of "${term}" — implementations, comments, config, or docs. Summarize the most relevant matches and how each one uses the idea.`;
}

export function buildXIntentUrl(term: string, pageUrl: string): string {
  const text = `Today I learned about ${term} — ${pageUrl} (@pnewell4)`;
  return `https://x.com/intent/post?text=${encodeURIComponent(text)}`;
}

export const X_PROFILE_URL = "https://x.com/pnewell4";