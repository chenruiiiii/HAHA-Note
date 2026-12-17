import { describe, expect, it } from 'vitest';
import { buildDashboardData, getPerformanceConfidence, percentile } from './aggregation';
import type { PerformanceMetricPayload } from './types';

describe('getPerformanceConfidence', () => {
  it('treats samples below 20 as exploratory', () => {
    expect(getPerformanceConfidence(0)).toBe('exploratory');
    expect(getPerformanceConfidence(19)).toBe('exploratory');
  });

  it('treats 20 to 99 samples as low confidence', () => {
    expect(getPerformanceConfidence(20)).toBe('low');
    expect(getPerformanceConfidence(99)).toBe('low');
  });

  it('treats 100 or more samples as reliable', () => {
    expect(getPerformanceConfidence(100)).toBe('reliable');
    expect(getPerformanceConfidence(250)).toBe('reliable');
  });
});

describe('percentile', () => {
  it('returns 0 for an empty list and the nearest-rank value otherwise', () => {
    expect(percentile([], 75)).toBe(0);
    expect(percentile([1000, 2000, 3000, 4000], 75)).toBe(3000);
  });
});

describe('buildDashboardData', () => {
  it('returns an empty overview without fabricating zeroed metrics', () => {
    const data = buildDashboardData([]);

    expect(data.overview).toEqual({
      lcp: null,
      inp: null,
      cls: null,
      ai_first_token: null,
      ai_total: null,
    });
    expect(data.totals.count).toBe(0);
    expect(data.totals.confidence).toBe('exploratory');
    expect(data.totals.updated_at).toBeNull();
  });

  it('aggregates LCP into an overall P75 overview item', () => {
    const events: PerformanceMetricPayload[] = [
      { event: 'web_vital', metric_name: 'LCP', duration_ms: 1000, route: '/' },
      { event: 'web_vital', metric_name: 'LCP', duration_ms: 2000, route: '/' },
      { event: 'web_vital', metric_name: 'LCP', duration_ms: 3000, route: '/' },
      { event: 'web_vital', metric_name: 'LCP', duration_ms: 4000, route: '/' },
    ];

    const data = buildDashboardData(events);

    expect(data.overview.lcp).toMatchObject({
      p75: 3000,
      budget: 2500,
      rating: 'needs-improvement',
      samples: 4,
      confidence: 'exploratory',
    });
  });

  it('builds AI first-token and AI total overview items', () => {
    const events: PerformanceMetricPayload[] = [
      { event: 'ai_first_token', metric_name: 'ai_first_token_ms', first_token_ms: 1200 },
      { event: 'ai_first_token', metric_name: 'ai_first_token_ms', first_token_ms: 900 },
      {
        event: 'ai_generation_completed',
        metric_name: 'ai_total_ms',
        total_ms: 8000,
        success: true,
      },
      {
        event: 'ai_generation_completed',
        metric_name: 'ai_total_ms',
        total_ms: 12000,
        success: true,
      },
    ];

    const data = buildDashboardData(events);

    expect(data.overview.ai_first_token).toMatchObject({
      p75: 1200,
      budget: 1500,
      rating: 'good',
      samples: 2,
    });
    expect(data.overview.ai_total).toMatchObject({
      p75: 12000,
      budget: 10000,
      rating: 'needs-improvement',
      samples: 2,
    });
  });

  it('uses the latest valid timestamp as updated_at', () => {
    const events: PerformanceMetricPayload[] = [
      { event: 'web_vital', metric_name: 'LCP', duration_ms: 1000, timestamp: '2026-01-01T00:00:00Z' },
      { event: 'web_vital', metric_name: 'LCP', duration_ms: 1200, timestamp: '2026-01-03T12:00:00Z' },
      { event: 'web_vital', metric_name: 'LCP', duration_ms: 1200, timestamp: 'not-a-date' },
    ];

    expect(buildDashboardData(events).totals.updated_at).toBe('2026-01-03T12:00:00.000Z');
  });

  it('dedupes web_vital events that share a metric_id', () => {
    const events: PerformanceMetricPayload[] = [
      { event: 'web_vital', metric_name: 'LCP', metric_id: 'm1', duration_ms: 1000 },
      { event: 'web_vital', metric_name: 'LCP', metric_id: 'm1', duration_ms: 5000 },
    ];

    const data = buildDashboardData(events);

    expect(data.totals.count).toBe(1);
    expect(data.overview.lcp?.samples).toBe(1);
    expect(data.overview.lcp?.p75).toBe(1000);
  });

  it('marks summary rows without a budget as unknown rating', () => {
    const events: PerformanceMetricPayload[] = [
      { event: 'note_save_completed', duration_ms: 400, route: '/n/1' },
      { event: 'note_save_completed', duration_ms: 600, route: '/n/1' },
    ];

    const data = buildDashboardData(events);

    expect(data.summary[0]?.rating).toBe('unknown');
    expect(data.summary[0]?.budget).toBeUndefined();
  });
});
