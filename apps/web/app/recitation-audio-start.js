/** Prepare audio in the actual tap handler, before Quran/network preflight.
 * Safari may reject a resume initiated after that gesture has expired. No
 * microphone is opened by this helper. The caller owns cancellation/closure.
 * @param {AudioContext} context */
export function prepareRecitationAudio(context) {
  // Do not put resume inside a then/callback: invocation itself needs the tap.
  const resumed = context.resume();
  const ready = Promise.resolve(resumed).then(async () => {
    if (context.state === 'closed') throw new Error('Audio preparation was cancelled.');
    await context.audioWorklet.addModule('/audio/recitation-capture.js');
    if (context.state === 'closed') throw new Error('Audio preparation was cancelled.');
    return context;
  });
  // Reference loading can fail before start awaits this promise. Retain its
  // rejection for the caller without producing an unhandled rejection.
  void ready.catch(() => undefined);
  return { context, ready };
}
