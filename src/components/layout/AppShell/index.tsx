'use client';

import { Layout } from 'antd';
import { Content } from 'antd/es/layout/layout';
import { ReactNode, useState } from 'react';
import { Provider } from 'react-redux';
import SideBar from '@/components/layout/SideBar';
import store from '@/store';

const { Sider: Aside } = Layout;
const asideStyle = {
  flex: '0 0 var(--width-sidebar)',
  maxWidth: 'var(--width-sidebar)',
  minWidth: 'var(--width-sidebar)',
  width: 'var(--width-sidebar)',
  height: '99.95vh',
};
const layoutStyle = {
  height: '100vh',
  minHeight: 0,
};
const contentStyle = {
  height: '100%',
  minHeight: 0,
};

interface AppShellProps {
  children: ReactNode;
  role?: string;
}

export default function AppShell({ children, role }: AppShellProps) {
  const [collapsed, setCollapsed] = useState(false);

  return (
    <Provider store={store}>
      <div className="layout" style={layoutStyle}>
        <Aside
          collapsible
          collapsed={collapsed}
          onCollapse={(value) => setCollapsed(value)}
          style={asideStyle}
        >
          <SideBar role={role} />
        </Aside>
        <Layout style={contentStyle}>
          <Content style={contentStyle}>{children}</Content>
        </Layout>
      </div>
    </Provider>
  );
}