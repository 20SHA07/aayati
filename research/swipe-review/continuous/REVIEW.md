# Continuous page slide

September 10, 2026. Follow-up correction for the black interval between page turns.

- Replaced sequential outgoing/incoming animations with simultaneous page motion on one timeline.
- Adjacent pages are rendered in advance with their own Quran fonts, text, headers, and translation content. A turn that outruns prefetch mounts the prepared page before starting the animation.
- Page spacing matches the actual rendered page width, inside a clipped reading window, including the narrower centered desktop Mushaf.
- The centered preview becomes the active page in the same layout commit, without a second animation or blank frame.
- Previews are inert, hidden from screen readers, and do not inherit the current page's recitation or reveal state.

Verified mid-transition screenshots on phone (440×955), iPad (1024×1366), desktop (1280×720), and landscape (844×390). Mid-transition measurements show the outgoing right edge and incoming left edge coincide, covering the reading window. Existing font sizes and frame dimensions remain unchanged.

Also verified reverse turns, short-drag cancellation at landscape scrollTop 620, completed landscape turns returning to scrollTop 0, translation turns from scrolled text, and working size controls afterward. No text selection or document horizontal overflow. Independent code review found no blocking regression. Production build, TypeScript, and changed-component ESLint passed.

Restored the observed starting position, page 14, Book layout, with verses shown; viewport override reset. Captures: `phone-mid-slide.png` and `phone-settled.png`. Browser viewport simulations were used, not physical touch-device tests.
