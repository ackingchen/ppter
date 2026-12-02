import React, { useEffect } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import TextAlign from '@tiptap/extension-text-align';
import Underline from '@tiptap/extension-underline';
import TextStyle from '@tiptap/extension-text-style';
import Color from '@tiptap/extension-color';
import type { TextElement, TipTapDocJSON } from '@/types/deck';
import { tipTapDocToPlainText } from '@/engine/tiptap-static-renderer';

export function TipTapTextEditor({
  element,
  onCommit,
  onCancel,
}: {
  element: TextElement;
  onCommit: (doc: TipTapDocJSON, plainText: string) => void;
  onCancel: () => void;
}) {
  const editor = useEditor({
    extensions: [
      StarterKit,
      Underline,
      TextStyle,
      Color,
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
    ],
    content: element.content,
    autofocus: 'end',
    editorProps: {
      attributes: {
        class: 'w-full h-full outline-none',
      },
      handleKeyDown: (_view, event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          const json = editor?.getJSON() as TipTapDocJSON | undefined;
          if (json) {
            onCommit(json, tipTapDocToPlainText(json));
          } else {
            onCancel();
          }
          return true;
        }
        return false;
      },
    },
  });

  useEffect(() => {
    if (!editor) return;
    const handleBlur = () => {
      const json = editor.getJSON() as TipTapDocJSON;
      onCommit(json, tipTapDocToPlainText(json));
    };
    editor.on('blur', handleBlur);
    return () => {
      editor.off('blur', handleBlur);
    };
  }, [editor, onCommit]);

  return (
    <div
      className="tiptap-slide-editor w-full h-full cursor-text"
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <EditorContent editor={editor} className="w-full h-full" />
    </div>
  );
}
