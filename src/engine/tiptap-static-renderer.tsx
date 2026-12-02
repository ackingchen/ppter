import React from 'react';
import type { TipTapDocJSON } from '@/types/deck';

interface TipTapNode {
  type?: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>;
  content?: TipTapNode[];
}

function parseInlineHighlightRuns(line: string, highlightColor?: string): Array<Record<string, unknown>> {
  if (!line) return [];
  const runs: Array<Record<string, unknown>> = [];
  const re = /\*\*([^*\n]+?)\*\*/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = re.exec(line)) !== null) {
    if (match.index > lastIdx) {
      runs.push({ type: 'text', text: line.slice(lastIdx, match.index) });
    }
    const inner = match[1];
    if (inner) {
      const marks: Array<Record<string, unknown>> = [{ type: 'bold' }];
      if (highlightColor) {
        marks.push({ type: 'textStyle', attrs: { color: highlightColor } });
      }
      runs.push({ type: 'text', text: inner, marks });
    }
    lastIdx = match.index + match[0].length;
  }

  if (lastIdx < line.length) {
    runs.push({ type: 'text', text: line.slice(lastIdx) });
  }
  return runs.length > 0 ? runs : [{ type: 'text', text: line }];
}

export function plainTextToTipTapDoc(text: string, highlightColor?: string): TipTapDocJSON {
  const lines = text.split(/\r?\n/);
  const hasBullets = lines.some((l) => l.trim().startsWith('• ') || l.trim().startsWith('- '));

  if (hasBullets) {
    const blocks: Array<Record<string, unknown>> = [];
    let bulletBuffer: string[] = [];

    const flushBullets = () => {
      if (bulletBuffer.length === 0) return;
      blocks.push({
        type: 'bulletList',
        content: bulletBuffer.map((item) => ({
          type: 'listItem',
          content: [
            {
              type: 'paragraph',
              content: item ? parseInlineHighlightRuns(item, highlightColor) : [],
            },
          ],
        })),
      });
      bulletBuffer = [];
    };

    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed.startsWith('• ') || trimmed.startsWith('- ')) {
        bulletBuffer.push(trimmed.slice(2));
      } else {
        flushBullets();
        blocks.push({
          type: 'paragraph',
          content: line ? parseInlineHighlightRuns(line, highlightColor) : [],
        });
      }
    }
    flushBullets();
    return { type: 'doc', content: blocks };
  }

  return {
    type: 'doc',
    content: lines.map((line) => ({
      type: 'paragraph',
      content: line ? parseInlineHighlightRuns(line, highlightColor) : [],
    })),
  };
}

export function tipTapDocToPlainText(doc: TipTapDocJSON): string {
  const lines: string[] = [];

  const extractInline = (nodes?: TipTapNode[]): string => {
    if (!nodes) return '';
    return nodes
      .map((n) => {
        if (n.type === 'text') return n.text ?? '';
        if (n.type === 'hardBreak') return '\n';
        return extractInline(n.content);
      })
      .join('');
  };

  for (const block of (doc.content || []) as TipTapNode[]) {
    if (block.type === 'bulletList' || block.type === 'orderedList') {
      for (const item of block.content || []) {
        const text = extractInline(item.content);
        if (text) lines.push(`• ${text}`);
      }
    } else {
      lines.push(extractInline(block.content));
    }
  }

  return lines.join('\n');
}

function renderInlineNodes(nodes: TipTapNode[] | undefined, keyPrefix: string): React.ReactNode {
  if (!nodes || nodes.length === 0) return <br />;
  return nodes.map((node, idx) => {
    if (node.type === 'hardBreak') {
      return <br key={`${keyPrefix}-br-${idx}`} />;
    }
    if (node.type === 'text') {
      let el: React.ReactNode = node.text ?? '';
      const style: React.CSSProperties = {};
      let className = '';

      for (const mark of node.marks || []) {
        if (mark.type === 'bold') style.fontWeight = 700;
        if (mark.type === 'italic') style.fontStyle = 'italic';
        if (mark.type === 'underline') className += ' underline';
        if (mark.type === 'strike') className += ' line-through';
        if (mark.type === 'textStyle' && typeof mark.attrs?.color === 'string') {
          style.color = mark.attrs.color;
        }
      }

      return (
        <span key={`${keyPrefix}-t-${idx}`} style={style} className={className.trim() || undefined}>
          {el}
        </span>
      );
    }
    return <React.Fragment key={`${keyPrefix}-f-${idx}`}>{renderInlineNodes(node.content, `${keyPrefix}-${idx}`)}</React.Fragment>;
  });
}

export function TipTapStaticRenderer({
  doc,
  className,
}: {
  doc: TipTapDocJSON;
  className?: string;
}) {
  const blocks = (doc?.content || []) as TipTapNode[];

  return (
    <div className={`tiptap-static-content ${className ?? ''}`}>
      {blocks.map((block, idx) => {
        const textAlign =
          typeof block.attrs?.textAlign === 'string'
            ? (block.attrs.textAlign as React.CSSProperties['textAlign'])
            : undefined;

        if (block.type === 'bulletList') {
          return (
            <ul key={`b-${idx}`} style={{ textAlign }}>
              {(block.content || []).map((li, liIdx) => (
                <li key={`li-${idx}-${liIdx}`} className="mb-1 last:mb-0">
                  {renderInlineNodes(li.content?.[0]?.content ?? li.content, `li-${idx}-${liIdx}`)}
                </li>
              ))}
            </ul>
          );
        }

        if (block.type === 'orderedList') {
          return (
            <ol key={`o-${idx}`} style={{ textAlign }}>
              {(block.content || []).map((li, liIdx) => (
                <li key={`oli-${idx}-${liIdx}`} className="mb-1 last:mb-0">
                  {renderInlineNodes(li.content?.[0]?.content ?? li.content, `oli-${idx}-${liIdx}`)}
                </li>
              ))}
            </ol>
          );
        }

        return (
          <p key={`p-${idx}`} style={{ textAlign }} className="mb-1.5 last:mb-0 min-h-[1em]">
            {renderInlineNodes(block.content, `p-${idx}`)}
          </p>
        );
      })}
    </div>
  );
}
