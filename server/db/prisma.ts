
import { PrismaClient } from '@prisma/client';

declare global {
  // eslint-disable-next-line no-var
  var _prismaInstance: PrismaClient | undefined;
}

/**
 * Normalizes PostgreSQL connection strings for poolers
 * such as Neon, Supabase and PgBouncer.
 */
export function getNormalizedDatabaseUrl(
  rawUrl?: string
): string | undefined {
  const url = rawUrl || process.env.DATABASE_URL;

  if (!url) return undefined;

  try {
    const parsed = new URL(url);

    const isPooler =
      parsed.hostname.includes('pooler') ||
      parsed.hostname.includes('neon.tech') ||
      parsed.searchParams.has('pgbouncer');

    if (isPooler) {
      parsed.searchParams.set('pgbouncer', 'true');

      if (!parsed.searchParams.has('connect_timeout')) {
        parsed.searchParams.set('connect_timeout', '15');
      }

      if (!parsed.searchParams.has('pool_timeout')) {
        parsed.searchParams.set('pool_timeout', '15');
      }

      if (!parsed.searchParams.has('connection_limit')) {
        parsed.searchParams.set('connection_limit', '10');
      }
    }

    return parsed.toString();
  } catch {
    return url;
  }
}

// Sync normalized URL into process.env.
const normalizedDbUrl = getNormalizedDatabaseUrl();

if (normalizedDbUrl && process.env.DATABASE_URL) {
  process.env.DATABASE_URL = normalizedDbUrl;
}

/**
 * Creates a Prisma Client instance.
 */
function createPrismaClient(): PrismaClient {
  const client = new PrismaClient({
    datasources: normalizedDbUrl
      ? { db: { url: normalizedDbUrl } }
      : undefined,

    log:
      process.env.NODE_ENV === 'development'
        ? [
            { level: 'warn', emit: 'event' },
            { level: 'error', emit: 'event' },
          ]
        : [{ level: 'error', emit: 'event' }],
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (client as any).$on?.('error', (e: any) => {
    const msg = String(e?.message || e);

    if (
      msg.includes('kind: Closed') ||
      msg.includes('Closed') ||
      msg.includes('connection closed')
    ) {
      console.warn(
        '[Prisma] Pooled connection closed by remote gateway; reconnecting on demand.'
      );
    } else {
      console.error('[Prisma Error]:', msg);
    }
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (client as any).$on?.('warn', (e: any) => {
    console.warn('[Prisma Warning]:', e?.message || e);
  });

  return client;
}

/**
 * Prisma Client singleton.
 */
export const prisma: PrismaClient =
  global._prismaInstance || createPrismaClient();

if (process.env.NODE_ENV !== 'production') {
  global._prismaInstance = prisma;
}

// --------------------------------------------------
// Database health check
// --------------------------------------------------

let lastCheckTime = 0;
let cachedConnectionStatus = false;
let ongoingCheck: Promise<boolean> | null = null;

const HEALTH_CACHE_TTL_MS = 10000;
const HEALTH_CHECK_TIMEOUT_MS = 4000;

/**
 * Checks PostgreSQL connectivity with caching and timeout protection.
 *
 * forceFresh = true bypasses the cached result and starts a new check.
 */
export async function isDatabaseConnected(
  forceFresh = false
): Promise<boolean> {
  if (!process.env.DATABASE_URL) {
    cachedConnectionStatus = false;
    lastCheckTime = 0;
    return false;
  }

  const now = Date.now();

  // Return cached result when still valid.
  if (
    !forceFresh &&
    now - lastCheckTime < HEALTH_CACHE_TTL_MS
  ) {
    return cachedConnectionStatus;
  }

  // Reuse an ongoing check unless a fresh check was explicitly requested.
  if (!forceFresh && ongoingCheck) {
    return ongoingCheck;
  }

  let check!: Promise<boolean>;
  check = (async (): Promise<boolean> => {
    let timeoutId: ReturnType<typeof setTimeout> | undefined;

    try {
      await Promise.race([
        prisma.$queryRaw`SELECT 1`,

        new Promise<never>((_, reject) => {
          timeoutId = setTimeout(() => {
            reject(new Error('DB ping timeout'));
          }, HEALTH_CHECK_TIMEOUT_MS);
        }),
      ]);

      cachedConnectionStatus = true;

      console.log('[Prisma] Database health check successful.');

      return true;
    } catch (error: unknown) {
      cachedConnectionStatus = false;

      console.error(
        '[Prisma] Database health check failed:',
        error instanceof Error ? error.message : error
      );

      return false;
    } finally {
      if (timeoutId) {
        clearTimeout(timeoutId);
      }

      // Only the latest check should update the shared cache timestamp.
      if (ongoingCheck === check) {
        lastCheckTime = Date.now();
        ongoingCheck = null;
      }
    }
  })();

  ongoingCheck = check;

  return check;
}

// --------------------------------------------------
// Prisma retry handling
// --------------------------------------------------

/**
 * Executes a Prisma query with one automatic retry
 * when the connection closes or the socket resets.
 */
export async function withPrismaRetry<T>(
  fn: () => Promise<T>
): Promise<T> {
  try {
    return await fn();
  } catch (err: unknown) {
    const errorStr = String(err).toLowerCase();

    const isConnClosed =
      errorStr.includes('kind: closed') ||
      errorStr.includes('connection closed') ||
      errorStr.includes('closed') ||
      errorStr.includes('connection reset') ||
      errorStr.includes('broken pipe');

    if (!isConnClosed) {
      throw err;
    }

    console.warn(
      '[Prisma] Connection interruption detected. Attempting one reconnect...'
    );

    try {
      await prisma.$disconnect().catch(() => {});

      await prisma.$connect();

      console.log('[Prisma] Reconnected. Retrying database operation...');

      return await fn();
    } catch (retryErr) {
      console.error(
        '[Prisma] Database retry failed:',
        retryErr
      );

      throw retryErr;
    }
  }
}
