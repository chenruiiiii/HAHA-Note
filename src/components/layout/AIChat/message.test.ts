import { describe, expect, it } from 'vitest';
import {
  collectMessageTimes,
  getMessagePlainText,
  getMessageTime,
  getRenderableBlocks,
  type ChatDisplayMessage,
} from './message';

function createMessage(id: string, overrides: Partial<ChatDisplayMessage> = {}) {
  return {
    id,
    role: 'assistant',
    parts: [],
    ...overrides,
  } as ChatDisplayMessage;
}

describe('AI chat message helpers', () => {
  it('groups adjacent text blocks and preserves images and markdown', () => {
    const image = { type: 'image_url', image_url: { url: '/chart.png', alt: 'chart' } };

    expect(
      getRenderableBlocks([
        { type: 'text', text: 'Hello ' },
        { type: 'text', text: 'world' },
        { type: 'step-start' },
        image,
        { type: 'markdown', markdown: '**bold**' },
      ])
    ).toEqual([
      { type: 'text', content: 'Hello world' },
      { type: 'image_url', part: image },
      { type: 'markdown', content: '**bold**' },
    ]);
  });

  it('extracts copyable text without empty parts', () => {
    expect(
      getMessagePlainText([
        { type: 'text', text: ' first ' },
        { type: 'text', text: '   ' },
        { type: 'markdown', markdown: 'second' },
      ])
    ).toBe('first \nsecond');
  });

  it('prefers sentAt and createdAt over the observed fallback', () => {
    expect(
      getMessageTime(createMessage('a', { metadata: { sentAt: 10 }, createdAt: 20 }), 30)
    ).toBe(10);
    expect(getMessageTime(createMessage('b', { createdAt: 20 }), 30)).toBe(20);
    expect(getMessageTime(createMessage('c'), 30)).toBe(30);
  });

  it('records fallback times only for new messages without explicit times', () => {
    const initial = collectMessageTimes(
      [createMessage('a'), createMessage('b', { metadata: { sentAt: 10 } })],
      {},
      100
    );
    expect(initial).toEqual({ a: 100 });

    const updated = collectMessageTimes([createMessage('a'), createMessage('c')], initial, 200);
    expect(updated).toEqual({ a: 100, c: 200 });
    expect(collectMessageTimes([createMessage('a'), createMessage('c')], updated, 300)).toBe(
      updated
    );
  });
});
