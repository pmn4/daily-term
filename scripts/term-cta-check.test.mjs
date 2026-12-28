import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
  checkGeneralConceptTermPageCta,
  isCodebaseAuditPrompt,
} from "./lib/term-cta-check.mjs";
import { resolveTermCtaPresentation } from "../lib/term-cta-presentation.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

test("resolveTermCtaPresentation matches prompt for general vs CS", () => {
  const audit =
    "Audit this codebase for Psychology: find each with file and line, explain why, fix.";
  assert.equal(
    resolveTermCtaPresentation({ isGeneralConcept: false, resolvedPrompt: audit }),
    "repo"
  );
  assert.equal(
    resolveTermCtaPresentation({ isGeneralConcept: true, resolvedPrompt: audit }),
    "repo"
  );
  assert.equal(
    resolveTermCtaPresentation({
      isGeneralConcept: true,
      resolvedPrompt: "Custom repo review without standard opener",
      codebaseAuditOptIn: true,
    }),
    "repo"
  );
  assert.equal(
    resolveTermCtaPresentation({
      isGeneralConcept: true,
      resolvedPrompt: "Apply Psychology to my draft — specific feedback, do not re-explain.",
    }),
    "apply"
  );
});

test("detects codebase audit prompts", () => {
  assert.ok(isCodebaseAuditPrompt("Audit this codebase for I/O amplification: find each with file and line"));
  assert.ok(!isCodebaseAuditPrompt("Apply Psychology to my situation — do not re-explain"));
});

test("copied CS seed prompt on general slug fails check", () => {
  const io = fs.readFileSync(path.join(ROOT, "src/terms/io-amplification.astro"), "utf8");
  const fakePsychology = io.replace(/io-amplification/g, "psychology").replace(/I\/O Amplification/g, "Psychology");
  const msg = checkGeneralConceptTermPageCta(fakePsychology, "psychology");
  assert.ok(msg, "expected failure for copied audit prompt");
  assert.match(msg, /psychology/i);
});

test("general page without agentPrompt override passes", () => {
  const src = `---
import TermLayout from "../layouts/TermLayout.astro";
---
<TermLayout entry={entry} prev={prev} next={next}>
`;
  assert.equal(checkGeneralConceptTermPageCta(src, "psychology"), null);
});

test("npm run check fails on copied psychology page fixture", () => {
  const fixture = path.join(ROOT, "src/terms/psychology.astro");
  const original = fs.readFileSync(fixture, "utf8");
  const io = fs.readFileSync(path.join(ROOT, "src/terms/io-amplification.astro"), "utf8");
  const body = io.replace(/io-amplification/g, "psychology").replace(/I\/O Amplification/g, "Psychology");
  fs.writeFileSync(fixture, body);
  try {
    const r = spawnSync("node", ["scripts/check.mjs"], { cwd: ROOT, encoding: "utf8" });
    assert.notEqual(r.status, 0, "check should fail");
    assert.match(r.stderr + r.stdout, /psychology.*codebase-audit|copied codebase-audit/i);
    assert.doesNotMatch(r.stderr, /TypeError/);
  } finally {
    // Restore the published page — unlinking broke later CI steps that expect this file.
    fs.writeFileSync(fixture, original);
  }
});