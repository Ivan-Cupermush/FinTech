import { useEffect, useRef, useState } from 'react';
import { Mic, Square, Upload } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { Button } from '../../ui/Button';

const limit = 96 * 1024 * 1024;
const stop = (m: MediaRecorder) => {
  if (m.state !== 'inactive') m.stop();
  m.stream.getTracks().forEach(t => t.stop());
};
export function Preview({ blob, startAt, label }: { blob: Blob; startAt?: number; label?: string }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const src = URL.createObjectURL(blob);
    setUrl(src);
    return () => URL.revokeObjectURL(src);
  }, [blob]);
  return <audio controls preload="metadata" src={url || undefined} aria-label={label}
    onLoadedMetadata={startAt === undefined ? undefined : e => {
      const audio = e.currentTarget;
      audio.currentTime = Number.isFinite(audio.duration) ? Math.min(startAt, audio.duration) : startAt;
    }} />;
}

export function Recorder({ path, refresh, onDirty }: { path: string; refresh: () => void; onDirty: (value: boolean) => void }) {
  const ref = useRef<MediaRecorder | null>(null);
  const mounted = useRef(true);
  const [confirmed, confirm] = useState(false);
  const [blob, setBlob] = useState<Blob>();
  const [name, setName] = useState('');
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState('');
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (ref.current) stop(ref.current);
    };
  }, []);
  useEffect(() => {
    onDirty(!!blob || recording || busy);
    return () => onDirty(false);
  }, [blob, recording, busy, onDirty]);
  useEffect(() => {
    if (!recording && !blob) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = true; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [recording, blob]);
  useEffect(() => {
    if (!recording) return;
    const start = Date.now();
    const timer = setInterval(() => {
      const elapsed = Math.floor((Date.now() - start) / 1000);
      setSeconds(elapsed);
      if (elapsed >= 7190 && ref.current) stop(ref.current);
    }, 500);
    return () => clearInterval(timer);
  }, [recording]);

  async function begin() {
    fail('');
    setBusy(true);
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mounted.current) { stream.getTracks().forEach(t => t.stop()); return; }
      const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find(t => MediaRecorder.isTypeSupported(t));
      const m = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 64000 });
      const parts: Blob[] = [];
      let bytes = 0;
      ref.current = m;
      m.ondataavailable = e => {
        if (e.data.size) parts.push(e.data);
        bytes += e.data.size;
        if (bytes >= limit - 1024 * 1024) stop(m);
      };
      m.onerror = () => { fail('Запись прервалась. Проверьте звук перед отправкой.'); stop(m); };
      m.onstop = () => {
        m.stream.getTracks().forEach(t => t.stop());
        ref.current = null;
        if (!mounted.current) return;
        setRecording(false);
        if (!bytes) return fail('Запись пустая. Проверьте микрофон.');
        setBlob(new Blob(parts, { type: parts[0]?.type || m.mimeType }));
        setName('Запись с микрофона');
      };
      m.start(2000);
      setRecording(true);
      setSeconds(0);
    } catch {
      stream?.getTracks().forEach(t => t.stop());
      fail('Микрофон недоступен. Проверьте HTTPS и разрешение браузера или выберите файл.');
    } finally { setBusy(false); }
  }

  async function submit() {
    if (!blob || !confirmed || busy) return;
    fail('');
    setBusy(true);
    try {
      await api(path + '?confirmed=yes', { body: blob });
      setBlob(undefined);
      refresh();
    } catch (e) { fail(e instanceof ApiError ? e.message : 'Не удалось отправить запись'); }
    finally { setBusy(false); }
  }
  return <div className="stack">
    <p>Запись доступна только ответственному в течение 30 дней. До отправки оставьте страницу открытой.</p>
    <label className="minutes-check">
      <input type="checkbox" checked={confirmed} disabled={recording || busy} onChange={e => confirm(e.target.checked)} />
      Я уведомил всех участников о записи, расшифровке и сроке хранения. Основание проверено, необходимые согласия получены.
    </label>
    {recording ? <div className="minutes-row">
      <strong role="status">● Идёт запись · {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</strong>
      <Button variant="danger" icon={<Square size={14} />} onClick={() => ref.current && stop(ref.current)}>Остановить</Button>
    </div> : blob ? <>
      <p>{name} · {(blob.size / 1048576).toFixed(1)} МБ</p>
      <Preview blob={blob} />
      <div className="minutes-row">
        <Button variant="primary" icon={<Upload size={16} />} loading={busy} disabled={!confirmed || blob.size > limit} onClick={submit}>Расшифровать и найти поручения</Button>
        <Button disabled={busy} onClick={() => { setBlob(undefined); fail(''); }}>Убрать запись</Button>
      </div>
    </> : <>
      <div className="minutes-row">
        <Button icon={<Mic size={16} />} disabled={!confirmed || busy} onClick={begin}>Записать с микрофона</Button>
        <input aria-label="Загрузить аудио" type="file" accept=".mp3,.m4a,.mp4,.ogg,.wav,.webm" disabled={!confirmed || busy} onChange={e => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          if (!file.size || file.size > limit) return fail('Выберите непустой файл до 96 МБ');
          const mime: Record<string, string> = { mp3: 'mpeg', m4a: 'mp4', mp4: 'mp4', webm: 'webm', ogg: 'ogg', wav: 'wav' };
          const format = mime[file.name.split('.').pop()!.toLowerCase()];
          if (!format) return fail('Формат не поддерживается');
          fail('');
          setName(file.name);
          setBlob(file.slice(0, file.size, 'audio/' + format));
        }} />
      </div>
      <small className="muted">MP3, M4A, MP4, OGG, WAV или WebM · до 96 МБ и 2 часов</small>
    </>}
    {error && <p role="alert" className="field-error">{error}</p>}
  </div>;
}
