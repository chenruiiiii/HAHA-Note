import {
  ALLOWED_EVENTS,
  MAX_PERFORMANCE_PAYLOAD_BYTES,
  buildDashboardData,
  normalizePerformanceEvent,
} from '@/lib/performance';
import { normalizeRoute } from '@/lib/performance/route';
import type { PerformanceMetricPayload } from '@/lib/performance/types';
import { NextResponse } from 'next/server';
import { isPrismaBackend } from '@/server/auth/backend';
import { requireAdmin } from '@/server/dal/require-admin';
import { adminErrorResponse, privateJson } from '@/server/http/private-json';
import { listPerformanceEvents, savePerformanceEvent } from '@/server/dal/performance';

const DB_NAME = 'performance';
const COLLECTION_NAME = 'performance_events';
const MAX_QUERY_LIMIT = 1200;
const ALLOWED_DEVICES = new Set(['mobile', 'tablet', 'desktop', 'unknown']);
const ALLOWED_NETWORKS = new Set(['slow-2g', '2g', '3g', '4g', '5g', 'wifi', 'unknown']);

function toLimitedText(value: string | null, maxLength: number) {
  if (!value) {
    return undefined;
  }

  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLength) {
    return undefined;
  }

  return trimmed;
}

function getHours(searchParams: URLSearchParams) {
  const raw = Number(searchParams.get('hours') ?? 24);
  if (!Number.isFinite(raw)) {
    return 24;
  }

  return Math.max(1, Math.min(Math.floor(raw), 720));
}

async function readRequestBody(request: Request) {
  const body = await request.arrayBuffer();
  if (body.byteLength > MAX_PERFORMANCE_PAYLOAD_BYTES) {
    return { oversized: true } as const;
  }

  const text = new TextDecoder().decode(body);
  try {
    return { parsed: JSON.parse(text) as unknown } as const;
  } catch {
    return { parsed: null } as const;
  }
}

function buildQuery(searchParams: URLSearchParams, since: Date) {
  const query: Record<string, unknown> = {
    received_at: {
      $gte: since,
    },
  };

  const route = toLimitedText(searchParams.get('route'), 512);
  if (route) {
    query.route = normalizeRoute(route);
  }

  const event = toLimitedText(searchParams.get('event'), 64);
  if (event && ALLOWED_EVENTS.has(event as PerformanceMetricPayload['event'])) {
    query.event = event;
  }

  const device = toLimitedText(searchParams.get('device'), 16);
  if (device && ALLOWED_DEVICES.has(device)) {
    query.device_type = device;
  }

  const network = toLimitedText(searchParams.get('network'), 16);
  if (network && ALLOWED_NETWORKS.has(network)) {
    query.network_type = network;
  }

  const release = toLimitedText(searchParams.get('release'), 80);
  if (release) {
    query.release = release;
  }

  return query;
}

function buildPrismaFilters(searchParams: URLSearchParams, since: Date) {
  const route = toLimitedText(searchParams.get('route'), 512);
  const event = toLimitedText(searchParams.get('event'), 64);
  const device = toLimitedText(searchParams.get('device'), 16);
  const network = toLimitedText(searchParams.get('network'), 16);

  return {
    since,
    route: route ? normalizeRoute(route) : undefined,
    event:
      event && ALLOWED_EVENTS.has(event as PerformanceMetricPayload['event']) ? event : undefined,
    deviceType: device && ALLOWED_DEVICES.has(device) ? device : undefined,
    networkType: network && ALLOWED_NETWORKS.has(network) ? network : undefined,
    release: toLimitedText(searchParams.get('release'), 80),
    take: MAX_QUERY_LIMIT,
  };
}

export async function POST(request: Request): Promise<Response> {
  try {
    const bodyResult = await readRequestBody(request);

    if ('oversized' in bodyResult) {
      return NextResponse.json(
        {
          code: 413,
          message: 'Performance payload too large',
        },
        { status: 413 }
      );
    }

    const event = normalizePerformanceEvent(bodyResult.parsed);

    if (!event) {
      return NextResponse.json(
        {
          code: 400,
          message: 'Invalid performance event',
        },
        { status: 400 }
      );
    }

    if (isPrismaBackend()) {
      await savePerformanceEvent(event);
      return NextResponse.json({
        code: 200,
        message: 'ok',
      });
    }

    const { default: clientPromise } = await import('@/lib/mongodb');
    const client = await clientPromise;
    const collection = client.db(DB_NAME).collection(COLLECTION_NAME);
    const document = {
      ...event,
      received_at: new Date(),
    };

    if (event.event === 'web_vital' && event.metric_id) {
      await collection.updateOne(
        { event: 'web_vital', metric_id: event.metric_id },
        { $setOnInsert: document },
        { upsert: true }
      );
    } else {
      await collection.insertOne(document);
    }

    return NextResponse.json({
      code: 200,
      message: 'ok',
    });
  } catch {
    return NextResponse.json(
      {
        code: 500,
        message: 'Failed to save performance event',
      },
      { status: 500 }
    );
  }
}

export async function GET(request: Request): Promise<Response> {
  try {
    await requireAdmin(request);

    const { searchParams } = new URL(request.url);
    const hours = getHours(searchParams);
    const since = new Date(Date.now() - hours * 60 * 60 * 1000);

    if (isPrismaBackend()) {
      const events = await listPerformanceEvents(buildPrismaFilters(searchParams, since));

      return privateJson({
        code: 200,
        data: buildDashboardData(events),
        message: 'ok',
      });
    }

    const { default: clientPromise } = await import('@/lib/mongodb');
    const client = await clientPromise;
    const collection = client
      .db(DB_NAME)
      .collection<PerformanceMetricPayload & { received_at: Date }>(COLLECTION_NAME);
    const events = (await collection
      .find(buildQuery(searchParams, since))
      .sort({ received_at: -1 })
      .limit(MAX_QUERY_LIMIT)
      .project({ _id: 0, received_at: 0 })
      .toArray()) as PerformanceMetricPayload[];

    return privateJson({
      code: 200,
      data: buildDashboardData(events),
      message: 'ok',
    });
  } catch (error) {
    const authResponse = adminErrorResponse(error);
    if (authResponse) {
      return authResponse;
    }

    return privateJson(
      {
        code: 500,
        data: null,
        message: 'Failed to load performance events',
      },
      { status: 500 }
    );
  }
}
