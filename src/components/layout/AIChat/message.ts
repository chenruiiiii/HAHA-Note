import type { UIMessage } from 'ai';

export type RenderablePart = {
  type?: string;
  text?: string;
  markdown?: string;
  content?: string;
  image_url?: {
    url?: string;
    alt?: string;
    width?: number;
    height?: number;
  } | null;
  image?: {
    url?: string;
    alt?: string;
    width?: number;
    height?: number;
  } | null;
  url?: string;
  src?: string;
  alt?: string;
  [key: string]: unknown;
};

export type RenderBlock =
  | {
      type: 'text' | 'markdown';
      content: string;
    }
  | {
      type: 'image_url';
      part: RenderablePart;
    };

export type ChatDisplayMessage = UIMessage & {
  createdAt?: string | number;
  metadata?: { sentAt?: number } | Record<string, unknown>;
};

export function getImageMeta(part: RenderablePart) {
  const payload = part?.image_url ?? part?.image ?? {};
  const url = payload?.url ?? part?.url ?? part?.src;

  if (typeof url !== 'string' || !url) {
    return null;
  }

  return {
    url,
    alt:
      typeof payload?.alt === 'string'
        ? payload.alt
        : typeof part?.alt === 'string'
          ? part.alt
          : 'image',
  };
}

function getTextContent(part: RenderablePart) {
  if (typeof part?.text === 'string') return part.text;
  if (typeof part?.markdown === 'string') return part.markdown;
  if (typeof part?.content === 'string') return part.content;
  return '';
}

export function getRenderableBlocks(parts: RenderablePart[]) {
  const blocks: RenderBlock[] = [];

  parts.forEach((part) => {
    const rawType = typeof part?.type === 'string' ? String(part.type) : '';

    if (['step-start', 'step-finish', 'start-step', 'finish-step'].includes(rawType)) {
      return;
    }

    if (rawType === 'image_url' || part?.image_url || part?.image) {
      blocks.push({ type: 'image_url', part });
      return;
    }

    const content = getTextContent(part);
    if (!content.trim()) return;

    const blockType = rawType === 'markdown' ? 'markdown' : 'text';
    const lastBlock = blocks[blocks.length - 1];

    if (lastBlock && lastBlock.type === blockType) {
      lastBlock.content += content;
      return;
    }

    blocks.push({ type: blockType, content });
  });

  return blocks;
}

export function getMessagePlainText(parts: RenderablePart[]) {
  return parts
    .map((part) => getTextContent(part))
    .filter((text) => text.trim() !== '')
    .join('\n')
    .trim();
}

function getExplicitMessageTime(message: ChatDisplayMessage) {
  const sentAt = (message.metadata as { sentAt?: number } | undefined)?.sentAt;
  if (typeof sentAt === 'number' && Number.isFinite(sentAt)) return sentAt;

  if (message.createdAt != null) {
    const parsed = new Date(message.createdAt).getTime();
    if (Number.isFinite(parsed)) return parsed;
  }

  return null;
}

export function getMessageTime(message: ChatDisplayMessage, fallbackTime: number) {
  return getExplicitMessageTime(message) ?? fallbackTime;
}

export function collectMessageTimes(
  messages: ChatDisplayMessage[],
  previousTimes: Record<string, number>,
  observedAt = Date.now()
) {
  let changed = false;
  const next = { ...previousTimes };

  messages.forEach((message) => {
    if (message.id in next || getExplicitMessageTime(message) !== null) return;
    next[message.id] = observedAt;
    changed = true;
  });

  return changed ? next : previousTimes;
}
