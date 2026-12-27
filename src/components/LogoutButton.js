'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Button from './ui/Button.js';
import { IconLogout } from './ui/Icons.js';

export default function LogoutButton({ className = '', size = 'sm', fullWidth = false }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  async function handleLogout() {
    setLoading(true);
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
      router.push('/');
      router.refresh();
    } finally {
      setLoading(false);
    }
  }

  return (
    <Button
      variant="secondary"
      size={size}
      loading={loading}
      onClick={handleLogout}
      className={`${fullWidth ? 'w-full' : ''} ${className}`}
    >
      {!loading && <IconLogout size={15} />}
      <span>{loading ? 'در حال خروج...' : 'خروج از حساب'}</span>
    </Button>
  );
}
