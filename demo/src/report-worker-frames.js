// Added to the top of the snow's worker by `vite.config.js`.
{
  const request = self.requestAnimationFrame.bind(self);
  let frames = [];
  let last = 0;
  self.requestAnimationFrame = (callback) =>
    request((now) => {
      // Several callbacks can share a frame.
      if (now !== last) frames.push(performance.timeOrigin + performance.now());
      last = now;
      if (frames.length > 0 && frames.at(-1) - frames[0] >= 100) {
        self.postMessage({ frames });
        frames = [];
      }
      callback(now);
    });
}
