import { ArrowRight, KeyRound, QrCode as QrIcon } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { ApiError } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { Avatar } from '../../ui/Avatar';
import { Button } from '../../ui/Button';
import { Field } from '../../ui/Field';
import { Logo } from '../../ui/Logo';
import { Segmented } from '../../ui/Misc';
import { Backdrop } from '../../ui/fx/Backdrop';
import { Glass } from '../../ui/fx/Glass';
import { QrLogin } from './QrLogin';
import { SandboxCard, useSandbox } from './SandboxCard';
import './auth.css';

/** Демо-вход: каждая роль видит свой срез — так проще показать права на питче. */
export const DEMO_PEOPLE = [
  { email: 'director@offix.demo', name: 'Алексей Петров', role: 'Проректор' },
  { email: 'olga@offix.demo', name: 'Ольга Смирнова', role: 'Руководитель офиса' },
  { email: 'dima@offix.demo', name: 'Дмитрий Орлов', role: 'Разработчик' },
  { email: 'anna@offix.demo', name: 'Анна Королёва', role: 'Специалист' },
];
const DEMO_PASSWORD = 'offix-demo';

/** Куда вернуть после входа: только свой адрес, без «//чужой-сайт». */
export function safeNext(next: string | null): string {
  return next && /^\/(?!\/)[^\s]*$/.test(next) && !next.startsWith('/login') ? next : '/app';
}

export function LoginPage() {
  const { token, login, register, applyToken } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [byQr, setByQr] = useState(false);
  const [form, setForm] = useState({ email: '', password: '', company_name: '', display_name: '' });
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // Песочница для жюри: сервер запущен с OFFIX_SANDBOX=1. Иначе — null, и страница как обычно.
  const sandboxQuery = useSandbox();
  const config = sandboxQuery.data;
  const sandbox = config?.enabled && config.people.length ? config : null;
  const canRegister = config?.registration_enabled !== false && !sandbox;
  // Пока не знаем, песочница ли это, не показываем ни демо-людей, ни карточку:
  // иначе на сервере жюри на секунду мелькают чужие сотрудники.
  const checking = sandboxQuery.isPending;

  if (token) return <Navigate to={next} replace />;

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setMessage(null);
    setErrors({});
    try {
      await fn();
      navigate(next);
    } catch (e) {
      if (e instanceof ApiError) {
        setErrors(e.fields);
        setMessage(Object.keys(e.fields).length ? null : e.message);
      } else setMessage('Что-то пошло не так');
    } finally {
      setBusy(null);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (mode === 'login' || !canRegister) {
      const local: Record<string, string> = {};
      if (!form.email.trim()) local.email = sandbox ? 'Введите логин или почту' : 'Введите почту';
      if (!form.password) local.password = 'Введите пароль';
      if (Object.keys(local).length) return setErrors(local);
      void run('form', () => login(form.email, form.password));
    } else {
      if (!consent) return setErrors({ consent: 'Подтвердите согласие на обработку персональных данных' });
      void run('form', () => register({ company_name: form.company_name, display_name: form.display_name, email: form.email, password: form.password, consent }));
    }
  };

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });

  return (
    <div className={`auth ${sandbox ? 'is-sandbox' : ''} ${checking ? 'is-checking' : ''}`} aria-busy={checking || undefined}>
      <div className="auth-form">
        <Link to="/" aria-label="На главную">
          <Logo size={30} />
        </Link>
        <div className="stack" style={{ '--gap': '8px' } as React.CSSProperties}>
          <h1>{mode === 'register' ? 'Создайте пространство' : sandbox ? 'Песочница offix' : 'С возвращением'}</h1>
          <p className="muted">
            {mode === 'register'
              ? 'Компания и вы — владелец. Отделы и команды добавите, когда понадобятся.'
              : sandbox
                ? 'Выберите сотрудника университета в карточке «Песочница для жюри» или введите его логин и пароль.'
                : 'Войдите, чтобы увидеть, как движутся ваши цели.'}
          </p>
        </div>
        {canRegister && <Segmented
          label="Вход или регистрация"
          value={mode}
          onChange={(m) => {
            setMode(m);
            setErrors({});
            setMessage(null);
          }}
          options={[
            { value: 'login', label: 'Вход' },
            { value: 'register', label: 'Новая компания' },
          ]}
        />}
        {mode === 'login' && byQr ? (
          <>
            <QrLogin onToken={applyToken} />
            <Button variant="ghost" icon={<KeyRound size={16} />} onClick={() => setByQr(false)}>
              По паролю
            </Button>
          </>
        ) : (
        <form className="stack" style={{ '--gap': '16px' } as React.CSSProperties} onSubmit={submit} noValidate>
          {mode === 'register' && (
            <>
              <Field label="Организация" error={errors.company_name}>
                {(p) => <input className="input" {...p} value={form.company_name} onChange={set('company_name')} placeholder="Например, Финансовый университет" autoComplete="organization" />}
              </Field>
              <Field label="Как вас зовут" error={errors.display_name}>
                {(p) => <input className="input" {...p} value={form.display_name} onChange={set('display_name')} placeholder="Имя и фамилия" autoComplete="name" />}
              </Field>
            </>
          )}
          {sandbox && mode === 'login' ? (
            <Field label="Логин или почта" error={errors.email}>
              {(p) => <input className="input" {...p} type="text" value={form.email} onChange={set('email')} placeholder="rector" autoComplete="username" autoCapitalize="none" spellCheck={false} />}
            </Field>
          ) : (
            <Field label="Почта" error={errors.email}>
              {(p) => <input className="input" {...p} type="email" value={form.email} onChange={set('email')} placeholder="name@company.ru" autoComplete="email" />}
            </Field>
          )}
          <Field label="Пароль" error={errors.password} hint={mode === 'register' ? 'Не короче 8 символов' : undefined}>
            {(p) => <input className="input" {...p} type="password" value={form.password} onChange={set('password')} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />}
          </Field>
          {mode === 'register' && (
            <div className="auth-consent">
              <label className="row">
                <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} aria-invalid={!!errors.consent || undefined} aria-describedby={errors.consent ? 'consent-error' : undefined} />
                <span>
                  Соглашаюсь на обработку персональных данных по{' '}
                  <Link to="/privacy" target="_blank" rel="noreferrer">
                    политике offix
                  </Link>
                </span>
              </label>
              {errors.consent && (
                <div className="field-error" id="consent-error" role="alert">
                  {errors.consent}
                </div>
              )}
            </div>
          )}
          {message && (
            <div className="field-error" role="alert">
              {message}
            </div>
          )}
          <Button variant="primary" size="lg" type="submit" loading={busy === 'form'} icon={<ArrowRight size={18} />} style={{ flexDirection: 'row-reverse' }}>
            {mode === 'login' ? 'Войти' : 'Создать и начать'}
          </Button>
          {mode === 'login' && (
            <Button variant="ghost" icon={<QrIcon size={16} />} onClick={() => setByQr(true)}>
              По QR-коду с телефона
            </Button>
          )}
        </form>
        )}
        {mode === 'login' && !byQr && !sandbox && !checking && (
          <div className="stack" style={{ '--gap': '10px' } as React.CSSProperties}>
            <div className="eyebrow">Демо — войти как</div>
            <div className="demo-people">
              {DEMO_PEOPLE.map((p) => (
                <button key={p.email} type="button" className="demo-person" onClick={() => void run(p.email, () => login(p.email, DEMO_PASSWORD))} disabled={!!busy}>
                  <Avatar name={p.name} size={32} />
                  <span className="grow">
                    <span className="clip" style={{ display: 'block', fontWeight: 600, fontSize: 13.5 }}>
                      {p.name}
                    </span>
                    <span className="clip faint" style={{ display: 'block', fontSize: 12 }}>
                      {busy === p.email ? 'Входим…' : p.role}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      <Backdrop variant="login" framed className="auth-art on-color">
        {sandbox ? (
          <SandboxCard
            info={sandbox}
            busy={busy}
            onPick={(p) => {
              // Щелчок и заполняет форму, и сразу входит: видно, какой логин сработал.
              setMode('login');
              setByQr(false);
              setForm((f) => ({ ...f, email: p.login, password: p.password }));
              void run(p.login, () => login(p.login, p.password));
            }}
          />
        ) : (
        <div aria-hidden>
          <Glass className="auth-glass" radius={32} elasticity={0.1} clip>
            <div className="auth-glass-body">
              <div className="eyebrow">Время обработки заявки</div>
              <div className="big">
                <span className="dim">40 → </span>36,5
                <span className="dim"> → </span>
                <span className="acc">30</span>
                <span className="dim" style={{ fontSize: '0.4em', letterSpacing: 0 }}>
                  {' '}
                  мин
                </span>
              </div>
              <p>Цель — это изменение показателя, а не список дел. offix показывает, движется ли он, и что мешает.</p>
            </div>
          </Glass>
        </div>
        )}
      </Backdrop>
    </div>
  );
}
