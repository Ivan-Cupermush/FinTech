import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api, ApiError } from '../../lib/api';
import { Button } from '../../ui/Button';
import { Field } from '../../ui/Field';
import { Logo } from '../../ui/Logo';
import './auth.css';

export function PasswordSetupPage() {
  const token = useLocation().hash.slice(1);
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const valid = /^[A-Za-z0-9_-]{43}$/.test(token);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid || busy) return;
    if (password !== repeat) {
      setError('Пароли не совпадают');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api('/auth/setup-password', { body: { token, password } });
      navigate('/login', { replace: true });
    } catch (e) {
      setError(e instanceof ApiError ? e.fields.password ?? e.message : 'Не удалось сохранить пароль');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth">
      <div className="auth-form">
        <Link to="/login" aria-label="На страницу входа"><Logo size={30} /></Link>
        <h1>Установите пароль</h1>
        {valid ? (
          <form className="stack" onSubmit={(e) => void save(e)}>
            <Field label="Новый пароль" required>
              {(p) => <input {...p} className="input" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
            </Field>
            <Field label="Повторите пароль" required>
              {(p) => <input {...p} className="input" type="password" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} />}
            </Field>
            {error && <p className="field-error" role="alert">{error}</p>}
            <Button type="submit" variant="primary" loading={busy}>Сохранить пароль</Button>
          </form>
        ) : <p role="alert">Ссылка неполная. Запросите новую у администратора.</p>}
      </div>
    </div>
  );
}

