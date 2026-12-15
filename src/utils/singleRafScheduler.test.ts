import { describe, expect, it, vi } from 'vitest';
import { createSingleRafScheduler } from './singleRafScheduler';

function createFrameHarness() {
  const callbacks = new Map<number, FrameRequestCallback>();
  let nextId = 1;
  const requestFrame = vi.fn((callback: FrameRequestCallback) => {
    const id = nextId++;
    callbacks.set(id, callback);
    return id;
  });
  const cancelFrame = vi.fn((id: number) => {
    callbacks.delete(id);
  });

  return {
    callbacks,
    requestFrame,
    cancelFrame,
    flush(id: number) {
      const callback = callbacks.get(id);
      callbacks.delete(id);
      callback?.(0);
    },
  };
}

describe('createSingleRafScheduler', () => {
  it('coalesces repeated requests into one frame and can schedule again afterwards', () => {
    const frames = createFrameHarness();
    const callback = vi.fn();
    const scheduler = createSingleRafScheduler(callback, frames.requestFrame, frames.cancelFrame);

    scheduler.schedule();
    scheduler.schedule();
    scheduler.schedule();

    expect(frames.requestFrame).toHaveBeenCalledTimes(1);
    frames.flush(1);
    expect(callback).toHaveBeenCalledTimes(1);

    scheduler.schedule();
    expect(frames.requestFrame).toHaveBeenCalledTimes(2);
  });

  it('cancels a pending frame and permits a fresh schedule', () => {
    const frames = createFrameHarness();
    const callback = vi.fn();
    const scheduler = createSingleRafScheduler(callback, frames.requestFrame, frames.cancelFrame);

    scheduler.schedule();
    scheduler.cancel();
    frames.flush(1);
    expect(frames.cancelFrame).toHaveBeenCalledWith(1);
    expect(callback).not.toHaveBeenCalled();

    scheduler.schedule();
    frames.flush(2);
    expect(callback).toHaveBeenCalledTimes(1);
  });
});
