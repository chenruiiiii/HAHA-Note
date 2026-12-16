'use client';

import PublicNote from '@/components/layout/PublicNote';
import type { PublicNoteDetail } from '@/types/public-note';

interface PublicNoteContentProps {
  /** 服务端首屏已解析的详情，避免客户端重复首屏加载。 */
  initialDetail: PublicNoteDetail;
}

function PublicNoteContent({ initialDetail }: PublicNoteContentProps) {
  return <PublicNote detail={initialDetail} />;
}

export default PublicNoteContent;
