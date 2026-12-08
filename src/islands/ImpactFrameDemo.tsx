import { useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { motion } from "motion/react";

const TOTAL = 24;
const HIT_AT = 14;

export default function ImpactFrameDemo() {
  const [frame, setFrame] = useState(0);
  const [invertFlash, setInvertFlash] = useState(true);
  const stripRef = useRef<HTMLDivElement>(null);
  const reduced =
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const isImpact = frame === HIT_AT;
  const showFlash = invertFlash && isImpact && !reduced;

  useEffect(() => {
    if (!stripRef.current) return;
    gsap.to(stripRef.current, {
      x: -frame * 52,
      duration: reduced ? 0 : 0.18,
      ease: "power2.out",
    });
  }, [frame, reduced]);

  const step = (delta: number) => {
    setFrame((f) => Math.max(0, Math.min(TOTAL - 1, f + delta)));
  };

  const playSwing = () => {
    if (reduced) {
      setFrame(HIT_AT);
      return;
    }
  const tl = gsap.timeline();
    setFrame(0);
    for (let i = 1; i <= HIT_AT + 4; i++) {
      tl.add(() => setFrame(i));
      tl.to({}, { duration: i === HIT_AT ? 0.08 : 0.045 });
    }
  };

  return (
    <div className={`impact-demo ${showFlash ? "is-flash" : ""}`}>
      <div className="impact-controls">
        <label className="impact-check">
          <input type="checkbox" checked={invertFlash} onChange={(e) => setInvertFlash(e.target.checked)} />
          Impact frame (invert flash)
        </label>
        <div className="impact-transport">
          <button type="button" onClick={() => step(-1)} aria-label="Previous frame">
            ‹
          </button>
          <span>
            Frame <strong>{frame}</strong> / {TOTAL - 1}
          </span>
          <button type="button" onClick={() => step(1)} aria-label="Next frame">
            ›
          </button>
          <button type="button" className="impact-play" onClick={playSwing}>
            Play swing
          </button>
        </div>
      </div>
      <motion.div
        className="impact-stage"
        animate={showFlash ? { scale: [1, 1.02, 1] } : { scale: 1 }}
        transition={{ duration: 0.12 }}
      >
        <motion.div
          className="impact-samurai"
          animate={{
            rotate: frame < HIT_AT ? -40 + frame * 8 : -40 + HIT_AT * 8 - (frame - HIT_AT) * 4,
            x: frame < HIT_AT ? frame * 4 : HIT_AT * 4,
          }}
          transition={{ duration: reduced ? 0 : 0.12, ease: [0.22, 1, 0.36, 1] }}
        >
          <svg viewBox="0 0 120 160" width="100" height="130" aria-hidden="true">
            <defs>
              <linearGradient id="blade" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#f8fafc" />
                <stop offset="100%" stopColor="#94a3b8" />
              </linearGradient>
            </defs>
            <rect x="48" y="70" width="24" height="50" rx="6" fill="#1e293b" />
            <path
              d="M60 20 L72 75 L60 85 L48 75 Z"
              fill="url(#blade)"
              stroke={isImpact ? "#fff" : "transparent"}
              strokeWidth="2"
            />
          </svg>
        </motion.div>
        <div ref={stripRef} className="impact-strip" aria-hidden="true">
          {Array.from({ length: TOTAL }).map((_, i) => (
            <motion.div
              key={i}
              className={`frame-cell ${i === HIT_AT ? "is-hit" : ""} ${i === frame ? "is-current" : ""}`}
              data-frame={i}
            />
          ))}
        </div>
      </motion.div>
      <p className="impact-caption">
        {isImpact
          ? "Impact frame — one beat of inverted color sells the hit."
          : "Scrub frames or play the swing; watch frame 14."}
      </p>
      <style>{`
        .impact-demo { display: flex; flex-direction: column; gap: 0.85rem; transition: filter 0.05s linear; }
        .impact-demo.is-flash { filter: invert(1) contrast(1.2); }
        .impact-controls { padding: 0.85rem 1rem; border-radius: 14px; background: rgba(12,15,24,0.9); border: 1px solid rgba(255,255,255,0.1); display: grid; gap: 0.6rem; }
        .impact-check { display: flex; align-items: center; gap: 0.5rem; font-weight: 600; cursor: pointer; }
        .impact-transport { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; }
        .impact-transport button { font: inherit; width: 2.25rem; height: 2.25rem; border-radius: 8px; border: 1px solid rgba(255,255,255,0.15); background: rgba(255,255,255,0.06); color: inherit; cursor: pointer; }
        .impact-play { width: auto !important; padding: 0 0.85rem !important; font-weight: 650; }
        .impact-stage { position: relative; height: min(50vw, 260px); border-radius: 16px; background: radial-gradient(circle at 50% 80%, #1e293b, #020617); border: 1px solid rgba(255,255,255,0.1); overflow: hidden; display: grid; place-items: center; }
        .impact-samurai { transform-origin: 50% 80%; }
        .impact-strip { position: absolute; bottom: 12px; left: 50%; margin-left: -26px; display: flex; gap: 4px; will-change: transform; }
        .frame-cell { width: 10px; height: 28px; border-radius: 3px; background: rgba(255,255,255,0.12); flex-shrink: 0; }
        .frame-cell.is-hit { background: #f8fafc; box-shadow: 0 0 12px #fff; }
        .frame-cell.is-current { outline: 2px solid #38bdf8; outline-offset: 2px; }
        .impact-caption { margin: 0; font-size: 0.88rem; opacity: 0.8; }
        @media (prefers-reduced-motion: reduce) {
          .impact-demo.is-flash { filter: none; }
          .frame-cell.is-hit { background: #38bdf8; }
        }
      `}</style>
    </div>
  );
}