import { useLayoutEffect, type RefObject } from 'react';

// Measures the widest mushaf text line inside the surface element referenced by
// `ref` and writes --mushaf-line-em (natural line width in em units) onto the
// .quran-lines element, so its font-size can scale per page in Book layout.
export function useMushafLineFit(ref: RefObject<HTMLDivElement | null>, deps: readonly unknown[]) {
  useLayoutEffect(() => {
    const root = ref.current;
    const quranLines = root?.querySelector<HTMLElement>('.quran-lines');
    if (!root || !quranLines) return;

    let active = true;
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
      if (Number.isFinite(em) && em > 8) target.style.setProperty('--mushaf-line-em', em.toFixed(3));
      else target.style.removeProperty('--mushaf-line-em');
    };

    measure();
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
