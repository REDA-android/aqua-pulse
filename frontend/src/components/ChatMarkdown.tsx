import React, { useMemo } from 'react';
import {
  InlineToken,
  parseMarkdownBlocks,
} from '../utils/markdownParser';

interface Props {
  content: string;
}

const renderInline = (tokens: InlineToken[]) =>
  tokens.map((tok, idx) => {
    if (tok.type === 'bold') {
      return (
        <strong key={idx} className="font-semibold text-white">
          {tok.value}
        </strong>
      );
    }
    if (tok.type === 'code') {
      return (
        <code
          key={idx}
          className="px-1.5 py-0.5 rounded-md bg-white/[0.08] border border-white/[0.08] text-[11px] font-mono text-sky-200"
        >
          {tok.value}
        </code>
      );
    }
    if (tok.type === 'italic') {
      return (
        <em key={idx} className="italic text-slate-200">
          {tok.value}
        </em>
      );
    }
    return <React.Fragment key={idx}>{tok.value}</React.Fragment>;
  });

/**
 * Pure React Markdown renderer for Gemini assistant replies (zero dangerouslySetInnerHTML).
 * Turns **bold**, ### headings, `code`, and bullet/numbered lists into crisp typography.
 */
export const ChatMarkdown: React.FC<Props> = React.memo(({ content }) => {
  const blocks = useMemo(() => parseMarkdownBlocks(content), [content]);

  return (
    <div className="space-y-2 leading-relaxed">
      {blocks.map((block, bIdx) => {
        if (block.type === 'heading') {
          return (
            <h4
              key={bIdx}
              className={`font-bold text-sky-200 tracking-tight ${
                block.level === 1 ? 'text-[14px]' : 'text-[13px]'
              } ${bIdx > 0 ? 'pt-1' : ''}`}
            >
              {renderInline(block.tokens)}
            </h4>
          );
        }

        if (block.type === 'bullet-list') {
          return (
            <ul key={bIdx} className="space-y-1.5 pl-1">
              {block.items.map((item, iIdx) => (
                <li key={iIdx} className="flex items-start gap-2">
                  <span
                    aria-hidden="true"
                    className="w-1.5 h-1.5 rounded-full bg-sky-400 shrink-0 mt-[7px]"
                  />
                  <span className="flex-1 min-w-0">{renderInline(item)}</span>
                </li>
              ))}
            </ul>
          );
        }

        if (block.type === 'ordered-list') {
          return (
            <ol key={bIdx} start={block.start} className="space-y-1.5 pl-1">
              {block.items.map((item, iIdx) => {
                const itemNum = block.numbers[iIdx] ?? block.start + iIdx;
                return (
                  <li key={iIdx} className="flex items-start gap-2">
                    <span className="text-[11px] font-mono font-bold text-sky-300 shrink-0 mt-[2px] tabular-nums">
                      {itemNum}.
                    </span>
                    <span className="flex-1 min-w-0">{renderInline(item)}</span>
                  </li>
                );
              })}
            </ol>
          );
        }

        return (
          <p key={bIdx} className="text-slate-100">
            {renderInline(block.tokens)}
          </p>
        );
      })}
    </div>
  );
});
