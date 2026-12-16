'use client';
import styles from './style.module.scss';
import { Segmented } from 'antd';
import DocList from '@/components/layout/Start/components/DocList';

const RepositoryFiltering = () => {
  const filteringOptions = ['我个人的', '我协作的'];

  return (
    <>
      <div className={styles['repository-filtering']}>
        <Segmented<string> options={filteringOptions} defaultValue="我个人的" />
      </div>
      <div className="file-table">
        <DocList />
      </div>
    </>
  );
};

export default RepositoryFiltering;
