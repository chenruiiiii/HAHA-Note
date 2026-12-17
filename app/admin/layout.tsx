import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import AppShell from '@/components/layout/AppShell';
import { getCurrentUser } from '@/server/auth/current-user';

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const user = await getCurrentUser();

  if (!user) {
    redirect('/login');
  }

  if (user.role !== 'ADMIN') {
    redirect('/');
  }

  return <AppShell role={user.role}>{children}</AppShell>;
}
