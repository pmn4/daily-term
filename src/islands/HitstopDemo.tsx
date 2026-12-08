import { useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { useReducedMotion } from "motion/react";

const BASE_FPS = 60;

export default function HitstopDemo() {
  const arenaRef = useRef<HTMLDivElement>(null);
  const fighterRef = useRef<HTMLDivElement>(null);
  const impactRef = useRef<HTMLDivElement>(null);
  const [frames, setFrames] = useState(8);
  const [playing, setPlaying] = useState(false);
  const reduced = useReducedMotion();

  const playStrike = () => {
    if (!fighterRef.current || !arenaRef.current || !impactRef.current || playing) return;
    setPlaying(true);
    const f = fighterRef.current;
    const impact = impactRef.current;
    const stopFrames = reduced ? 0 : frames;
    const stopMs = (stopFrames / BASE_FPS) * 1000;

    gsap.killTweensOf([f, impact]);
    gsap.set(f, { x: 0, filter: "none" });
    gsap.set(impact, { scale: 0, opacity: 0 });

    const tl = gsap.timeline({
      onComplete: () => setPlaying(false),
    });

    tl.to(f, {
      x: 110,
      duration: reduced ? 0.35 : 0.22,
      ease: "power3.in",
    })
      .add(() => {
        gsap.set(impact, { scale: 1.4, opacity: 1 });
        if (stopMs > 0) {
          tl.pause();
          window.setTimeout(() => tl.resume(), stopMs);
        }
      })
      .to(
        impact,
        {
          scale: reduced ? 1 : 2.2,
          opacity: 0,
          duration: reduced ? 0.2 : 0.35,
          ease: "power2.out",
        },
        "<"
      )
      .to(
        f,
        {
          x: 0,
          duration: 0.45,
          ease: "elastic.out(1, 0.55)",
        },
        stopMs > 0 ? `+=${stopMs / 1000}` : "+=0"
      );
  };

  useEffect(() => {
    return () => gsap.killTweensOf([fighterRef.current, impactRef.current]);
  }, []);

  return (
    <div className="hitstop-demo">
      <div className="hitstop-controls">
        <label htmlFor="hitstop-range">
          Hitstop frames <strong>{frames}</strong>
        </label>
        <input
          id="hitstop-range"
          type="range"
          min={0}
          max={18}
          value={frames}
          onChange={(e) => setFrames(Number(e.target.value))}
        />
        <button type="button" onClick={playStrike} disabled={playing}>
          {playing ? "Striking…" : "Strike"}
        </button>
      </div>
      <div ref={arenaRef} className="hitstop-arena" aria-live="polite">
        <div ref={fighterRef} className="hitstop-fighter">
          <span>YOU</span>
        </div>
        <div ref={impactRef} className="hitstop-impact" aria-hidden="true" />
        <div className="hitstop-dummy">FOE</div>
      </div>
      <p className="hitstop-note">
        {reduced
          ? "Reduced motion: strike runs with no freeze."
          : "Timeline pauses for the selected frames at the moment of contact."}
      </p>
      <style>{`
        .hitstop-demo { display: flex; flex-direction: column; gap: 0.85rem; }
        .hitstop-controls { display: grid; gap: 0.5rem; padding: 0.85rem 1rem; border-radius: 14px; background: rgba(30,8,18,0.85); border: 1px solid rgba(244,63,94,0.25); }
        .hitstop-controls label { font-size: 0.9rem; }
        .hitstop-controls input[type=range] { width: 100%; accent-color: #fb7185; }
        .hitstop-controls button { font: inherit; font-weight: 700; padding: 0.55rem 1rem; border-radius: 10px; border: none; background: linear-gradient(135deg,#fb7185,#f43f5e); color: #fff; cursor: pointer; }
        .hitstop-controls button:disabled { opacity: 0.6; cursor: wait; }
        .hitstop-arena { position: relative; height: min(48vw, 240px); border-radius: 16px; background: radial-gradient(ellipse at 50% 100%, #451a2a 0%, #0f0a0c 55%); border: 1px solid rgba(255,255,255,0.08); overflow: hidden; }
        .hitstop-fighter { position: absolute; left: 12%; bottom: 28%; width: 56px; height: 72px; background: linear-gradient(180deg,#fecdd3,#f43f5e); border-radius: 12px 12px 8px 8px; display: grid; place-items: center; font-size: 0.65rem; font-weight: 800; color: #4c0519; box-shadow: 0 12px 30px rgba(244,63,94,0.35); will-change: transform; }
        .hitstop-dummy { position: absolute; right: 14%; bottom: 28%; width: 52px; height: 68px; background: linear-gradient(180deg,#334155,#0f172a); border-radius: 10px; display: grid; place-items: center; font-size: 0.6rem; font-weight: 700; color: #94a3b8; }
        .hitstop-impact { position: absolute; left: 58%; bottom: 38%; width: 48px; height: 48px; border-radius: 50%; background: radial-gradient(circle, #fff 0%, #fda4af 40%, transparent 70%); pointer-events: none; transform: scale(0); opacity: 0; will-change: transform, opacity; }
        .hitstop-note { margin: 0; font-size: 0.85rem; opacity: 0.75; line-height: 1.45; }
      `}</style>
    </div>
  );
}