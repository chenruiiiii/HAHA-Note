interface SingleRafScheduler {
  schedule: () => void;
  cancel: () => void;
}

type RequestFrame = (callback: FrameRequestCallback) => number;
type CancelFrame = (handle: number) => void;

const defaultRequestFrame: RequestFrame = (callback) => requestAnimationFrame(callback);
const defaultCancelFrame: CancelFrame = (handle) => cancelAnimationFrame(handle);

export function createSingleRafScheduler(
  callback: () => void,
  requestFrame: RequestFrame = defaultRequestFrame,
  cancelFrame: CancelFrame = defaultCancelFrame
): SingleRafScheduler {
  let frameId: number | null = null;

  return {
    schedule() {
      if (frameId !== null) return;

      frameId = requestFrame(() => {
        frameId = null;
        callback();
      });
    },
    cancel() {
      if (frameId === null) return;
      cancelFrame(frameId);
      frameId = null;
    },
  };
}
