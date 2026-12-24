'use client';

import { useEffect, useRef, type RefObject } from 'react';
import { glassTarget, SETTLE_MS, staysAhead } from './glass-target';

/** Space above and below the word, for the marks that reach past its line. */
const ROOM = 5;
/** The drop reaches 8px past the word on each side, but never past the page. */
const EDGE = 9;

/**
 * A drop of glass that rides over the word being recited. It watches the page
 * for the marks the reader already makes, once a frame at most, so following
 * the voice costs the reader nothing extra.
 */
export function GlassBubble({ surfaceRef, live }: { surfaceRef: RefObject<HTMLElement | null>; live: boolean }) {
  const layerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const surface = surfaceRef.current; const layer = layerRef.current; const drop = layer?.firstElementChild as HTMLElement | null;
    if (!live || !surface || !layer || !drop) return;
    let frame = 0; let later = 0; let flow: Animation | null = null; let at: { key: string; top: number; left: number; width: number; since: number } | null = null;
    const place = (moved: boolean) => {
      frame = 0;
      const tokens = [...surface.querySelectorAll<HTMLElement>('[data-word-key]')];
      const words = tokens.map((item) => ({
        active: item.classList.contains('active-word'), waiting: item.classList.contains('waiting-word'),
        hidden: item.matches('.hidden-word, .hidden-flow-word'), drawing: item.dataset.letters !== undefined,
      }));
      const target = glassTarget(words);
      const from = at ? tokens.findIndex((item) => item.dataset.wordKey === at?.key) : -1;
      const rested = at ? performance.now() - at.since : 0;
      const stay = target >= 0 && staysAhead(words, from, target, rested);
      window.clearTimeout(later);
      if (stay) later = window.setTimeout(soon, SETTLE_MS - rested + 20);
      const token = tokens[stay ? from : target];
      if (!token) { drop.classList.remove('shown'); at = null; return; }
      drop.classList.toggle('held', token.classList.contains('waiting-word'));
      const key = token.dataset.wordKey ?? '';
      if (key === at?.key && !moved) return;
      const word = token.getClientRects()[0]; const box = layer.getBoundingClientRect();
      if (!word) return;
      const top = word.top - box.top; const left = word.left - box.left;
      if (at && key === at.key && Math.abs(top - at.top) < 1 && Math.abs(left - at.left) < 1 && Math.abs(word.width - at.width) < 1) return;
      const shifted = moved && key === at?.key;
      const line = !at || Math.abs(top - at.top) > word.height / 2;
      // Along a line the drop flows; to another line it lands afresh. The flow is a
      // transform only, so the graphics chip draws it and a busy page cannot make it stutter.
      const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const before = !line && !shifted && !still ? drop.getBoundingClientRect() : null;
      flow?.cancel(); flow = null;
      drop.style.top = `${top - ROOM}px`; drop.style.height = `${word.height + 2 * ROOM}px`;
      drop.style.left = `${Math.max(EDGE, left)}px`; drop.style.right = `${Math.max(EDGE, box.right - word.right)}px`;
      drop.classList.add('shown');
      if (before) {
        const to = drop.getBoundingClientRect();
        flow = drop.animate([{ transform: `translateX(${before.left + before.width / 2 - to.left - to.width / 2}px) scaleX(${before.width / Math.max(1, to.width)})` }, { transform: 'none' }], { duration: 240, easing: 'cubic-bezier(.2, .8, .3, 1)' });
      }
      if (line && key !== at?.key && !still) flow = drop.animate([{ opacity: 0, scale: '.72' }, { opacity: 1, scale: '1.05', offset: 0.6 }, { opacity: 1, scale: '1' }], { duration: 260, easing: 'ease-out' });
      at = { key, top, left, width: word.width, since: key === at?.key ? at.since : performance.now() };
    };
    function soon() { if (!frame) frame = requestAnimationFrame(() => place(false)); }
    const marks = new MutationObserver(soon);
    marks.observe(surface, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'data-letters'] });
    const size = new ResizeObserver(() => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => place(true)); });
    size.observe(surface);
    // The page can shift under the glass without changing size: a short page is
    // centred again when the bars around it come and go, or a font arrives.
    const check = window.setInterval(() => { if (!frame) frame = requestAnimationFrame(() => place(true)); }, 250);
    return () => { window.clearInterval(check); marks.disconnect(); size.disconnect(); cancelAnimationFrame(frame); window.clearTimeout(later); flow?.cancel(); drop.classList.remove('shown'); };
  }, [live, surfaceRef]);
  return <div ref={layerRef} className={live ? 'glass-layer live' : 'glass-layer'} aria-hidden="true"><i /></div>;
}
