'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Button from './ui/Button.js';
import { Alert, Input } from './ui/FormControls.js';
import { IconEye, IconEyeOff } from './ui/Icons.js';

export default function LoginForm() {
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setLoading(true);

    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const data = await response.json();

      if (!response.ok) {
        setError(data?.message || 'ورود انجام نشد.');
        return;
      }

      if (data?.user?.role === 'manager') {
        router.push('/admin');
      } else {
        router.push('/agent');
      }
      router.refresh();
    } catch {
      setError('ارتباط با سرور برقرار نشد.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <label htmlFor="login-username" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
          نام کاربری
        </label>
        <Input
          id="login-username"
          name="username"
          type="text"
          dir="ltr"
          autoComplete="username"
          required
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          placeholder="manager"
          className="min-h-[44px]"
        />
      </div>

      <div>
        <label htmlFor="login-password" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
          رمز عبور
        </label>
        <div className="relative">
          <Input
            id="login-password"
            name="password"
            type={showPassword ? 'text' : 'password'}
            dir="ltr"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="min-h-[44px] pl-10"
          />
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            aria-label={showPassword ? 'پنهان کردن پسورد' : 'آشکارسازی پسورد'}
            className="absolute left-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-surface-muted)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            {showPassword ? <IconEyeOff size={16} /> : <IconEye size={16} />}
          </button>
        </div>
      </div>

      {error && <Alert tone="error">{error}</Alert>}

      <Button type="submit" size="lg" loading={loading} className="w-full">
        {loading ? 'در حال بررسی...' : 'ورود به حساب کاربری'}
      </Button>
    </form>
  );
}
