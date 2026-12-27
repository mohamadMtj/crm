'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Button from './ui/Button.js';
import { Alert, Input } from './ui/FormControls.js';

export default function SetupForm() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');

    if (password !== confirmPassword) {
      setError('رمز عبور و تکرار آن یکسان نیستند.');
      return;
    }

    if (password.length < 8) {
      setError('رمز عبور باید حداقل ۸ کاراکتر باشد.');
      return;
    }

    setLoading(true);
    try {
      const response = await fetch('/api/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, username, password }),
      });
      const data = await response.json();

      if (!response.ok) {
        setError(data?.message || 'ایجاد حساب مدیر انجام نشد.');
        return;
      }

      router.push('/admin');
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
        <label htmlFor="setup-name" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
          نام و نام خانوادگی مدیر
        </label>
        <Input
          id="setup-name"
          name="name"
          type="text"
          required
          minLength={2}
          maxLength={80}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="مثال: مدیر فروش"
          className="min-h-[44px]"
        />
      </div>

      <div>
        <label htmlFor="setup-username" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
          نام کاربری (انگلیسی)
        </label>
        <Input
          id="setup-username"
          name="username"
          type="text"
          dir="ltr"
          required
          minLength={3}
          maxLength={40}
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          placeholder="manager"
          className="min-h-[44px]"
        />
      </div>

      <div>
        <label htmlFor="setup-password" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
          رمز عبور (حداقل ۸ کاراکتر)
        </label>
        <Input
          id="setup-password"
          name="password"
          type="password"
          dir="ltr"
          autoComplete="new-password"
          required
          minLength={8}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="min-h-[44px]"
        />
      </div>

      <div>
        <label htmlFor="setup-confirm" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
          تکرار رمز عبور
        </label>
        <Input
          id="setup-confirm"
          name="confirmPassword"
          type="password"
          dir="ltr"
          autoComplete="new-password"
          required
          minLength={8}
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          className="min-h-[44px]"
        />
      </div>

      {error && <Alert tone="error">{error}</Alert>}

      <Button type="submit" size="lg" loading={loading} className="w-full">
        {loading ? 'در حال ایجاد حساب...' : 'ایجاد حساب مدیر'}
      </Button>
    </form>
  );
}
