// Note block types (match the server's allowed types) and Markdown export.
import { Heading1, Heading2, Type, List, ListTodo, Lightbulb, Quote, Code } from 'lucide-react';

export const BLOCK_TYPES = [
  { type: 'text', label: 'Text', icon: Type, placeholder: 'Write something… (try “# ”, “- ”, “[] ”, “> ”)' },
  { type: 'h1', label: 'Heading 1', icon: Heading1, placeholder: 'Heading' },
  { type: 'h2', label: 'Heading 2', icon: Heading2, placeholder: 'Subheading' },
  { type: 'bullet', label: 'Bullet', icon: List, placeholder: 'List item' },
  { type: 'todo', label: 'To-do', icon: ListTodo, placeholder: 'To-do' },
  { type: 'callout', label: 'Callout', icon: Lightbulb, placeholder: 'Key idea or reminder' },
  { type: 'quote', label: 'Quote', icon: Quote, placeholder: 'Quote' },
  { type: 'code', label: 'Code', icon: Code, placeholder: 'Code (Ctrl+Enter for a new block)' },
];
export const blockMeta = type => BLOCK_TYPES.find(b => b.type === type) || BLOCK_TYPES[0];

/** Typing one of these prefixes at the start of a text block converts it. */
export const MD_SHORTCUTS = [
  { re: /^#\s/, type: 'h1' },
  { re: /^##\s/, type: 'h2' },
  { re: /^[-*]\s/, type: 'bullet' },
  { re: /^\[\s?\]\s/, type: 'todo' },
  { re: /^>\s/, type: 'quote' },
  { re: /^```/, type: 'code' },
  { re: /^!\s/, type: 'callout' },
];

/** Block type that a new block created with Enter after `type` should get. */
export const nextTypeAfter = type => (type === 'bullet' || type === 'todo' ? type : 'text');

export function blocksToMarkdown(title, blocks) {
  const out = [`# ${title || 'Untitled note'}`, ''];
  let prevList = false;
  for (const b of blocks) {
    const text = b.text || '';
    const isList = b.type === 'bullet' || b.type === 'todo';
    if (prevList && !isList) out.push('');
    switch (b.type) {
      case 'h1': out.push(`## ${text}`, ''); break;
      case 'h2': out.push(`### ${text}`, ''); break;
      case 'bullet': out.push(`- ${text}`); break;
      case 'todo': out.push(`- [${b.done ? 'x' : ' '}] ${text}`); break;
      case 'quote': out.push(...text.split('\n').map(l => `> ${l}`), ''); break;
      case 'callout': out.push('> [!NOTE]', ...text.split('\n').map(l => `> ${l}`), ''); break;
      case 'code': out.push('```', text, '```', ''); break;
      default: out.push(text, '');
    }
    prevList = isList;
  }
  return `${out.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`;
}

export function downloadText(filename, text, mime = 'text/markdown') {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const slugify = s => (String(s || 'note').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'note');
