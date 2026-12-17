'use client';

import MainContent from '@/components/layout/MainContent';
import { fetchWithAuth } from '@/lib/http';
import type {
  PerformanceConfidence,
  PerformanceDashboardData,
  PerformanceMetricOverviewItem,
  PerformanceRating,
  PerformanceSlowItem,
  PerformanceSummaryItem,
} from '@/lib/performance';
import {
  LineChartOutlined,
  LockOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons';
import { Alert, Button, Select, Table, type TableColumnsType } from 'antd';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import styles from './style.module.scss';

interface ResponseData<T> {
  code: number;
  data: T;
  message: string;
}

type Tone = 'good' | 'warn' | 'poor' | 'neutral';

const EMPTY_DATA: PerformanceDashboardData = {
  overview: {
    lcp: null,
    inp: null,
    cls: null,
    ai_first_token: null,
    ai_total: null,
  },
  summary: [],
  slow: [],
  totals: {
    count: 0,
    ai_success_rate: null,
    api_success_rate: null,
    confidence: 'exploratory',
    updated_at: null,
  },
  facets: {
    routes: [],
    devices: [],
    networks: [],
    releases: [],
    events: [],
  },
};

const HOURS_OPTIONS = [
  { value: 24, label: '最近 24 小时' },
  { value: 168, label: '最近 7 天' },
  { value: 720, label: '最近 30 天' },
] as const;

const RATING_LABELS: Record<PerformanceRating, string> = {
  good: '良好',
  'needs-improvement': '需改善',
  poor: '较差',
  unknown: '待评估',
};

const RATING_TONES: Record<PerformanceRating, Tone> = {
  good: 'good',
  'needs-improvement': 'warn',
  poor: 'poor',
  unknown: 'neutral',
};

const CONFIDENCE_LABELS: Record<PerformanceConfidence, string> = {
  exploratory: '探索性',
  low: '低置信度',
  reliable: '可信',
};

const CONFIDENCE_TONES: Record<PerformanceConfidence, Tone> = {
  exploratory: 'neutral',
  low: 'warn',
  reliable: 'good',
};

const DEVICE_LABELS: Record<string, string> = {
  mobile: '移动端',
  tablet: '平板',
  desktop: '桌面端',
  unknown: '未知',
};

const NETWORK_LABELS: Record<string, string> = {
  'slow-2g': '极慢 2G',
  '2g': '2G',
  '3g': '3G',
  '4g': '4G',
  '5g': '5G',
  wifi: 'Wi-Fi',
  unknown: '未知',
};

const DATE_TIME_FORMATTER = new Intl.DateTimeFormat('zh-CN', {
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

function formatMs(value?: number | null) {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return '--';
  }

  if (value >= 1000) {
    return `${(value / 1000).toFixed(2)}s`;
  }

  return `${Number.isInteger(value) ? value : value.toFixed(1)}ms`;
}

function formatCls(value?: number | null) {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return '--';
  }

  return value.toFixed(3);
}

function formatRate(value?: number | null) {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return '--';
  }

  return `${value.toFixed(1)}%`;
}

function formatDateTime(value?: string | null) {
  if (!value) {
    return '--';
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '--';
  }

  return DATE_TIME_FORMATTER.format(date);
}

function formatMetricValue(value: number, metricName?: string) {
  return metricName === 'CLS' ? formatCls(value) : formatMs(value);
}

function getApiRating(rate: number | null): PerformanceRating {
  if (rate === null) {
    return 'unknown';
  }

  if (rate >= 99) {
    return 'good';
  }

  if (rate >= 95) {
    return 'needs-improvement';
  }

  return 'poor';
}

interface MetricCard {
  key: string;
  label: string;
  caption: string;
  value: string;
  budgetLabel: string;
  ratio: number;
  rating: PerformanceRating;
  samples: number | null;
  confidence: PerformanceConfidence | null;
}

function buildOverviewCard(
  key: string,
  label: string,
  caption: string,
  overview: PerformanceMetricOverviewItem | null,
  formatValue: (value: number) => string,
  formatBudget: (budget: number) => string
): MetricCard {
  if (!overview) {
    return {
      key,
      label,
      caption,
      value: '--',
      budgetLabel: '所选范围内暂无样本',
      ratio: 0,
      rating: 'unknown',
      samples: null,
      confidence: null,
    };
  }

  return {
    key,
    label,
    caption,
    value: formatValue(overview.p75),
    budgetLabel: formatBudget(overview.budget),
    ratio: Math.min(Math.max(overview.p75 / overview.budget, 0), 1) * 100,
    rating: overview.rating,
    samples: overview.samples,
    confidence: overview.confidence,
  };
}

function RatingPill({ rating }: { rating: PerformanceRating }) {
  return (
    <span className={styles.ratingPill} data-tone={RATING_TONES[rating]}>
      {RATING_LABELS[rating]}
    </span>
  );
}

function ConfidencePill({ confidence }: { confidence: PerformanceConfidence }) {
  return (
    <span className={styles.confidencePill} data-tone={CONFIDENCE_TONES[confidence]}>
      {CONFIDENCE_LABELS[confidence]}
    </span>
  );
}

const summaryColumns: TableColumnsType<PerformanceSummaryItem> = [
  {
    title: '事件',
    dataIndex: 'event',
    key: 'event',
    width: 190,
  },
  {
    title: '指标',
    dataIndex: 'metric_name',
    key: 'metric_name',
    width: 140,
    render: (value?: string) => value || '—',
  },
  {
    title: '路由',
    dataIndex: 'route',
    key: 'route',
    width: 190,
    ellipsis: true,
  },
  {
    title: 'P75',
    dataIndex: 'p75',
    key: 'p75',
    width: 100,
    render: (value: number, record) => formatMetricValue(value, record.metric_name),
  },
  {
    title: 'P50',
    dataIndex: 'p50',
    key: 'p50',
    width: 100,
    render: (value: number, record) => formatMetricValue(value, record.metric_name),
  },
  {
    title: 'P95',
    dataIndex: 'p95',
    key: 'p95',
    width: 100,
    render: (value: number, record) => formatMetricValue(value, record.metric_name),
  },
  {
    title: '平均',
    dataIndex: 'avg',
    key: 'avg',
    width: 100,
    render: (value: number, record) => formatMetricValue(value, record.metric_name),
  },
  {
    title: '样本',
    dataIndex: 'samples',
    key: 'samples',
    width: 80,
  },
  {
    title: '预算',
    dataIndex: 'budget',
    key: 'budget',
    width: 100,
    render: (value: number | undefined, record) =>
      typeof value === 'number' ? formatMetricValue(value, record.metric_name) : '—',
  },
  {
    title: '评级',
    dataIndex: 'rating',
    key: 'rating',
    width: 96,
    render: (value: PerformanceRating) => <RatingPill rating={value} />,
  },
  {
    title: '置信度',
    dataIndex: 'confidence',
    key: 'confidence',
    width: 104,
    render: (value: PerformanceConfidence) => <ConfidencePill confidence={value} />,
  },
  {
    title: '设备',
    dataIndex: 'device_type',
    key: 'device_type',
    width: 90,
    render: (value: string) => DEVICE_LABELS[value] ?? value,
  },
  {
    title: '网络',
    dataIndex: 'network_type',
    key: 'network_type',
    width: 100,
    render: (value: string) => NETWORK_LABELS[value] ?? value,
  },
  {
    title: '版本',
    dataIndex: 'release',
    key: 'release',
    width: 120,
    ellipsis: true,
  },
  {
    title: '次数',
    dataIndex: 'count',
    key: 'count',
    width: 80,
  },
];

const slowColumns: TableColumnsType<PerformanceSlowItem> = [
  {
    title: '事件',
    dataIndex: 'event',
    key: 'event',
    width: 190,
  },
  {
    title: '指标',
    dataIndex: 'metric_name',
    key: 'metric_name',
    width: 140,
    render: (value?: string) => value || '—',
  },
  {
    title: '路由',
    dataIndex: 'route',
    key: 'route',
    width: 190,
    ellipsis: true,
  },
  {
    title: '耗时',
    dataIndex: 'duration_ms',
    key: 'duration_ms',
    width: 110,
    render: (value: number, record) => formatMetricValue(value, record.metric_name),
  },
  {
    title: '结果',
    dataIndex: 'success',
    key: 'success',
    width: 90,
    render: (value?: boolean) =>
      typeof value === 'boolean' ? (
        <span className={styles.ratingPill} data-tone={value ? 'good' : 'poor'}>
          {value ? '成功' : '失败'}
        </span>
      ) : (
        '—'
      ),
  },
  {
    title: '时间',
    dataIndex: 'timestamp',
    key: 'timestamp',
    width: 170,
    render: (value: string) => formatDateTime(value),
  },
];

export default function PerformanceDashboard() {
  const [hours, setHours] = useState(24);
  const [route, setRoute] = useState<string | undefined>();
  const [device, setDevice] = useState<string | undefined>();
  const [network, setNetwork] = useState<string | undefined>();
  const [release, setRelease] = useState<string | undefined>();
  const [event, setEvent] = useState<string | undefined>();
  const [data, setData] = useState<PerformanceDashboardData>(EMPTY_DATA);
  const [isLoading, setIsLoading] = useState(true);
  const [errorKind, setErrorKind] = useState<'unauthorized' | 'forbidden' | 'failed' | null>(null);
  const [error, setError] = useState('');
  const requestIdRef = useRef(0);

  const loadData = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    setIsLoading(true);
    setError('');

    try {
      const params = new URLSearchParams({
        hours: String(hours),
      });

      if (route) {
        params.set('route', route);
      }

      if (device) {
        params.set('device', device);
      }

      if (network) {
        params.set('network', network);
      }

      if (release) {
        params.set('release', release);
      }

      if (event) {
        params.set('event', event);
      }

      const response = await fetchWithAuth(`/api/performance?${params.toString()}`, {
        cache: 'no-store',
      });
      const json = (await response.json().catch(() => null)) as ResponseData<PerformanceDashboardData> | null;

      if (requestId !== requestIdRef.current) {
        return;
      }

      if (response.status === 403) {
        setErrorKind('forbidden');
        setError(json?.message || '仅管理员可访问性能监控');
        setData(EMPTY_DATA);
        return;
      }

      if (response.status === 401) {
        setErrorKind('unauthorized');
        setError(json?.message || '登录状态已失效，请重新登录');
        setData(EMPTY_DATA);
        return;
      }

      if (!response.ok || !json || json.code !== 200 || !json.data) {
        throw new Error(json?.message || `性能数据加载失败（${response.status}）`);
      }

      setData(json.data);
      setErrorKind(null);
    } catch (loadError) {
      if (requestId !== requestIdRef.current) {
        return;
      }

      setError(loadError instanceof Error && loadError.message ? loadError.message : '性能数据加载失败，请稍后重试');
      setErrorKind('failed');
      setData(EMPTY_DATA);
    } finally {
      if (requestId === requestIdRef.current) {
        setIsLoading(false);
      }
    }
  }, [device, event, hours, network, release, route]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadData();
    }, 0);

    return () => window.clearTimeout(timer);
  }, [loadData]);

  const resetFilters = useCallback(() => {
    setRoute(undefined);
    setDevice(undefined);
    setNetwork(undefined);
    setRelease(undefined);
    setEvent(undefined);
  }, []);

  const advancedFilterCount = [network, release, event].filter(Boolean).length;
  const activeFilterCount = [route, device, network, release, event].filter(Boolean).length;

  const metricCards = useMemo<MetricCard[]>(() => {
    const { overview } = data;
    const apiRate = data.totals.api_success_rate;

    return [
      buildOverviewCard('lcp', 'LCP P75', '最大内容绘制', overview.lcp, formatMs, (budget) => `预算 ≤ ${formatMs(budget)}`),
      buildOverviewCard('inp', 'INP P75', '交互到下一次绘制', overview.inp, formatMs, (budget) => `预算 ≤ ${formatMs(budget)}`),
      buildOverviewCard('cls', 'CLS P75', '累计布局偏移', overview.cls, formatCls, (budget) => `预算 ≤ ${formatCls(budget)}`),
      buildOverviewCard(
        'ai_first_token',
        'AI 首 token P75',
        'AI 流式首字延迟',
        overview.ai_first_token,
        formatMs,
        (budget) => `预算 ≤ ${formatMs(budget)}`
      ),
      buildOverviewCard(
        'ai_total',
        'AI 总耗时 P75',
        'AI 生成端到端',
        overview.ai_total,
        formatMs,
        (budget) => `预算 ≤ ${formatMs(budget)}`
      ),
      {
        key: 'api_success_rate',
        label: 'API 成功率',
        caption: '接口请求稳定度',
        value: formatRate(apiRate),
        budgetLabel: '目标 ≥ 99%',
        ratio: apiRate ?? 0,
        rating: getApiRating(apiRate),
        samples: null,
        confidence: null,
      },
    ];
  }, [data]);

  const confidence = data.totals.confidence;

  return (
    <MainContent isLoading={isLoading}>
      <div className={styles.page}>
        <header className={styles.hero}>
          <div className={styles.heroText}>
            <span className={styles.eyebrow}>ADMIN CONSOLE</span>
            <h1>性能监控</h1>
            <p>面向管理员的 Web Vitals、AI 流式体验与接口稳定性概览。</p>
          </div>
          <div className={styles.heroActions}>
            <span className={styles.adminBadge}>
              <span className={styles.adminDot} aria-hidden="true" />
              管理员视图
            </span>
            <div className={styles.updated}>
              <span>最后更新</span>
              <strong>{formatDateTime(data.totals.updated_at)}</strong>
            </div>
            <Button
              className={styles.refreshButton}
              icon={<ReloadOutlined />}
              loading={isLoading}
              onClick={() => void loadData()}
            >
              刷新
            </Button>
          </div>
        </header>

        <section className={styles.toolbar} aria-label="性能筛选条件">
          <div className={styles.toolbarRow}>
            <div className={styles.filterGroup}>
              <span className={styles.filterLabel}>时间范围</span>
              <div className={styles.segmented} role="group" aria-label="时间范围">
                {HOURS_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    className={styles.segment}
                    data-active={hours === option.value}
                    aria-pressed={hours === option.value}
                    onClick={() => setHours(option.value)}
                  >
                    {option.value === 24 ? '24 小时' : option.value === 168 ? '7 天' : '30 天'}
                  </button>
                ))}
              </div>
            </div>

            <div className={styles.filterField}>
              <span className={styles.filterLabel}>路由</span>
              <Select
                className={styles.select}
                value={route}
                onChange={setRoute}
                options={data.facets.routes.map((item) => ({ value: item, label: item }))}
                placeholder="全部路由"
                allowClear
                showSearch
                optionFilterProp="label"
              />
            </div>

            <div className={styles.filterField}>
              <span className={styles.filterLabel}>设备</span>
              <Select
                className={styles.select}
                value={device}
                onChange={setDevice}
                options={data.facets.devices.map((item) => ({
                  value: item,
                  label: DEVICE_LABELS[item] ?? item,
                }))}
                placeholder="全部设备"
                allowClear
              />
            </div>

            <div className={styles.toolbarSpacer} />

            <button
              type="button"
              className={styles.resetButton}
              onClick={resetFilters}
              disabled={activeFilterCount === 0}
            >
              重置筛选
            </button>
          </div>

          <details className={styles.advanced}>
            <summary className={styles.advancedSummary}>
              <span>高级筛选</span>
              <span className={styles.advancedHint}>网络 · 版本 · 事件</span>
              {advancedFilterCount > 0 && (
                <span className={styles.filterCount}>{advancedFilterCount}</span>
              )}
            </summary>
            <div className={styles.advancedBody}>
              <div className={styles.filterField}>
                <span className={styles.filterLabel}>网络</span>
                <Select
                  className={styles.select}
                  value={network}
                  onChange={setNetwork}
                  options={data.facets.networks.map((item) => ({
                    value: item,
                    label: NETWORK_LABELS[item] ?? item,
                  }))}
                  placeholder="全部网络"
                  allowClear
                />
              </div>
              <div className={styles.filterField}>
                <span className={styles.filterLabel}>版本</span>
                <Select
                  className={styles.select}
                  value={release}
                  onChange={setRelease}
                  options={data.facets.releases.map((item) => ({ value: item, label: item }))}
                  placeholder="全部版本"
                  allowClear
                />
              </div>
              <div className={styles.filterField}>
                <span className={styles.filterLabel}>事件</span>
                <Select
                  className={styles.select}
                  value={event}
                  onChange={setEvent}
                  options={data.facets.events.map((item) => ({ value: item, label: item }))}
                  placeholder="全部事件"
                  allowClear
                />
              </div>
            </div>
          </details>
        </section>

        {errorKind === 'forbidden' ? (
          <section className={styles.stateCard} role="alert">
            <span className={styles.stateIcon}>
              <SafetyCertificateOutlined />
            </span>
            <h2 className={styles.stateTitle}>仅管理员可访问性能监控</h2>
            <p className={styles.stateText}>
              {error || '当前账号没有查看性能数据的权限，请使用管理员账号登录。'}
            </p>
            <div className={styles.stateActions}>
              <Link href="/" className={styles.stateLink}>
                返回首页
              </Link>
            </div>
          </section>
        ) : errorKind === 'unauthorized' ? (
          <section className={styles.stateCard} role="alert">
            <span className={styles.stateIcon}>
              <LockOutlined />
            </span>
            <h2 className={styles.stateTitle}>登录状态已失效</h2>
            <p className={styles.stateText}>
              {error || '请重新登录管理员账号后再查看性能监控。'}
            </p>
            <div className={styles.stateActions}>
              <Link href="/login?redirect=/admin/performance" className={styles.stateLinkPrimary}>
                重新登录
              </Link>
              <Link href="/" className={styles.stateLink}>
                返回首页
              </Link>
            </div>
          </section>
        ) : (
          <>
            {errorKind === 'failed' && (
              <Alert
                className={styles.alert}
                type="error"
                showIcon
                message="性能数据加载失败"
                description={error || '请稍后重试。'}
                action={
                  <Button size="small" onClick={() => void loadData()}>
                    重试
                  </Button>
                }
              />
            )}

            {!errorKind && data.totals.count > 0 && (
              <>
                <div className={styles.metaBar}>
                  <div className={styles.metaItem}>
                    <span className={styles.metaLabel}>总体样本</span>
                    <strong className={styles.metaValue}>
                      {data.totals.count.toLocaleString('zh-CN')}
                    </strong>
                    <span
                      className={styles.confidencePill}
                      data-tone={CONFIDENCE_TONES[confidence]}
                    >
                      {CONFIDENCE_LABELS[confidence]}
                    </span>
                  </div>
                  <div className={styles.metaItem}>
                    <span className={styles.metaLabel}>AI 成功率</span>
                    <strong className={styles.metaValue}>
                      {formatRate(data.totals.ai_success_rate)}
                    </strong>
                  </div>
                  <div className={styles.metaItem}>
                    <span className={styles.metaLabel}>最后更新</span>
                    <strong className={styles.metaValue}>
                      {formatDateTime(data.totals.updated_at)}
                    </strong>
                  </div>
                  <span className={styles.metaNote}>
                    样本可信度：&lt; 20 探索性 · 20–99 低置信度 · ≥ 100 可信
                  </span>
                </div>

                <div className={styles.metricsGrid}>
                  {metricCards.map((card) => (
                    <article className={styles.metricCard} key={card.key}>
                      <div className={styles.metricHead}>
                        <div>
                          <h3 className={styles.metricLabel}>{card.label}</h3>
                          <p className={styles.metricCaption}>{card.caption}</p>
                        </div>
                        <RatingPill rating={card.rating} />
                      </div>
                      <div className={styles.metricValue}>{card.value}</div>
                      <div className={styles.metricFoot}>
                        <span>{card.budgetLabel}</span>
                        {card.samples !== null && card.confidence ? (
                          <span className={styles.metricSamples}>
                            <i
                              className={styles.confidenceDot}
                              data-tone={CONFIDENCE_TONES[card.confidence]}
                              aria-hidden="true"
                            />
                            n = {card.samples.toLocaleString('zh-CN')} ·{' '}
                            {CONFIDENCE_LABELS[card.confidence]}
                          </span>
                        ) : (
                          <span className={styles.metricSamples}>接口请求</span>
                        )}
                      </div>
                      <div className={styles.progressTrack} aria-hidden="true">
                        <span
                          className={styles.progressFill}
                          data-tone={RATING_TONES[card.rating]}
                          style={{ width: `${Math.min(Math.max(card.ratio, 0), 100)}%` }}
                        />
                      </div>
                    </article>
                  ))}
                </div>

                <details className={styles.diagnostics}>
                  <summary className={styles.diagnosticsSummary}>
                    <span className={styles.diagnosticsTitleWrap}>
                      <span className={styles.diagnosticsTitle}>调试与诊断数据</span>
                      <span className={styles.diagnosticsHint}>
                        明细表与慢事件默认折叠，仅管理员可见
                      </span>
                    </span>
                    <span className={styles.diagnosticsToggle}>
                      <span className={styles.whenClosed}>展开查看</span>
                      <span className={styles.whenOpen}>收起</span>
                    </span>
                  </summary>
                  <div className={styles.diagnosticsBody}>
                    <section className={styles.tableSection}>
                      <div className={styles.tableHead}>
                        <h3>指标 P75 明细</h3>
                        <span>共 {data.summary.length} 组，按 P75 降序</span>
                      </div>
                      <Table<PerformanceSummaryItem>
                        className={styles.table}
                        rowKey={(record) =>
                          `${record.event}-${record.metric_name ?? ''}-${record.route}-${record.device_type}-${record.network_type}-${record.release}`
                        }
                        columns={summaryColumns}
                        dataSource={data.summary}
                        pagination={{ pageSize: 8, showSizeChanger: false }}
                        size="small"
                        scroll={{ x: 1560 }}
                        locale={{ emptyText: '暂无聚合指标' }}
                      />
                    </section>

                    <section className={styles.tableSection}>
                      <div className={styles.tableHead}>
                        <h3>慢事件 Top 10</h3>
                        <span>按耗时降序，用于定位长尾问题</span>
                      </div>
                      <Table<PerformanceSlowItem>
                        className={styles.table}
                        rowKey={(record) =>
                          `${record.event}-${record.metric_name ?? ''}-${record.route}-${record.timestamp}-${record.duration_ms}`
                        }
                        columns={slowColumns}
                        dataSource={data.slow}
                        pagination={false}
                        size="small"
                        scroll={{ x: 880 }}
                        locale={{ emptyText: '暂无慢事件' }}
                      />
                    </section>
                  </div>
                </details>
              </>
            )}

            {!errorKind && data.totals.count === 0 && (
              <section className={styles.stateCard}>
                <span className={styles.stateIcon}>
                  <LineChartOutlined />
                </span>
                <h2 className={styles.stateTitle}>所选时间范围内暂无性能样本</h2>
                <p className={styles.stateText}>
                  尝试放宽时间范围或清除筛选条件。新上报的数据会在刷新后出现在这里。
                </p>
                {activeFilterCount > 0 && (
                  <div className={styles.stateActions}>
                    <button type="button" className={styles.stateButton} onClick={resetFilters}>
                      清除筛选条件
                    </button>
                  </div>
                )}
              </section>
            )}
          </>
        )}
      </div>
    </MainContent>
  );
}
