import type { Metadata } from 'next';
import PerformanceDashboard from '@/components/layout/PerformanceDashboard';

export const metadata: Metadata = {
  title: '性能监控',
  description: '管理员专属的应用性能与稳定性监控面板',
};

export default function AdminPerformancePage() {
  return <PerformanceDashboard />;
}
