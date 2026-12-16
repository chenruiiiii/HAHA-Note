import HAEmpty from '@/components/common/HAEmpty';
import type { ReactNode } from 'react';

export const handleEmpty = <T,>(data: readonly T[] | null | undefined, node: ReactNode) => {
  if (!data?.length) return <HAEmpty />;
  return node;
};
