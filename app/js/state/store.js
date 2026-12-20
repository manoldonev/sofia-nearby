// One plain state object. A change goes through update, which draws once per frame however many
// changes arrive; a caller whose next step needs the new content on screen draws at once instead.
export function createStore(state, draw, nextFrame = (callback) => requestAnimationFrame(callback)) {
  let queued = false;
  return {
    state,
    update(patch = {}) {
      Object.assign(state, patch);
      if (queued) return;
      queued = true;
      nextFrame(() => {
        queued = false;
        draw();
      });
    },
  };
}
