"use client";
import { useEffect, useRef, useState } from 'react';
import { verifiedSummary } from '../../lib/flanSummary.mjs';

export default function FlanSummary({ sentences, grade }) {
  const active = useRef(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => () => active.current?.terminate(), []);

  function stop() {
    active.current?.terminate();
    active.current = null;
    setBusy(false);
  }
  function fallback() {
    stop();
    setMessage('The model summary is unavailable. The verified explanation is shown above.');
  }
  function start() {
    if (active.current) return;
    try {
      const worker = new Worker('/flan-worker.js', {type:'module'});
      active.current = worker;
      setBusy(true);
      setMessage('Loading FLAN-T5 Small on this device…');
      worker.onerror = fallback;
      worker.onmessage = ({data}) => {
        if (active.current !== worker) return;
        if (data.status === 'loading') setMessage('Loading ' + data.file + ' · ' + data.percent + '%');
        else if (data.status === 'generating') setMessage('Preparing your summary…');
        else if (data.status === 'done') {
          const text = verifiedSummary(data.text, sentences, grade);
          if (!text) return fallback();
          stop();
          setMessage(text);
        } else fallback();
      };
      worker.postMessage(sentences);
    } catch { fallback(); }
  }
  return <section className="mt-3">
    <button type="button" className="font-semibold underline" onClick={busy ? () => {stop(); setMessage('Cancelled.');} : start}>
      {busy ? 'Cancel summary' : 'Summarize with FLAN-T5 Small'}
    </button>
    <p>First use downloads about 95 MB of model files plus the runtime. Later uses can reuse files saved on this device.</p>
    <p role="status">{message}</p>
  </section>;
}
