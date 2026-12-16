'use client';

import './style.scss';
import React from 'react';
import { Button } from 'antd';

interface EditorHeaderProps {
  title: string;
  titlePlaceholder: string;
  saveStatusText: string;
  onTitleChange: (title: string) => void;
  onTitleSubmit: (title: string) => void;
}

const EditorHeader = ({
  title,
  titlePlaceholder,
  saveStatusText,
  onTitleChange,
  onTitleSubmit,
}: EditorHeaderProps) => {
  return (
    <header className="ha-editor-header">
      <div className="ha-editor-header-left">
        <input
          value={title}
          placeholder={titlePlaceholder}
          maxLength={30}
          className="ha-editor-title-input"
          onChange={(event) => onTitleChange(event.target.value)}
          onBlur={(event) => onTitleSubmit(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              onTitleSubmit(event.currentTarget.value);
              event.currentTarget.blur();
            }
          }}
        />
        <div className="ha-editor-save-status">
          <i className="iconfont icon-suoding"></i>
          <span>{saveStatusText}</span>
        </div>
      </div>

      <div className="ha-editor-header-right">
        <Button className="ha-editor-header-action">分享</Button>
        <Button className="ha-editor-header-action">更新</Button>
      </div>
    </header>
  );
};

export default EditorHeader;
