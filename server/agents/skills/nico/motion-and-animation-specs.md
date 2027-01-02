# Motion and Animation Specs

## When to Use
Use for animated logos, micro-interactions, UI transitions, animated explainers, data reveals, hero loops, and short-form video/reel storyboards.

## Rules
- Prefer crisp, purposeful motion: one primary focal movement per beat, short snappy durations (150-400ms UI, 300-800ms reveals, 3-8s loops).
- Always specify easing (e.g., cubic-bezier values or spring stiffness/damping) and respect `prefers-reduced-motion` on web deliverables.
- When delivering code-based animation, write clean self-contained SVG/CSS/JS/Canvas ready for Ada or web embedding.
- Keep captions/text readable on mobile (minimum hold time for each text beat).

## Deliverable Structure
1. **Design ID**: `DESIGN-MOTION-[YYYY-MM-DD]-[TOPIC-SLUG]` or `DESIGN-STORYBOARD-...` (UTC+8).
2. **Beat Sheet / Timeline**: timestamped frames (`0.0s-1.2s`, etc.), visual action, overlay text, transition out.
3. **Motion Spec**: canvas size, fps (24/30/60), duration, loop behavior, easing curves, audio/SFX cues if video.
4. **Implementation**: working SVG/CSS keyframes or Canvas snippet (or Lottie/After Effects spec).
5. **Fallback**: static poster frame / reduced-motion state.
