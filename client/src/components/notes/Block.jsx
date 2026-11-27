// One editable note block: drag handle, type menu, auto-growing textarea (and checkbox for to-dos).
import React, { memo, useLayoutEffect, useRef } from 'react';
import { GripVertical, Lightbulb, Trash2, ArrowUp, ArrowDown } from 'lucide-react';
import { cx } from '../ui';
import Menu from '../materials/Menu';
import { BLOCK_TYPES, blockMeta } from './blockTypes';

const TEXT_CLS = {
  h1: 'text-2xl font-bold text-slate-900 dark:text-white leading-tight',
  h2: 'text-lg font-bold text-slate-900 dark:text-white leading-snug',
  text: 'text-[15px] leading-7 text-slate-700 dark:text-slate-200',
  bullet: 'text-[15px] leading-7 text-slate-700 dark:text-slate-200',
  todo: 'text-[15px] leading-7 text-slate-700 dark:text-slate-200',
  callout: 'text-sm leading-6 text-slate-800 dark:text-slate-100',
  quote: 'text-[15px] leading-7 italic text-slate-600 dark:text-slate-300',
  code: 'font-mono text-xs leading-5 text-slate-100',
};

const WRAP_CLS = {
  callout: 'bg-blue-50 dark:bg-blue-950/40 border border-blue-100 dark:border-blue-900 rounded-xl px-3 py-2',
  quote: 'border-l-4 border-slate-300 dark:border-slate-600 pl-3',
  code: 'bg-slate-900 dark:bg-black rounded-xl px-3 py-2',
};

function Block({
  block, index, count, inputRef, onText, onKeyDown, onType, onToggle, onDelete, onMove,
  dragging, dropHint, onHandleDown, onDragStart, onDragOver, onDrop, onDragEnd, draggable,
}) {
  const ta = useRef(null);
  const meta = blockMeta(block.type);

  // Auto-grow (also when the width changes, e.g. on rotation)
  useLayoutEffect(() => {
    const el = ta.current;
    if (!el) return undefined;
    const fit = () => { el.style.height = 'auto'; el.style.height = `${el.scrollHeight}px`; };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [block.text, block.type]);

  const setRef = el => { ta.current = el; inputRef(block.id, el); };

  return (
    <div
      data-block-id={block.id}
      draggable={draggable}
      onDragStart={e => onDragStart(e, index)}
      onDragOver={e => onDragOver(e, index)}
      onDrop={e => onDrop(e, index)}
      onDragEnd={onDragEnd}
      className={cx('group relative flex items-start gap-1 rounded-xl -mx-1 px-1 py-0.5',
        dragging && 'opacity-40',
        dropHint === 'before' && 'shadow-[inset_0_2px_0_0_#3555F5]',
        dropHint === 'after' && 'shadow-[inset_0_-2px_0_0_#3555F5]')}>
      <div className="flex items-center pt-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 transition-opacity print:hidden">
        <button type="button" aria-label={`Reorder block ${index + 1} (drag, or use arrow keys)`} title="Drag to reorder · Alt+↑/↓"
          onMouseDown={onHandleDown} onTouchStart={onHandleDown}
          onKeyDown={e => {
            if (e.key === 'ArrowUp') { e.preventDefault(); onMove(index, -1, true); }
            if (e.key === 'ArrowDown') { e.preventDefault(); onMove(index, 1, true); }
          }}
          className="p-1 rounded-lg text-slate-300 hover:text-slate-600 hover:bg-slate-100 dark:text-slate-600 dark:hover:text-slate-300 dark:hover:bg-slate-800 cursor-grab active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3555F5]/50">
          <GripVertical className="w-4 h-4" aria-hidden />
        </button>
        <Menu label={`Block type: ${meta.label}`} icon={meta.icon} align="left"
          buttonClassName="p-1 text-slate-300 dark:text-slate-600"
          items={[
            ...BLOCK_TYPES.map(t => ({ label: t.label, icon: t.icon, onClick: () => onType(index, t.type), hint: t.type === block.type ? 'current' : undefined })),
            index > 0 && { label: 'Move up', icon: ArrowUp, onClick: () => onMove(index, -1), hint: 'Alt+↑' },
            index < count - 1 && { label: 'Move down', icon: ArrowDown, onClick: () => onMove(index, 1), hint: 'Alt+↓' },
            { label: 'Delete block', icon: Trash2, danger: true, onClick: () => onDelete(index) },
          ]} />
      </div>

      <div className={cx('flex-1 min-w-0 flex items-start gap-2', WRAP_CLS[block.type])}>
        {block.type === 'bullet' && <span className="select-none text-slate-400 leading-7 pl-1" aria-hidden>•</span>}
        {block.type === 'todo' && (
          <input type="checkbox" checked={Boolean(block.done)} onChange={() => onToggle(index)}
            aria-label={`Mark “${(block.text || 'to-do').slice(0, 40)}” as ${block.done ? 'not done' : 'done'}`}
            className="mt-2 w-4 h-4 rounded accent-[#3555F5] shrink-0" />
        )}
        {block.type === 'callout' && <Lightbulb className="w-4 h-4 text-[#3555F5] mt-1 shrink-0" aria-hidden />}
        <textarea
          ref={setRef}
          rows={1}
          value={block.text || ''}
          placeholder={meta.placeholder}
          aria-label={`${meta.label} block ${index + 1}`}
          spellCheck={block.type !== 'code'}
          onChange={e => onText(index, e.target.value)}
          onKeyDown={e => onKeyDown(e, index)}
          className={cx('w-full resize-none overflow-hidden bg-transparent border-0 p-0 focus:outline-none focus:ring-0',
            count === 1 ? 'placeholder:text-slate-300 dark:placeholder:text-slate-600' : 'placeholder:text-transparent focus:placeholder:text-slate-300 dark:focus:placeholder:text-slate-600',
            TEXT_CLS[block.type] || TEXT_CLS.text, block.type === 'todo' && block.done && 'line-through text-slate-400 dark:text-slate-500')}
        />
      </div>
    </div>
  );
}

export default memo(Block);
