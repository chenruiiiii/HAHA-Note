'use client';

import './style.scss';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { message } from 'antd';
import EditorHeader from './components/EditorHeader';
import EditorToolbar from './components/EditorToolbar';
import EditorOutline from './components/EditorOutline';
import EditorPreview from './components/EditorPreview';
import {
  DEFAULT_CONTENT,
  HAEditorOutlineItem,
  MAX_TITLE_LENGTH,
  getInitialSaveStatusText,
  getOutlineFromEditor,
  getSaveStatusText,
  injectHeadingIds,
} from '../../../utils/editor';
import { getBudget, rateMetric, trackPerformance } from '@/lib/performance';

type HAEditorProps = {
  initialTitle?: string;
  initialContent?: string;
  initialSavedAt?: string;
  readonly?: boolean;
  showToolbar?: boolean;
  showHeader?: boolean;
  showOutline?: boolean;
  topContent?: ReactNode;
  onTitleChange?: (title: string) => void;
  onTitleSubmit?: (title: string) => void;
  onChange?: (html: string) => void;
  onSave?: (payload: { title: string; content: string }) => Promise<void> | void;
};

function now() {
  return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
}

const HAEditor = ({
  initialTitle = '',
  initialContent = DEFAULT_CONTENT,
  initialSavedAt,
  readonly = false,
  showToolbar = true,
  showHeader = true,
  showOutline = true,
  topContent,
  onTitleChange,
  onTitleSubmit,
  onChange,
  onSave,
}: HAEditorProps) => {
  const [title, setTitle] = useState(initialTitle);
  const [outlineItems, setOutlineItems] = useState<HAEditorOutlineItem[]>([]);
  const [saveStatusText, setSaveStatusText] = useState(getInitialSaveStatusText(initialSavedAt));
  const [messageApi, contextHolder] = message.useMessage();
  const titleRef = useRef(initialTitle);
  const onSaveRef = useRef(onSave);
  const isSavingRef = useRef(false);
  const editorMountStartedAtRef = useRef(now());
  const hasReportedEditorReadyRef = useRef(false);

  const editor = useEditor({
    extensions: [StarterKit],
    content: injectHeadingIds(initialContent),
    immediatelyRender: false,
    editable: !readonly,
    editorProps: {
      attributes: {
        class: 'ha-editor-prosemirror',
      },
    },
    onUpdate: ({ editor: currentEditor }) => {
      const html = injectHeadingIds(currentEditor.getHTML());
      setOutlineItems(getOutlineFromEditor(currentEditor.getJSON()));
      setSaveStatusText('编辑中...');
      onChange?.(html);
    },
  });

  const handleSave = useCallback(async () => {
    if (!editor || isSavingRef.current) return;
    isSavingRef.current = true;
    const html = injectHeadingIds(editor.getHTML());
    const saveStartedAt = now();

    try {
      await onSaveRef.current?.({
        title: titleRef.current.trim() || '新建文档',
        content: html,
      });

      const duration = Math.round(now() - saveStartedAt);
      trackPerformance('note_save_completed', {
        metric_name: 'save_note_ms',
        duration_ms: duration,
        value: duration,
        rating: rateMetric(duration, getBudget('save_note_ms')),
        success: true,
      });
      setSaveStatusText(getSaveStatusText());
    } catch {
      const duration = Math.round(now() - saveStartedAt);
      trackPerformance('note_save_completed', {
        metric_name: 'save_note_ms',
        duration_ms: duration,
        value: duration,
        rating: rateMetric(duration, getBudget('save_note_ms')),
        success: false,
        error_type: 'save_error',
      });
      messageApi.error('保存失败，请稍后重试');
    } finally {
      isSavingRef.current = false;
    }
  }, [editor, messageApi]);

  useEffect(() => {
    if (!editor) return;
    editor.setEditable(!readonly);
  }, [editor, readonly]);

  useEffect(() => {
    if (!editor) return;
    editor.commands.setContent(injectHeadingIds(initialContent), { emitUpdate: false });
    const nextOutline = getOutlineFromEditor(editor.getJSON());
    queueMicrotask(() => setOutlineItems(nextOutline));
  }, [editor, initialContent]);

  useEffect(() => {
    titleRef.current = initialTitle;
    queueMicrotask(() => setTitle(initialTitle));
  }, [initialTitle]);

  useEffect(() => {
    const nextStatus = getInitialSaveStatusText(initialSavedAt);
    queueMicrotask(() => setSaveStatusText(nextStatus));
  }, [initialSavedAt]);

  useEffect(() => {
    onSaveRef.current = onSave;
  }, [onSave]);

  useEffect(() => {
    if (!editor) return;
    if (!hasReportedEditorReadyRef.current) {
      const duration = Math.round(now() - editorMountStartedAtRef.current);
      hasReportedEditorReadyRef.current = true;

      trackPerformance('editor_ready', {
        metric_name: 'editor_ready_ms',
        duration_ms: duration,
        value: duration,
        rating: rateMetric(duration, getBudget('editor_ready_ms')),
        success: true,
      });
    }

  }, [editor]);

  useEffect(() => {
    const handleKeyDown = async (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 's') return;

      event.preventDefault();
      await handleSave();
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleSave]);

  if (readonly) {
    return (
      <EditorPreview
        title={title}
        content={injectHeadingIds(initialContent)}
        showOutline={showOutline}
      />
    );
  }

  return (
    <div className="ha-editor">
      {contextHolder}
      {showHeader && (
        <EditorHeader
          title={title}
          titlePlaceholder="请输入标题"
          saveStatusText={saveStatusText}
          onTitleChange={(nextTitle) => {
            const normalizedTitle = nextTitle.slice(0, MAX_TITLE_LENGTH);
            setTitle(normalizedTitle);
            titleRef.current = normalizedTitle;
            setSaveStatusText('编辑中...');
            onTitleChange?.(normalizedTitle);
          }}
          onTitleSubmit={async (nextTitle) => {
            const normalizedTitle = nextTitle.trim().slice(0, MAX_TITLE_LENGTH);
            setTitle(normalizedTitle);
            titleRef.current = normalizedTitle;
            onTitleSubmit?.(normalizedTitle);
            await handleSave();
          }}
        />
      )}

      {showToolbar && editor && <EditorToolbar editor={editor} title={title} onSave={handleSave} />}

      <div className="ha-editor-shell">
        <main className="ha-editor-main">
          {topContent && <div className="ha-editor-top-content">{topContent}</div>}
          <div className="ha-editor-document">
            <div className="ha-editor-page">
              <div className="ha-editor-page-title">{title}</div>
              <EditorContent editor={editor} />
            </div>
          </div>
        </main>

        {showOutline && <EditorOutline items={outlineItems} />}
      </div>
    </div>
  );
};

export { EditorPreview as HAEditorPreview };
export default HAEditor;
