import { playCivSfx } from '../../../audio/civSfx.js';

export function createSfxPlayer(ctx) {
  let sfxGame = null;
  let sfxSeq = 0;

  /** Play the sim's sound cues not heard yet. */
  return function playNewSfx() {
    if (ctx.game !== sfxGame) { sfxGame = ctx.game; sfxSeq = 0; }
    const read = ctx.game?.civReadSfx?.(sfxSeq);
    if (!read) return;
    sfxSeq = read.seq;
    const batch = read.cues;
    for (let i = 0; i < batch.length; i++) {
      const item = batch[i];
      if (typeof item === 'string') {
        playCivSfx(item);
      } else if (item && typeof item === 'object' && typeof item.kind === 'string') {
        playCivSfx(item.kind, item);
      }
    }
  };
}
