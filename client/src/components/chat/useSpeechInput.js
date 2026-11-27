// Voice input via the Web Speech API (SpeechRecognition), when the browser supports it.
import { useCallback, useEffect, useRef, useState } from 'react';

const Recognition = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;

/** onFinal(text) receives each finished phrase; interim text is returned for display. */
export default function useSpeechInput({ onFinal, onError } = {}) {
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const recRef = useRef(null);
  const cb = useRef({ onFinal, onError });
  cb.current = { onFinal, onError };

  const stop = useCallback(() => { recRef.current?.stop(); }, []);

  const start = useCallback(() => {
    if (!Recognition || recRef.current) return;
    const rec = new Recognition();
    rec.lang = navigator.language || 'en-US';
    rec.interimResults = true;
    rec.continuous = false;
    rec.onresult = e => {
      let partial = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) cb.current.onFinal?.(r[0].transcript.trim());
        else partial += r[0].transcript;
      }
      setInterim(partial);
    };
    rec.onerror = e => {
      if (e.error !== 'aborted' && e.error !== 'no-speech') {
        cb.current.onError?.(e.error === 'not-allowed' ? 'Microphone access was blocked.' : `Voice input failed (${e.error}).`);
      }
    };
    rec.onend = () => { recRef.current = null; setListening(false); setInterim(''); };
    recRef.current = rec;
    try {
      rec.start();
      setListening(true);
    } catch (err) {
      recRef.current = null;
      cb.current.onError?.(err.message);
    }
  }, []);

  useEffect(() => () => { recRef.current?.abort(); }, []);

  return { supported: Boolean(Recognition), listening, interim, start, stop };
}
