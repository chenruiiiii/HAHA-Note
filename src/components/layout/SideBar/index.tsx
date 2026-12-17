'use client';

import { Menu, Tooltip, type MenuProps } from 'antd';
import './style.scss';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import logo from '@/assets/images/logo.png';
import { useGetRepositoryListQuery } from '@/store/modules/repository';
import { Repository } from '../Start/types/list';
import { FundProjectionScreenOutlined } from '@ant-design/icons';

type MenuItem = Required<MenuProps>['items'][number];

interface SideBarProps {
  role?: string;
}

function getItem(
  label: React.ReactNode,
  key: React.Key,
  icon?: React.ReactNode,
  children?: MenuItem[]
): MenuItem {
  return { key, icon, children, label } as MenuItem;
}

const ITEMS_UP: MenuItem[] = [
  getItem(
    <Link href="/">开始</Link>,
    '/',
    <i className="iconfont icon-zhukongtai" style={{ color: '#FBC91A' }}></i>
  ),
  getItem(
    <Link href="/ai-chat-home">AI写作</Link>,
    '/ai-chat-home',
    <i className="iconfont icon-aixiezuo" style={{ color: '#49CA72' }}></i>
  ),
  getItem(
    <Link href="/collect">收藏</Link>,
    '/collect',
    <i className="iconfont icon-shoucang1" style={{ color: '#4E30DC' }}></i>
  ),
  getItem(
    <Link href="/stroll">逛逛</Link>,
    '/stroll',
    <i className="iconfont icon-guangguang1" style={{ color: '#FF3A0C' }}></i>
  ),
];

const ADMIN_ITEMS: MenuItem[] = [
  getItem(
    <Link href="/admin/performance">性能监控</Link>,
    '/admin/performance',
    <FundProjectionScreenOutlined style={{ color: '#E85D3D' }} />
  ),
];

const handleRepoItems = (repoList: Repository[] = []) =>
  repoList.map((repo) =>
    getItem(<Link href={`/repo-detail/${repo._id}/home`}>{repo.title}</Link>, repo._id)
  );

export default function SideBar({ role }: SideBarProps) {
  const pathName = usePathname();
  const { data: repoList = [] } = useGetRepositoryListQuery();
  const selectedKey = pathName || '/';
  const isAdmin = role?.toUpperCase() === 'ADMIN';

  const itemsDown: MenuItem[] = [
    getItem(
      <Link href="/repository">知识库</Link>,
      'sub1',
      <i className="iconfont icon-zhishiku" style={{ color: '#0062FF' }} />,
      handleRepoItems(repoList)
    ),
  ];

  return (
    <div className="menu-content">
      <div className="space-logo">
        <Tooltip title="HAHA-Note">
          <Image
            src={logo}
            alt="HAHA-Note"
            width={35}
            height={35}
            style={{ borderRadius: '50%' }}
            className="shadow"
          />
        </Tooltip>
      </div>

      <Menu selectedKeys={[selectedKey]} mode="inline" items={ITEMS_UP} />

      {isAdmin && (
        <div className="admin-menu" aria-label="管理员导航">
          <div className="admin-menu__label">管理后台</div>
          <Menu selectedKeys={[selectedKey]} mode="inline" items={ADMIN_ITEMS} />
        </div>
      )}

      <div className="space"></div>
      <Menu
        selectedKeys={[selectedKey]}
        defaultOpenKeys={[selectedKey]}
        mode="inline"
        items={itemsDown}
      />
    </div>
  );
}
