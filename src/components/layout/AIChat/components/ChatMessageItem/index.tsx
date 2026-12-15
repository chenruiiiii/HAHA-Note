'use client';

import { memo } from 'react';
import MDEditor from '@uiw/react-md-editor';
import { CopyOutlined } from '@ant-design/icons';
import { Tooltip } from 'antd';
import { formatMessageTime } from '@/utils/timeFormatter';
import PostingBox from '../PostingBox';
import {
  getImageMeta,
  getMessagePlainText,
  getRenderableBlocks,
  type ChatDisplayMessage,
  type RenderablePart,
} from '../../message';

interface ChatMessageItemProps {
  message: ChatDisplayMessage;
  chatId: string;
  showPostingBox: boolean;
  time: number;
  onCopy: (text: string) => Promise<void>;
}

const ChatMessageItem = memo(function ChatMessageItem({
  message,
  chatId,
  showPostingBox,
  time,
  onCopy,
}: ChatMessageItemProps) {
  const parts = (message.parts ?? []) as RenderablePart[];
  const blocks = getRenderableBlocks(parts);
  const plainText = getMessagePlainText(parts);
  const isUser = message.role === 'user';

  return (
    <div className={isUser ? 'ask-box' : 'answer-box'}>
      {blocks.map((block, index) => {
        const postingBox = showPostingBox && index === 0 && !isUser && (
          <PostingBox chatId={chatId} />
        );

        if (block.type === 'image_url') {
          const imageMeta = getImageMeta(block.part);
          if (!imageMeta) return null;

          return (
            <div key={`${message.id}-${index}`} className="message-part">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className="chat-image" src={imageMeta.url} alt={imageMeta.alt} />
            </div>
          );
        }

        return (
          <div
            key={`${message.id}-${index}`}
            className="message-part"
            data-color-mode={!isUser || block.type === 'markdown' ? 'light' : undefined}
          >
            {postingBox}
            {isUser && block.type === 'text' ? (
              <div className="message-text">{block.content}</div>
            ) : (
              <MDEditor.Markdown source={block.content} className="chat-markdown-preview" />
            )}
          </div>
        );
      })}
      <div className={isUser ? 'ask-meta' : 'answer-meta'}>
        {plainText && (
          <Tooltip title="复制" placement="top">
            <button
              type="button"
              className="message-copy-btn"
              aria-label="复制"
              onClick={() => void onCopy(plainText)}
            >
              <CopyOutlined />
            </button>
          </Tooltip>
        )}
        <span className="message-time">{formatMessageTime(time)}</span>
      </div>
    </div>
  );
});

export default ChatMessageItem;
