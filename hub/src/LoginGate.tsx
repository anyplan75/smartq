import { FormEvent, ReactNode, useState } from 'react';

/** 관제 화면 앞에서 이름·전화번호·비밀번호로 들어간다. 무대·출력 화면은 로그인 없이 연다. */
export function LoginGate({ children }: { children: ReactNode }) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [ready, setReady] = useState(() => sessionStorage.getItem('smartq.login') === '1');

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    try {
      const res = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, phone, password }),
      });
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string };
      if (!res.ok || !body.ok) {
        setError(body.message || '이름·전화번호·비밀번호를 확인하세요');
        return;
      }
      sessionStorage.setItem('smartq.login', '1');
      setReady(true);
    } catch {
      setError('허브에 닿지 않습니다');
    }
  }

  if (ready) return <>{children}</>;

  return (
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: 'var(--bg)', color: 'var(--text)' }}>
      <form onSubmit={(e) => void onSubmit(e)} style={{ width: 360, padding: 24, background: 'var(--bg-elev)', border: '1px solid var(--line)', borderRadius: 12 }}>
        <h1 style={{ margin: '0 0 8px', fontSize: 20 }}>SmartQ 로그인</h1>
        <p style={{ margin: '0 0 16px', color: 'var(--muted)', fontSize: 13 }}>이름·전화번호·비밀번호를 넣습니다. 처음이면 이 허브에 계정이 만들어집니다.</p>
        <label style={{ display: 'block', marginBottom: 10, fontSize: 13 }}>
          이름
          <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" style={{ display: 'block', width: '100%', marginTop: 4, padding: 8 }} />
        </label>
        <label style={{ display: 'block', marginBottom: 10, fontSize: 13 }}>
          전화번호
          <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoComplete="tel" style={{ display: 'block', width: '100%', marginTop: 4, padding: 8 }} />
        </label>
        <label style={{ display: 'block', marginBottom: 14, fontSize: 13 }}>
          비밀번호
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" style={{ display: 'block', width: '100%', marginTop: 4, padding: 8 }} />
        </label>
        {error ? <p style={{ color: 'var(--danger)', fontSize: 13 }}>{error}</p> : null}
        <button type="submit" style={{ width: '100%', padding: 10, fontWeight: 700 }}>로그인</button>
      </form>
    </div>
  );
}
