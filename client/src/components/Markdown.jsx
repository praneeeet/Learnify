// Markdown + LaTeX renderer with clickable [S1] citation chips.
import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';

/**
 * <Markdown text={answer} citations={[{tag:'S1', label, link}]} onCitation={c => navigate(c.link)} />
 */
export default function Markdown({ text = '', citations = [], onCitation, className = '' }) {
  const byTag = new Map(citations.map(c => [c.tag, c]));
  // Turn [S1] / [S1, S2] into links the renderer can intercept
  const prepared = text.replace(/\[(S\d+(?:\s*,\s*S\d+)*)\]/g, (_, tags) =>
    tags.split(/\s*,\s*/).map(t => `[${t}](#cite-${t})`).join(' '));
  return (
    <div className={`prose-studyos text-sm leading-relaxed text-slate-700 dark:text-slate-200 ${className}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex]}
        components={{
          a({ href = '', children }) {
            if (href.startsWith('#cite-')) {
              const tag = href.slice(6);
              const c = byTag.get(tag);
              return (
                <button type="button" onClick={() => c && onCitation?.(c)} title={c?.label || tag}
                  className="inline-flex items-center px-1.5 py-0 mx-0.5 rounded-md text-[10px] font-bold align-baseline bg-blue-100 text-blue-700 hover:bg-blue-200 dark:bg-blue-950 dark:text-blue-300">
                  {tag}
                </button>
              );
            }
            return <a href={href} target="_blank" rel="noopener noreferrer" className="text-[#3555F5] underline">{children}</a>;
          },
          p: ({ children }) => <p className="my-2">{children}</p>,
          ul: ({ children }) => <ul className="list-disc pl-5 my-2 space-y-1">{children}</ul>,
          ol: ({ children }) => <ol className="list-decimal pl-5 my-2 space-y-1">{children}</ol>,
          h1: ({ children }) => <h3 className="font-bold text-base mt-3 mb-1">{children}</h3>,
          h2: ({ children }) => <h4 className="font-bold text-sm mt-3 mb-1">{children}</h4>,
          h3: ({ children }) => <h5 className="font-semibold text-sm mt-2 mb-1">{children}</h5>,
          code({ inline, className: cls, children }) {
            return inline || !String(children).includes('\n')
              ? <code className="px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[0.85em]">{children}</code>
              : <pre className="my-2 p-3 rounded-xl bg-slate-900 text-slate-100 overflow-x-auto text-xs"><code className={cls}>{children}</code></pre>;
          },
          table: ({ children }) => <div className="overflow-x-auto my-2"><table className="text-xs border-collapse">{children}</table></div>,
          th: ({ children }) => <th className="border border-slate-200 dark:border-slate-700 px-2 py-1 bg-slate-50 dark:bg-slate-800 text-left">{children}</th>,
          td: ({ children }) => <td className="border border-slate-200 dark:border-slate-700 px-2 py-1">{children}</td>,
          blockquote: ({ children }) => <blockquote className="border-l-4 border-slate-200 dark:border-slate-700 pl-3 italic my-2">{children}</blockquote>,
        }}
      >
        {prepared}
      </ReactMarkdown>
    </div>
  );
}
