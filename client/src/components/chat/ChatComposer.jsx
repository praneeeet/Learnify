// Message composer: auto-growing textarea, Enter to send / Shift+Enter for a newline, voice input, Stop while streaming.
import React, { forwardRef, useImperativeHandle, useLayoutEffect, useRef } from 'react';
import { Mic, MicOff, Send, Square } from 'lucide-react';
import { useToast } from '../Toast';
import { cx } from '../ui';
import useSpeechInput from './useSpeechInput';

const ChatComposer = forwardRef(function ChatComposer({ value, onChange, onSend, onStop, streaming, disabled, placeholder }, ref) {
  const toast = useToast();
  const ta = useRef(null);
  const valueRef = useRef(value);
  valueRef.current = value;
  const speech = useSpeechInput({
    onFinal: text => onChange(`${valueRef.current}${valueRef.current && !/\s$/.test(valueRef.current) ? ' ' : ''}${text}`),
    onError: msg => toast.error(msg),
  });

  useImperativeHandle(ref, () => ({ focus: () => ta.current?.focus() }), []);

  useLayoutEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [value]);

  const submit = e => {
    e?.preventDefault();
    if (streaming || disabled || !value.trim()) return;
    if (speech.listening) speech.stop();
    onSend(value);
  };

  return (
    <form onSubmit={submit} className="flex items-end gap-2 p-2 pl-4 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-lg">
      <label htmlFor="chat-input" className="sr-only">Message the tutor</label>
      <textarea id="chat-input" ref={ta} rows={1} value={speech.listening && speech.interim ? `${value}${value ? ' ' : ''}${speech.interim}` : value}
        onChange={e => onChange(e.target.value)} readOnly={speech.listening}
        onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) submit(e); }}
        placeholder={speech.listening ? 'Listening…' : placeholder}
        className="flex-1 resize-none bg-transparent border-0 py-2 text-sm text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-0 max-h-[200px]" />
      {speech.supported && (
        <button type="button" onClick={speech.listening ? speech.stop : speech.start} disabled={streaming}
          aria-label={speech.listening ? 'Stop voice input' : 'Start voice input'} aria-pressed={speech.listening} title={speech.listening ? 'Stop voice input' : 'Speak your question'}
          className={cx('p-2.5 rounded-full transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3555F5]/50 disabled:opacity-40',
            speech.listening ? 'bg-rose-500 text-white animate-pulse' : 'text-slate-500 hover:text-[#3555F5] hover:bg-slate-100 dark:hover:bg-slate-800')}>
          {speech.listening ? <MicOff className="w-4 h-4" aria-hidden /> : <Mic className="w-4 h-4" aria-hidden />}
        </button>
      )}
      {streaming ? (
        <button type="button" onClick={onStop} aria-label="Stop generating"
          className="px-4 py-2.5 rounded-full bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 text-white text-sm font-semibold flex items-center gap-1.5 shrink-0">
          <Square className="w-3.5 h-3.5 fill-current" aria-hidden /> <span className="hidden sm:inline">Stop</span>
        </button>
      ) : (
        <button type="submit" disabled={disabled || !value.trim()} aria-label="Send message"
          className="px-4 py-2.5 rounded-full bg-[#3555F5] hover:bg-[#2542D0] disabled:bg-[#3555F5]/40 text-white text-sm font-semibold flex items-center gap-1.5 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3555F5]/50">
          <Send className="w-3.5 h-3.5" aria-hidden /> <span className="hidden sm:inline">Send</span>
        </button>
      )}
    </form>
  );
});

export default ChatComposer;
