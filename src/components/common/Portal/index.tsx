'use client';

import React, { useSyncExternalStore } from 'react';
import './style.scss';
import { createPortal } from 'react-dom';

interface PortalProps {
  children: React.ReactNode;
  container?: string;
}

const subscribe = () => () => undefined;

function useIsClient() {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false
  );
}

const Portal = ({ children, container = 'portal-root' }: PortalProps) => {
  const isClient = useIsClient();

  if (!isClient) return null;

  const containerElement = document.getElementById(container);
  if (!containerElement) return null;

  return createPortal(children, containerElement);
};

export default Portal;
