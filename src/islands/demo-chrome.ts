/** Shared island UI chrome — font inheritance and tap targets. ~Nas (probably) */
export const demoChromeCss = `
  .dt-demo-root {
    font-family: system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
    color: inherit;
    max-width: 100%;
  }
  .dt-demo-root button,
  .dt-demo-root input[type="range"],
  .dt-demo-root label {
    font: inherit;
    color: inherit;
  }
  .dt-demo-root button {
    min-height: 44px;
    min-width: 44px;
  }
  .dt-demo-root input[type="range"] {
    width: 100%;
    height: 28px;
    accent-color: var(--demo-accent, #5eead4);
    cursor: pointer;
  }
  .dt-demo-root .dt-toggle {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    cursor: pointer;
    min-height: 44px;
  }
  .dt-demo-root .dt-toggle input {
    position: absolute;
    opacity: 0;
    width: 0;
    height: 0;
  }
  .dt-demo-root .dt-toggle-ui {
    width: 44px;
    height: 26px;
    border-radius: 999px;
    background: rgba(255,255,255,0.15);
    border: 1px solid rgba(255,255,255,0.2);
    position: relative;
    flex-shrink: 0;
  }
  .dt-demo-root .dt-toggle-ui::after {
    content: "";
    position: absolute;
    top: 3px;
    left: 3px;
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: #94a3b8;
    transition: transform 0.2s ease, background 0.2s ease;
  }
  .dt-demo-root .dt-toggle input:checked + .dt-toggle-ui {
    background: rgba(251,191,36,0.35);
    border-color: rgba(251,191,36,0.5);
  }
  .dt-demo-root .dt-toggle input:checked + .dt-toggle-ui::after {
    transform: translateX(18px);
    background: #fbbf24;
  }
  .dt-demo-root .dt-transport button {
    min-width: 44px;
    padding: 0.5rem 0.85rem;
  }
`;