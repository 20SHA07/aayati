import { useLayoutEffect, type RefObject } from 'react';

// Measures the widest mushaf text line inside the surface element referenced by
// `ref` and writes --mushaf-line-em (natural line width in em units) onto the
// .quran-lines element, so its font-size can scale per page in Book layout.
// The width in em belongs to the page and its font, not to the screen. The
// neighbouring pages are measured before they are turned to, so a page turn can
// use the known value and lay the page out once instead of two or three times.
const knownFits = new Map<string, string>();

export function useMushafLineFit(ref: RefObject<HTMLDivElement | null>, deps: readonly unknown[]) {
  useLayoutEffect(() => {
    const root = ref.current;
    const quranLines = root?.querySelector<HTMLElement>('.quran-lines');
    if (!root || !quranLines) return;

    let active = true;
    const keyOf = (target: HTMLElement) => `${root.dataset.readerPage ?? ''}|${target.className.replace(' verse-picked', '')}|${target.style.fontFamily}`;
    const measure = () => {
      if (!active) return;
      const target = ref.current?.querySelector<HTMLElement>('.quran-lines');
      if (!target || target.classList.contains('qcf-pending')) return;
      const fontSize = parseFloat(getComputedStyle(target).fontSize);
      if (!fontSize) return;
      const lines = target.querySelectorAll<HTMLElement>('.mushaf-text-line:not(.empty-line)');
      let widest = 0;
      lines.forEach((line) => {
        let natural = 0;
        const children = line.children;
        for (let index = 0; index < children.length; index += 1) {
          natural += children[index].getBoundingClientRect().width;
        }
        // Justified lines need only a floor gap; centered lines pay their fixed CSS gap.
        const gap = line.classList.contains('centered-line') ? 0.17 : 0.07;
        natural += gap * fontSize * Math.max(0, children.length - 1);
        if (natural > widest) widest = natural;
      });
      const em = widest / fontSize;
      const fit = Number.isFinite(em) && em > 8 ? em.toFixed(3) : '';
      if (fit && root.dataset.readerPage) knownFits.set(keyOf(target), fit);
      const now = target.style.getPropertyValue('--mushaf-line-em');
      // Rounding moves the last digits a little; that is not worth another layout.
      if (fit ? Math.abs(Number(now) - Number(fit)) < 0.02 : !now) return;
      if (fit) target.style.setProperty('--mushaf-line-em', fit);
      else target.style.removeProperty('--mushaf-line-em');
    };

    const known = knownFits.get(keyOf(quranLines));
    if (known) quranLines.style.setProperty('--mushaf-line-em', known);
    else measure();
    void document.fonts.ready.then(() => { if (active) measure(); });
    // Measuring resizes the observed element, so wait a frame; doing it inside
    // the observer callback raises "ResizeObserver loop" errors.
    let frame = 0;
    const observer = new ResizeObserver(() => { cancelAnimationFrame(frame); frame = requestAnimationFrame(measure); });
    observer.observe(quranLines);
    return () => { active = false; cancelAnimationFrame(frame); observer.disconnect(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- callers choose the dep list.
  }, [ref, ...deps]);
}
