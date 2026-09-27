'use client';

import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';

type Gesture = { id: number; x: number; y: number; started: number; axis: 'pending' | 'horizontal' | 'vertical' };
type PageSwipeOptions = {
  pageNumber: number;
  ready: boolean;
  disabled: boolean;
  layout: string;
  onGestureMove: () => void;
  onPageChange: (page: number, beforeDisplay: () => Promise<boolean>) => Promise<boolean>;
};

export function useReaderPageSwipe({ pageNumber, ready, disabled, layout, onGestureMove, onPageChange }: PageSwipeOptions) {
  const viewportRef = useRef<HTMLElement | null>(null);
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const previousRef = useRef<HTMLDivElement | null>(null);
  const nextRef = useRef<HTMLDivElement | null>(null);
  const gestureRef = useRef<Gesture | null>(null);
  const animationsRef = useRef<Animation[]>([]);
  const offsetRef = useRef(0);
  const generationRef = useRef(0);
  const busyRef = useRef(false);
  const suppressClickRef = useRef(false);
  const cancelLongPressRef = useRef(onGestureMove);
  useLayoutEffect(() => { cancelLongPressRef.current = onGestureMove; });

  const releaseGesture = useCallback(() => {
    const id = gestureRef.current?.id;
    gestureRef.current = null;
    viewportRef.current?.classList.remove('is-page-dragging');
    if (id !== undefined && viewportRef.current?.hasPointerCapture(id)) viewportRef.current.releasePointerCapture(id);
  }, []);

  const cancel = useCallback(() => {
    cancelLongPressRef.current();
    generationRef.current += 1;
    busyRef.current = false;
    animationsRef.current.forEach((animation) => animation.cancel());
    animationsRef.current = [];
    offsetRef.current = 0;
    for (const surface of [surfaceRef.current, previousRef.current, nextRef.current]) {
      if (surface) { surface.style.transform = ''; surface.style.visibility = ''; }
    }
    releaseGesture();
  }, [releaseGesture]);

  function surfaces() {
    const width = surfaceRef.current?.getBoundingClientRect().width ?? 440;
    const top = layout === 'Book' ? viewportRef.current?.scrollTop ?? 0 : 0;
    return [
      { element: surfaceRef.current, shift: 0, top: 0 },
      { element: previousRef.current, shift: width, top },
      { element: nextRef.current, shift: -width, top },
    ];
  }

  function setOffset(offset: number) {
    offsetRef.current = offset;
    for (const { element, shift, top } of surfaces()) {
      if (!element) continue;
      element.style.transform = `translate3d(${offset + shift}px,${top}px,0)`;
      element.style.visibility = 'visible';
    }
  }

  async function animateTo(offset: number, duration: number) {
    if (!surfaceRef.current) return false;
    const start = offsetRef.current;
    animationsRef.current.forEach((animation) => animation.cancel());
    const pages = surfaces();
    setOffset(offset);
    const startTime = document.timeline.currentTime;
    const animations = pages.flatMap(({ element, shift, top }) => {
      if (!element) return [];
      const animation = element.animate([
        { transform: `translate3d(${start + shift}px,${top}px,0)` },
        { transform: `translate3d(${offset + shift}px,${top}px,0)` },
      ], {
        duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : duration,
        easing: 'cubic-bezier(.22,.7,.25,1)',
      });
      if (typeof startTime === 'number') animation.startTime = startTime;
      return [animation];
    });
    animationsRef.current = animations;
    try { await Promise.all(animations.map((animation) => animation.finished)); return true; }
    catch { return false; }
    finally { if (animationsRef.current === animations) { animationsRef.current = []; animations.forEach((animation) => animation.cancel()); } }
  }

  async function settle() {
    busyRef.current = true;
    const generation = generationRef.current;
    await animateTo(0, 180);
    if (generation === generationRef.current) busyRef.current = false;
  }

  async function turnPage(next: number) {
    if (!ready || disabled || busyRef.current || next < 1 || next > 604 || next === pageNumber) return;
    onGestureMove();
    releaseGesture();
    busyRef.current = true;
    const generation = ++generationRef.current;
    // Arabic page order: the next page sits to the left and enters on a rightward swipe.
    const direction = next > pageNumber ? 1 : -1;
    const changed = await onPageChange(next, async () => {
      if (generation !== generationRef.current) return false;
      if (!(direction > 0 ? nextRef.current : previousRef.current)) return false;
      const width = surfaceRef.current?.getBoundingClientRect().width ?? 440;
      const finished = await animateTo(direction * width, 260);
      return finished && generation === generationRef.current;
    });
    if (!changed && generation === generationRef.current) {
      await settle();
    }
  }

  useLayoutEffect(() => {
    if (viewportRef.current) viewportRef.current.scrollTop = 0;
    if (surfaceRef.current) surfaceRef.current.scrollTop = 0;
    // The incoming page is already centered. Swap content and reset the rail
    // in the same layout commit, before the browser paints another frame.
    cancel();
  }, [pageNumber, layout, cancel]);

  useEffect(() => {
    // Cancel a gesture when its surface changes or the screen rotates.
    const onVisibilityChange = () => { if (document.hidden) cancel(); };
    window.addEventListener('resize', cancel);
    window.addEventListener('blur', cancel);
    document.addEventListener('visibilitychange', onVisibilityChange);
    const route = viewportRef.current?.closest('.route-viewport');
    const observer = new MutationObserver(() => { if (route?.hasAttribute('hidden')) cancel(); });
    if (route) observer.observe(route, { attributes: true, attributeFilter: ['hidden'] });
    return () => {
      window.removeEventListener('resize', cancel);
      window.removeEventListener('blur', cancel);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      observer.disconnect();
      cancel();
    };
  }, [disabled, layout, cancel]);

  function onPointerDown(event: ReactPointerEvent<HTMLElement>) {
    if (!event.isPrimary) { if (gestureRef.current) { onGestureMove(); releaseGesture(); void settle(); } return; }
    if (event.button !== 0 || !ready || disabled || busyRef.current) { onGestureMove(); return; }
    suppressClickRef.current = false;
    if ((event.target as HTMLElement).closest('button,input,select,textarea,a')) return;
    gestureRef.current = { id: event.pointerId, x: event.clientX, y: event.clientY, started: performance.now(), axis: 'pending' };
  }

  function onPointerMove(event: ReactPointerEvent<HTMLElement>) {
    const gesture = gestureRef.current;
    if (!gesture || gesture.id !== event.pointerId) return;
    const dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    if (gesture.axis === 'pending' && Math.hypot(dx, dy) > 9) {
      onGestureMove();
      if (Math.abs(dx) > Math.abs(dy) * 1.3) {
        gesture.axis = 'horizontal';
        suppressClickRef.current = true;
        event.currentTarget.setPointerCapture(event.pointerId);
        event.currentTarget.classList.add('is-page-dragging');
      } else { gesture.axis = 'vertical'; }
    }
    if (gesture.axis !== 'horizontal') return;
    event.preventDefault();
    const atBoundary = (pageNumber === 1 && dx < 0) || (pageNumber === 604 && dx > 0);
    const width = surfaceRef.current?.getBoundingClientRect().width ?? event.currentTarget.clientWidth;
    const neighborReady = dx > 0 ? !!nextRef.current : !!previousRef.current;
    const offset = atBoundary ? dx * .16 : neighborReady ? Math.max(-width, Math.min(width, dx)) : 0;
    setOffset(offset);
  }

  function onPointerUp(event: ReactPointerEvent<HTMLElement>) {
    const gesture = gestureRef.current;
    if (!gesture || gesture.id !== event.pointerId) return;
    const horizontal = gesture.axis === 'horizontal';
    const dx = event.clientX - gesture.x;
    const elapsed = Math.max(1, performance.now() - gesture.started);
    releaseGesture();
    onGestureMove();
    if (!horizontal) return;
    const threshold = Math.min(110, Math.max(48, (surfaceRef.current?.getBoundingClientRect().width ?? event.currentTarget.clientWidth) * .16));
    const next = pageNumber + (dx > 0 ? 1 : -1);
    if ((Math.abs(dx) >= threshold || (Math.abs(dx) > 28 && Math.abs(dx) / elapsed > .45)) && next >= 1 && next <= 604) void turnPage(next);
    else void settle();
  }

  function onPointerCancel() {
    if (!gestureRef.current) return;
    releaseGesture();
    onGestureMove();
    void settle();
  }

  return {
    viewportRef, surfaceRef, previousRef, nextRef, turnPage, cancel,
    handlers: {
      onPointerDown, onPointerMove, onPointerUp, onPointerCancel,
      onLostPointerCapture: onPointerCancel,
      onPointerLeave: () => { if (gestureRef.current?.axis === 'pending') { releaseGesture(); onGestureMove(); } },
      onClickCapture: (event: React.MouseEvent<HTMLElement>) => {
        if (event.detail > 0 && (suppressClickRef.current || busyRef.current)) { event.preventDefault(); event.stopPropagation(); }
      },
      onDragStart: (event: React.DragEvent<HTMLElement>) => event.preventDefault(),
      onContextMenu: (event: React.MouseEvent<HTMLElement>) => event.preventDefault(),
    },
  };
}
