/** One owned clip, with cancellation and an end guard driven by the media clock. */
export function startAudioPlayback(audio: HTMLAudioElement, options: {
  url: string;
  startSeconds?: number | null;
  endSeconds?: number | null;
  rate?: number;
  onTime?: (seconds: number) => void;
}) {
  let done = false;
  let positioned = false;
  let metadataReady = false;
  let frame = 0;
  const muted = audio.muted;
  let settle!: (completed: boolean) => void;
  let fail!: (error: Error) => void;
  const completion = new Promise<boolean>((resolve, reject) => { settle = resolve; fail = reject; });
  function finish(completed: boolean, error?: Error) {
    if (done) return;
    done = true;
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    audio.onloadedmetadata = null; audio.onseeked = null; audio.onseeking = null;
    audio.ontimeupdate = null; audio.onended = null; audio.onerror = null; audio.onplaying = null;
    audio.pause(); audio.muted = muted;
    if (error) fail(error); else settle(completed);
  }
  function update() {
    if (done || !positioned || audio.seeking) return;
    if (options.endSeconds != null && audio.currentTime >= options.endSeconds) { finish(true); return; }
    options.onTime?.(audio.currentTime);
  }
  function positionedAtStart() {
    if (done || !metadataReady) return;
    positioned = true; audio.muted = muted; update();
  }
  const metadata = () => {
    if (done || metadataReady) return;
    metadataReady = true;
    try {
      audio.playbackRate = options.rate ?? 1;
      if (options.startSeconds != null) audio.currentTime = options.startSeconds;
      if (!audio.seeking) positionedAtStart();
    } catch { finish(false, new Error('The recording could not seek to this passage.')); }
  };
  audio.onloadedmetadata = metadata;
  audio.onseeking = () => { positioned = false; };
  audio.onseeked = positionedAtStart;
  audio.ontimeupdate = update;
  audio.onplaying = update;
  audio.onended = () => { if (positioned) finish(true); };
  audio.onerror = () => finish(false, new Error('The recording could not play.'));
  // A reused surah element may still be at the previous verse's offset.
  // Neither end guards nor highlights may use that clock before this seek.
  const tick = () => { frame = 0; update(); if (!done) frame = requestAnimationFrame(tick); };
  try {
    if (options.startSeconds != null && options.startSeconds > 0) audio.muted = true;
    audio.preload = 'auto'; audio.src = options.url;
    audio.defaultPlaybackRate = options.rate ?? 1; audio.playbackRate = options.rate ?? 1;
    if (audio.readyState >= 1) metadata();
    if (!done) frame = requestAnimationFrame(tick);
    if (!done) void audio.play().catch(() => finish(false, new Error('The recording could not play.')));
  }
  catch { finish(false, new Error('The recording could not play.')); }
  return { completion, stop: () => finish(false) };
}
