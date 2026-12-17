import type { ReactNode } from 'react';
import AppShell from '@/components/layout/AppShell';
import { getCurrentUser } from '@/server/auth/current-user';

export default async function HomeLayout({ children }: { children: ReactNode }) {
  const user = await getCurrentUser();

  return <AppShell role={user?.role}>{children}</AppShell>;
}
