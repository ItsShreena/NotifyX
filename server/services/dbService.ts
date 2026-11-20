
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { prisma, isDatabaseConnected, withPrismaRetry } from '../db/prisma.ts';
import type { DeveloperAccount } from '../types/auth.ts';

// Cryptographic SHA-256 hash for API keys
export function hashApiKey(apiKey: string): string {
  return crypto.createHash('sha256').update(apiKey).digest('hex');
}

// In-memory fallback repository aligned with the Prisma schema
interface MemoryStore {
  users: Map<string, {
    id: string;
    name: string;
    email: string;
    passwordHash: string;
    createdAt: Date;
    updatedAt: Date;
  }>;
  applications: Map<string, {
    id: string;
    userId: string;
    name: string;
    description: string | null;
    apiKeyHash: string;
    apiKeyPreview: string;
    apiKeyStatus: string;
    lastActivityAt: Date | null;
    environment: string;
    rateLimitPerSec: number;
    webhookUrl: string | null;
    status: string;
    createdAt: Date;
    updatedAt: Date;
  }>;
  notifications: Map<string, {
    id: string;
    applicationId: string;
    recipientId: string;
    idempotencyKey: string | null;
    type: string;
    title: string;
    message: string;
    priority: string;
    status: string;
    attemptCount: number;
    lastError: string | null;
    retryHistory: Array<{
      attempt: number;
      maxAttempts?: number;
      timestamp: string;
      error?: string | null;
      delayMs?: number;
      status: string;
    }>;
    readAt: Date | null;
    actionUrl: string | null;
    metadata: Record<string, unknown> | null;
    aiProcessed: boolean;
    aiCategory: string | null;
    aiPriority: string | null;
    aiSummary: string | null;
    aiShouldGroup: boolean;
    aiProcessedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
  }>;
  deliveries: Map<string, {
    id: string;
    notificationId: string;
    channel: string;
    status: string;
    statusCode: number | null;
    attempts: number;
    maxAttempts: number;
    latencyMs: number | null;
    deliveredAt: Date | null;
    failedAt: Date | null;
    errorMessage: string | null;
    provider?: string | null;
    requestPayload: Record<string, unknown> | null;
    responseBody: string | null;
    createdAt: Date;
    updatedAt: Date;
  }>;
  preferences: Map<string, {
    id: string;
    userId: string;
    category: string;
    inAppEnabled: boolean;
    emailEnabled: boolean;
    pushEnabled: boolean;
    createdAt: Date;
    updatedAt: Date;
  }>;
}

const memoryStore: MemoryStore = {
  users: new Map(),
  applications: new Map(),
  notifications: new Map(),
  deliveries: new Map(),
  preferences: new Map(),
};

// Demo developer account
const SEED_USER_ID = 'dev_notifyx_demo_01';
const SEED_USER_EMAIL = 'developer@notifyx.dev';
const SEED_PASSWORD_HASH = bcrypt.hashSync('Password123!', 10);

memoryStore.users.set(SEED_USER_EMAIL, {
  id: SEED_USER_ID,
  name: 'Alex Morgan',
  email: SEED_USER_EMAIL,
  passwordHash: SEED_PASSWORD_HASH,
  createdAt: new Date('2026-09-15T08:00:00.000Z'),
  updatedAt: new Date('2026-10-02T22:00:00.000Z'),
});

// Demo applications
const SEED_APPS = [
  {
    id: 'app_shopeasy_retail',
    userId: SEED_USER_ID,
    name: 'ShopEasy',
    description: 'Direct-to-consumer store with real-time order tracking, checkout alerts, and delivery updates.',
    apiKey: 'nx_live_9281a0e8c741492b9f8481230',
    apiKeyPreview: 'nx_live_9281...8123',
    environment: 'production',
    rateLimitPerSec: 250,
    webhookUrl: 'https://api.shopeasy.store/webhooks/notifyx',
    status: 'active',
    apiKeyStatus: 'active',
    lastActivityAt: new Date('2026-10-02T23:42:00.000Z'),
  },
  {
    id: 'app_college_portal',
    userId: SEED_USER_ID,
    name: 'CollegePortal',
    description: 'University ERP student portal for semester grades, attendance alerts, and fee deadline notices.',
    apiKey: 'nx_live_2991e0a29481556ab00199241',
    apiKeyPreview: 'nx_live_2991...9241',
    environment: 'production',
    rateLimitPerSec: 150,
    webhookUrl: 'https://portal.university.edu/api/notify-listener',
    status: 'active',
    apiKeyStatus: 'active',
    lastActivityAt: new Date('2026-10-02T22:50:00.000Z'),
  },
  {
    id: 'app_taskflow_pm',
    userId: SEED_USER_ID,
    name: 'TaskFlow',
    description: 'Agile team collaboration workspace, sprints, code reviews, and mention notices.',
    apiKey: 'nx_test_5502fa012299889f011928499',
    apiKeyPreview: 'nx_test_5502...8499',
    environment: 'staging',
    rateLimitPerSec: 100,
    webhookUrl: 'https://staging-api.taskflow.dev/v1/hooks',
    status: 'active',
    apiKeyStatus: 'active',
    lastActivityAt: new Date('2026-10-02T21:10:00.000Z'),
  },
  {
    id: 'app_deploy_monitor',
    userId: SEED_USER_ID,
    name: 'DeployMonitor',
    description: 'Continuous integration and infrastructure deployment pipeline monitoring and pager alerts.',
    apiKey: 'nx_live_4110b8f41199771ea19920112',
    apiKeyPreview: 'nx_live_4110...0112',
    environment: 'production',
    rateLimitPerSec: 500,
    webhookUrl: 'https://hooks.deploymonitor.internal/events',
    status: 'active',
    apiKeyStatus: 'active',
    lastActivityAt: new Date('2026-10-02T23:35:10.000Z'),
  },
];

// Initialize memory applications for local development fallback
for (const app of SEED_APPS) {
  memoryStore.applications.set(app.id, {
    id: app.id,
    userId: app.userId,
    name: app.name,
    description: app.description,
    apiKeyHash: hashApiKey(app.apiKey),
    apiKeyPreview: app.apiKeyPreview,
    apiKeyStatus: app.apiKeyStatus,
    lastActivityAt: app.lastActivityAt,
    environment: app.environment,
    rateLimitPerSec: app.rateLimitPerSec,
    webhookUrl: app.webhookUrl,
    status: app.status,
    createdAt: new Date('2026-08-01T10:00:00.000Z'),
    updatedAt: new Date('2026-10-02T18:00:00.000Z'),
  });
}

/**
 * Ensures the demo user and demo applications exist in PostgreSQL.
 *
 * Important:
 * - Uses the actual user ID returned by PostgreSQL.
 * - Does not overwrite existing API key hashes.
 * - Does not reset rotated or revoked credentials.
 *
 * The seeded application IDs are reserved for the demo account.
 */
async function ensureDemoDataInDatabase() {
  const user = await withPrismaRetry(() =>
    prisma.user.upsert({
      where: { email: SEED_USER_EMAIL },
      update: {},
      create: {
        id: SEED_USER_ID,
        name: 'Alex Morgan',
        email: SEED_USER_EMAIL,
        passwordHash: SEED_PASSWORD_HASH,
      },
    })
  );

  for (const app of SEED_APPS) {
    await withPrismaRetry(() =>
      prisma.application.upsert({
        where: { id: app.id },
        update: {
          userId: user.id,
        },
        create: {
          id: app.id,
          userId: user.id,
          name: app.name,
          description: app.description,
          apiKeyHash: hashApiKey(app.apiKey),
          apiKeyPreview: app.apiKeyPreview,
          apiKeyStatus: app.apiKeyStatus,
          lastActivityAt: app.lastActivityAt,
          environment: app.environment,
          rateLimitPerSec: app.rateLimitPerSec,
          webhookUrl: app.webhookUrl,
          status: app.status,
        },
      })
    );
  }

  console.log('[dbService] Demo user and applications verified in PostgreSQL.');
  return user;
}

function isProduction(): boolean {
  return process.env.NODE_ENV === 'production';
}

function throwIfProductionFallback(message: string): void {
  if (isProduction()) {
    throw new Error(message);
  }
}

/**
 * Unified Database Service.
 *
 * PostgreSQL is authoritative when connected.
 * In-memory fallback is only used for local development when the database
 * is unavailable. Production writes must never silently succeed in memory.
 */
export const dbService = {
  // ============================================================
  // USER OPERATIONS
  // ============================================================

  async findUserByEmail(email: string): Promise<DeveloperAccount | null> {
    const normalized = email.toLowerCase().trim();
    const isConnected = await isDatabaseConnected();

    if (isConnected) {
      try {
        const user =
          normalized === SEED_USER_EMAIL
            ? await ensureDemoDataInDatabase()
            : await withPrismaRetry(() =>
                prisma.user.findUnique({
                  where: { email: normalized },
                })
              );

        if (!user) return null;

        return {
          ...user,
          createdAt: user.createdAt.toISOString(),
          updatedAt: user.updatedAt.toISOString(),
        };
      } catch (err) {
        console.error('[dbService] Database findUserByEmail failed:', err);
        throwIfProductionFallback('Database authentication failed.');
      }
    }

    throwIfProductionFallback('Database unavailable. Authentication cannot use memory fallback.');

    const mem = memoryStore.users.get(normalized);

    return mem
      ? {
          ...mem,
          createdAt: mem.createdAt.toISOString(),
          updatedAt: mem.updatedAt.toISOString(),
        }
      : null;
  },

  async findUserById(id: string): Promise<DeveloperAccount | null> {
    const isConnected = await isDatabaseConnected();

    if (isConnected) {
      try {
        const user = await withPrismaRetry(() =>
          prisma.user.findUnique({ where: { id } })
        );

        if (!user) return null;

        return {
          ...user,
          createdAt: user.createdAt.toISOString(),
          updatedAt: user.updatedAt.toISOString(),
        };
      } catch (err) {
        console.error('[dbService] Database findUserById failed:', err);
        throwIfProductionFallback('Database user lookup failed.');
      }
    }

    throwIfProductionFallback('Database unavailable. User lookup cannot use memory fallback.');

    for (const mem of memoryStore.users.values()) {
      if (mem.id === id) {
        return {
          ...mem,
          createdAt: mem.createdAt.toISOString(),
          updatedAt: mem.updatedAt.toISOString(),
        };
      }
    }

    return null;
  },

  async createUser(data: {
    name: string;
    email: string;
    passwordHash: string;
  }): Promise<DeveloperAccount> {
    const normalized = data.email.toLowerCase().trim();
    const isConnected = await isDatabaseConnected();

    if (isConnected) {
      try {
        const created = await withPrismaRetry(() =>
          prisma.user.create({
            data: {
              name: data.name.trim(),
              email: normalized,
              passwordHash: data.passwordHash,
            },
          })
        );

        memoryStore.users.set(normalized, {
          id: created.id,
          name: created.name,
          email: created.email,
          passwordHash: created.passwordHash,
          createdAt: created.createdAt,
          updatedAt: created.updatedAt,
        });

        return {
          ...created,
          createdAt: created.createdAt.toISOString(),
          updatedAt: created.updatedAt.toISOString(),
        };
      } catch (err) {
        console.error('[dbService] Prisma createUser failed:', err);
        throwIfProductionFallback('Database user creation failed.');
      }
    }

    throwIfProductionFallback('Database unavailable. Cannot create user in memory.');

    const id = `dev_${Math.random().toString(36).substring(2, 9)}_${Date.now().toString(36)}`;
    const now = new Date();

    const newUser = {
      id,
      name: data.name.trim(),
      email: normalized,
      passwordHash: data.passwordHash,
      createdAt: now,
      updatedAt: now,
    };

    memoryStore.users.set(normalized, newUser);

    return {
      ...newUser,
      createdAt: newUser.createdAt.toISOString(),
      updatedAt: newUser.updatedAt.toISOString(),
    };
  },

  // ============================================================
  // APPLICATION OPERATIONS
  // ============================================================

  async getApplicationsByUserId(userId: string) {
    const isConnected = await isDatabaseConnected();

    if (isConnected) {
      try {
        const apps = await withPrismaRetry(() =>
          prisma.application.findMany({
            where: { userId },
            include: {
              _count: {
                select: { notifications: true },
              },
              notifications: {
                orderBy: { createdAt: 'desc' },
                take: 1,
                select: { createdAt: true },
              },
            },
            orderBy: { createdAt: 'desc' },
          })
        );

        return apps.map((app) => ({
          id: app.id,
          userId: app.userId,
          name: app.name,
          description: app.description,
          apiKeyPreview: app.apiKeyPreview,
          apiKeyStatus: app.apiKeyStatus,
          lastActivityAt:
            app.lastActivityAt ||
            app.notifications[0]?.createdAt ||
            app.updatedAt,
          environment: app.environment,
          rateLimitPerSec: app.rateLimitPerSec,
          webhookUrl: app.webhookUrl,
          status: app.status,
          createdAt: app.createdAt,
          updatedAt: app.updatedAt,
          _count: app._count,
        }));
      } catch (err) {
        console.error('[dbService] Prisma getApplicationsByUserId failed:', err);
        throwIfProductionFallback('Database application lookup failed.');
      }
    }

    throwIfProductionFallback('Database unavailable. Applications cannot be loaded from memory.');

    return Array.from(memoryStore.applications.values())
      .filter((app) => app.userId === userId)
      .map((app) => {
        let count = 0;
        let lastNotifDate: Date | null = null;

        for (const notif of memoryStore.notifications.values()) {
          if (notif.applicationId === app.id) {
            count++;

            if (!lastNotifDate || notif.createdAt > lastNotifDate) {
              lastNotifDate = notif.createdAt;
            }
          }
        }

        return {
          ...app,
          apiKeyHash: undefined,
          lastActivityAt: app.lastActivityAt || lastNotifDate || app.updatedAt,
          _count: { notifications: count },
        };
      });
  },

  async getApplicationById(applicationId: string, userId: string) {
    const isConnected = await isDatabaseConnected();

    if (isConnected) {
      try {
        return await withPrismaRetry(() =>
          prisma.application.findFirst({
            where: { id: applicationId, userId },
          })
        );
      } catch (err) {
        console.error('[dbService] Prisma getApplicationById failed:', err);
        throwIfProductionFallback('Database application lookup failed.');
      }
    }

    throwIfProductionFallback('Database unavailable. Application lookup cannot use memory fallback.');

    const app = memoryStore.applications.get(applicationId);

    if (app && app.userId === userId) {
      return { ...app, apiKeyHash: undefined };
    }

    return null;
  },

  async findApplicationByApiKeyHash(apiKeyHash: string) {
    const isConnected = await isDatabaseConnected();

    if (isConnected) {
      try {
        const isDemoApiKey = SEED_APPS.some(
          (seed) => hashApiKey(seed.apiKey) === apiKeyHash
        );

        if (isDemoApiKey) {
          await ensureDemoDataInDatabase();
        }

        return await withPrismaRetry(() =>
          prisma.application.findUnique({
            where: { apiKeyHash },
          })
        );
      } catch (err) {
        console.error('[dbService] Database API key lookup failed:', err);
        throwIfProductionFallback('Database API key lookup failed.');
      }
    }

    throwIfProductionFallback('Database unavailable. API key authentication cannot use memory fallback.');

    for (const app of memoryStore.applications.values()) {
      if (app.apiKeyHash === apiKeyHash) {
        return { ...app };
      }
    }

    return null;
  },

  async touchApplicationActivity(applicationId: string) {
    const now = new Date();
    const isConnected = await isDatabaseConnected();

    if (isConnected) {
      try {
        await withPrismaRetry(() =>
          prisma.application.update({
            where: { id: applicationId },
            data: { lastActivityAt: now },
          })
        );

        return;
      } catch (err) {
        console.error('[dbService] Prisma touchApplicationActivity failed:', err);
        throwIfProductionFallback('Database application activity update failed.');
      }
    }

    throwIfProductionFallback('Database unavailable. Cannot update application activity in memory.');

    const app = memoryStore.applications.get(applicationId);

    if (app) {
      app.lastActivityAt = now;
      app.updatedAt = now;
    }
  },

  async createApplication(data: {
    userId: string;
    name: string;
    description?: string;
    environment?: string;
    rateLimitPerSec?: number;
    webhookUrl?: string;
  }) {
    const prefix =
      data.environment === 'staging' || data.environment === 'development'
        ? 'nx_test_'
        : 'nx_live_';

    const rawSecret = crypto.randomBytes(16).toString('hex');
    const rawApiKey = `${prefix}${rawSecret}`;
    const apiKeyHash = hashApiKey(rawApiKey);
    const apiKeyPreview = `${prefix}${rawSecret.slice(0, 4)}...${rawSecret.slice(-4)}`;

    const isConnected = await isDatabaseConnected();

    if (isConnected) {
      try {
        const created = await withPrismaRetry(() =>
          prisma.application.create({
            data: {
              userId: data.userId,
              name: data.name.trim(),
              description: data.description?.trim() || null,
              apiKeyHash,
              apiKeyPreview,
              apiKeyStatus: 'active',
              lastActivityAt: new Date(),
              environment: data.environment || 'production',
              rateLimitPerSec: data.rateLimitPerSec || 100,
              webhookUrl: data.webhookUrl?.trim() || null,
              status: 'active',
            },
          })
        );

        return { application: created, rawApiKey };
      } catch (err) {
        console.error('[dbService] Prisma application.create failed:', err);
        throwIfProductionFallback('Database application creation failed.');
      }
    }

    throwIfProductionFallback('Database unavailable. Cannot create application in memory.');

    const id = `app_${Math.random().toString(36).substring(2, 8)}_${Date.now().toString(36)}`;
    const now = new Date();

    const newApp = {
      id,
      userId: data.userId,
      name: data.name.trim(),
      description: data.description?.trim() || null,
      apiKeyHash,
      apiKeyPreview,
      apiKeyStatus: 'active',
      lastActivityAt: now,
      environment: data.environment || 'production',
      rateLimitPerSec: data.rateLimitPerSec || 100,
      webhookUrl: data.webhookUrl?.trim() || null,
      status: 'active',
      createdAt: now,
      updatedAt: now,
    };

    memoryStore.applications.set(id, newApp);

    return {
      application: { ...newApp, apiKeyHash: undefined },
      rawApiKey,
    };
  },

  async updateApplication(
    applicationId: string,
    userId: string,
    data: {
      name?: string;
      description?: string;
      environment?: string;
      rateLimitPerSec?: number;
      webhookUrl?: string;
      status?: string;
    }
  ) {
    const isConnected = await isDatabaseConnected();

    if (isConnected) {
      try {
        return await withPrismaRetry(() =>
          prisma.application.update({
            where: { id: applicationId, userId },
            data: {
              ...(data.name ? { name: data.name.trim() } : {}),
              ...(data.description !== undefined ? { description: data.description } : {}),
              ...(data.environment ? { environment: data.environment } : {}),
              ...(data.rateLimitPerSec ? { rateLimitPerSec: Number(data.rateLimitPerSec) } : {}),
              ...(data.webhookUrl !== undefined ? { webhookUrl: data.webhookUrl } : {}),
              ...(data.status ? { status: data.status } : {}),
            },
          })
        );
      } catch (err) {
        console.error('[dbService] Prisma updateApplication failed:', err);
        throwIfProductionFallback('Database application update failed.');
      }
    }

    throwIfProductionFallback('Database unavailable. Cannot update application in memory.');

    const app = memoryStore.applications.get(applicationId);

    if (!app || app.userId !== userId) {
      throw new Error('Application not found or unauthorized');
    }

    if (data.name) app.name = data.name.trim();
    if (data.description !== undefined) app.description = data.description;
    if (data.environment) app.environment = data.environment;
    if (data.rateLimitPerSec) app.rateLimitPerSec = Number(data.rateLimitPerSec);
    if (data.webhookUrl !== undefined) app.webhookUrl = data.webhookUrl;
    if (data.status) app.status = data.status;

    app.updatedAt = new Date();

    return { ...app, apiKeyHash: undefined };
  },

  async toggleApplicationStatus(
    applicationId: string,
    userId: string,
    status: 'active' | 'disabled' | 'paused'
  ) {
    const isConnected = await isDatabaseConnected();

    if (isConnected) {
      try {
        return await withPrismaRetry(() =>
          prisma.application.update({
            where: { id: applicationId, userId },
            data: { status },
          })
        );
      } catch (err) {
        console.error('[dbService] Prisma toggleApplicationStatus failed:', err);
        throwIfProductionFallback('Database application status update failed.');
      }
    }

    throwIfProductionFallback('Database unavailable. Cannot update application status in memory.');

    const app = memoryStore.applications.get(applicationId);

    if (!app || app.userId !== userId) {
      throw new Error('Application not found or unauthorized');
    }

    app.status = status;
    app.updatedAt = new Date();

    return { ...app, apiKeyHash: undefined };
  },

  async generateApiKey(applicationId: string, userId: string) {
    return this.rollApiKey(applicationId, userId);
  },

  async rollApiKey(applicationId: string, userId: string) {
    const isConnected = await isDatabaseConnected();
    const appRecord = await this.getApplicationById(applicationId, userId);

    if (!appRecord) {
      throw new Error('Application not found or unauthorized');
    }

    const prefix =
      appRecord.environment === 'staging' || appRecord.environment === 'development'
        ? 'nx_test_'
        : 'nx_live_';

    const rawSecret = crypto.randomBytes(16).toString('hex');
    const rawApiKey = `${prefix}${rawSecret}`;
    const apiKeyHash = hashApiKey(rawApiKey);
    const apiKeyPreview = `${prefix}${rawSecret.slice(0, 4)}...${rawSecret.slice(-4)}`;

    if (isConnected) {
      try {
        const updated = await withPrismaRetry(() =>
          prisma.application.update({
            where: { id: applicationId, userId },
            data: {
              apiKeyHash,
              apiKeyPreview,
              apiKeyStatus: 'active',
              updatedAt: new Date(),
            },
          })
        );

        return { application: updated, rawApiKey };
      } catch (err) {
        console.error('[dbService] Prisma rollApiKey failed:', err);
        throwIfProductionFallback('Database API key rotation failed.');
      }
    }

    throwIfProductionFallback('Database unavailable. Cannot rotate API key in memory.');

    const app = memoryStore.applications.get(applicationId);

    if (!app || app.userId !== userId) {
      throw new Error('Application not found or unauthorized');
    }

    app.apiKeyHash = apiKeyHash;
    app.apiKeyPreview = apiKeyPreview;
    app.apiKeyStatus = 'active';
    app.updatedAt = new Date();

    return { application: { ...app, apiKeyHash: undefined }, rawApiKey };
  },

  async revokeApiKey(applicationId: string, userId: string) {
    const isConnected = await isDatabaseConnected();

    if (isConnected) {
      try {
        return await withPrismaRetry(() =>
          prisma.application.update({
            where: { id: applicationId, userId },
            data: {
              apiKeyStatus: 'revoked',
              updatedAt: new Date(),
            },
          })
        );
      } catch (err) {
        console.error('[dbService] Prisma revokeApiKey failed:', err);
        throwIfProductionFallback('Database API key revocation failed.');
      }
    }

    throwIfProductionFallback('Database unavailable. Cannot revoke API key in memory.');

    const app = memoryStore.applications.get(applicationId);

    if (!app || app.userId !== userId) {
      throw new Error('Application not found or unauthorized');
    }

    app.apiKeyStatus = 'revoked';
    app.updatedAt = new Date();

    return { ...app, apiKeyHash: undefined };
  },

  async deleteApplication(applicationId: string, userId: string) {
    const isConnected = await isDatabaseConnected();

    if (isConnected) {
      try {
        return await prisma.application.delete({
          where: { id: applicationId, userId },
        });
      } catch (err) {
        console.error('[dbService] Prisma deleteApplication failed:', err);
        throwIfProductionFallback('Database application deletion failed.');
      }
    }

    throwIfProductionFallback('Database unavailable. Cannot delete application from memory.');

    const app = memoryStore.applications.get(applicationId);

    if (!app || app.userId !== userId) {
      throw new Error('Application not found or unauthorized');
    }

    memoryStore.applications.delete(applicationId);

    for (const [notifId, notif] of memoryStore.notifications.entries()) {
      if (notif.applicationId === applicationId) {
        memoryStore.notifications.delete(notifId);

        for (const [delId, del] of memoryStore.deliveries.entries()) {
          if (del.notificationId === notifId) {
            memoryStore.deliveries.delete(delId);
          }
        }
      }
    }

    return true;
  },

  // ============================================================
  // NOTIFICATION OPERATIONS
  // ============================================================

  async getNotifications(options: {
    userId: string;
    applicationId?: string;
    recipientId?: string;
    status?: string;
    startDate?: Date;
  }) {
    const isConnected = await isDatabaseConnected();

    if (isConnected) {
      try {
        return await withPrismaRetry(() =>
          prisma.notification.findMany({
            where: {
              application: {
                userId: options.userId,
                ...(options.applicationId && options.applicationId !== 'all'
                  ? { id: options.applicationId }
                  : {}),
              },
              ...(options.recipientId ? { recipientId: options.recipientId } : {}),
              ...(options.status && options.status !== 'all'
                ? { status: options.status }
                : {}),
              ...(options.startDate
                ? { createdAt: { gte: options.startDate } }
                : {}),
            },
            include: {
              application: {
                select: { id: true, name: true, environment: true },
              },
              deliveries: true,
            },
            orderBy: { createdAt: 'desc' },
          })
        );
      } catch (err) {
        console.error('[dbService] Prisma getNotifications failed:', err);
        throwIfProductionFallback('Database notification lookup failed.');
      }
    }

    throwIfProductionFallback('Database unavailable. Notifications cannot be loaded from memory.');

    const userApps = Array.from(memoryStore.applications.values())
      .filter((app) => app.userId === options.userId);

    const userAppIds = new Set(userApps.map((app) => app.id));

    let notifications = Array.from(memoryStore.notifications.values())
      .filter((notif) => userAppIds.has(notif.applicationId));

    if (options.applicationId && options.applicationId !== 'all') {
      notifications = notifications.filter(
        (notif) => notif.applicationId === options.applicationId
      );
    }

    if (options.recipientId) {
      notifications = notifications.filter(
        (notif) => notif.recipientId === options.recipientId
      );
    }

    if (options.status && options.status !== 'all') {
      notifications = notifications.filter(
        (notif) => notif.status === options.status
      );
    }

    if (options.startDate) {
      notifications = notifications.filter(
        (notif) => notif.createdAt >= options.startDate!
      );
    }

    return notifications.map((notif) => {
      const app = memoryStore.applications.get(notif.applicationId);
      const deliveries = Array.from(memoryStore.deliveries.values())
        .filter((delivery) => delivery.notificationId === notif.id);

      return {
        ...notif,
        application: {
          id: app?.id,
          name: app?.name,
          environment: app?.environment,
        },
        deliveries,
      };
    });
  },

  async createNotification(data: {
    applicationId: string;
    recipientId: string;
    type: string;
    title: string;
    message: string;
    priority?: string;
    channel?: string;
    actionUrl?: string;
    metadata?: Record<string, unknown>;
    initialStatus?: 'pending' | 'delivered';
    idempotencyKey?: string;
  }) {
    const channel = data.channel || 'in_app';
    const status = data.initialStatus || 'pending';
    const isConnected = await isDatabaseConnected();

    // Update application activity before creating the notification.
    await this.touchApplicationActivity(data.applicationId);

    if (isConnected) {
      try {
        return await withPrismaRetry(() =>
          prisma.notification.create({
            data: {
              applicationId: data.applicationId,
              recipientId: data.recipientId,
              idempotencyKey: data.idempotencyKey || undefined,
              type: data.type,
              title: data.title,
              message: data.message,
              priority: data.priority || 'normal',
              status,
              attemptCount: 0,
              lastError: null,
              retryHistory: [],
              actionUrl: data.actionUrl,
              metadata: (data.metadata as any) ?? undefined,
              deliveries: {
                create: {
                  channel,
                  status,
                  statusCode: status === 'delivered' ? 200 : 0,
                  attempts: status === 'delivered' ? 1 : 0,
                  latencyMs:
                    status === 'delivered'
                      ? Math.floor(Math.random() * 60) + 20
                      : 0,
                  deliveredAt: status === 'delivered' ? new Date() : null,
                  requestPayload: (data.metadata as any) ?? undefined,
                  responseBody:
                    status === 'delivered'
                      ? '{"delivered":true,"provider":"NotifyX-Prisma"}'
                      : undefined,
                },
              },
            },
            include: {
              application: true,
              deliveries: true,
            },
          })
        );
      } catch (err) {
        console.error('[dbService] Prisma notification.create failed:', err);
        throwIfProductionFallback('Database notification creation failed.');
      }
    }

    throwIfProductionFallback('Database unavailable. Cannot persist notification in memory.');

    const notifId = `notif_${Math.random().toString(36).substring(2, 9)}`;
    const now = new Date();

    const newNotif = {
      id: notifId,
      applicationId: data.applicationId,
      recipientId: data.recipientId,
      idempotencyKey: data.idempotencyKey || null,
      type: data.type,
      title: data.title,
      message: data.message,
      priority: data.priority || 'normal',
      status,
      attemptCount: 0,
      lastError: null,
      retryHistory: [],
      readAt: null,
      actionUrl: data.actionUrl || null,
      metadata: data.metadata || null,
      aiProcessed: false,
      aiCategory: null,
      aiPriority: null,
      aiSummary: null,
      aiShouldGroup: false,
      aiProcessedAt: null,
      createdAt: now,
      updatedAt: now,
    };

    memoryStore.notifications.set(notifId, newNotif);

    const deliveryId = `del_${Math.random().toString(36).substring(2, 9)}`;

    const newDelivery = {
      id: deliveryId,
      notificationId: notifId,
      channel,
      status,
      statusCode: status === 'delivered' ? 200 : 0,
      attempts: status === 'delivered' ? 1 : 0,
      maxAttempts: 3,
      latencyMs: status === 'delivered' ? Math.floor(Math.random() * 60) + 20 : 0,
      deliveredAt: status === 'delivered' ? now : null,
      failedAt: null,
      errorMessage: null,
      requestPayload: data.metadata || null,
      responseBody:
        status === 'delivered'
          ? '{"delivered":true,"provider":"NotifyX-Prisma"}'
          : null,
      createdAt: now,
      updatedAt: now,
    };

    memoryStore.deliveries.set(deliveryId, newDelivery);

    return {
      ...newNotif,
      application: memoryStore.applications.get(data.applicationId),
      deliveries: [newDelivery],
    };
  },

  async findNotificationByIdempotencyKey(
    applicationId: string,
    idempotencyKey: string
  ) {
    const isConnected = await isDatabaseConnected();

    if (isConnected) {
      return await withPrismaRetry(() =>
        prisma.notification.findUnique({
          where: {
            applicationId_idempotencyKey: {
              applicationId,
              idempotencyKey,
            },
          },
          include: {
            application: true,
            deliveries: true,
          },
        })
      );
    }

    throwIfProductionFallback('Database unavailable. Idempotency lookup cannot use memory fallback.');

    for (const notif of memoryStore.notifications.values()) {
      if (
        notif.applicationId === applicationId &&
        notif.idempotencyKey === idempotencyKey
      ) {
        const app = memoryStore.applications.get(applicationId);
        const deliveries = Array.from(memoryStore.deliveries.values())
          .filter((delivery) => delivery.notificationId === notif.id);

        return {
          ...notif,
          application: app,
          deliveries,
        };
      }
    }

    return null;
  },

  async recordNotificationAttempt(
    notificationId: string,
    details: {
      attempt: number;
      maxAttempts: number;
      error?: string;
      delayMs?: number;
      status: 'retrying' | 'delivered' | 'failed' | 'skipped';
    }
  ) {
    const isConnected = await isDatabaseConnected();
    const now = new Date();

    const entry = {
      attempt: details.attempt,
      maxAttempts: details.maxAttempts,
      timestamp: now.toISOString(),
      error: details.error || null,
      delayMs: details.delayMs || 0,
      status: details.status,
    };

    if (isConnected) {
      try {
        const existing = await withPrismaRetry(() =>
          prisma.notification.findUnique({
            where: { id: notificationId },
            select: { retryHistory: true },
          })
        );

        if (!existing) {
          throw new Error(`Notification ${notificationId} does not exist in PostgreSQL.`);
        }

        const history = Array.isArray(existing.retryHistory)
          ? [...existing.retryHistory, entry]
          : [entry];

        await withPrismaRetry(() =>
          prisma.notification.update({
            where: { id: notificationId },
            data: {
              status: details.status,
              attemptCount: details.attempt,
              lastError: details.error || null,
              retryHistory: history as any,
              updatedAt: now,
            },
          })
        );

        return;
      } catch (err) {
        console.error('[dbService] Prisma recordNotificationAttempt failed:', err);
        throwIfProductionFallback('Database notification attempt update failed.');
      }
    }

    throwIfProductionFallback('Database unavailable. Cannot record notification attempt in memory.');

    const notif = memoryStore.notifications.get(notificationId);

    if (notif) {
      notif.status = details.status;
      notif.attemptCount = details.attempt;
      notif.lastError = details.error || null;
      notif.retryHistory = [...(notif.retryHistory || []), entry];
      notif.updatedAt = now;
    }
  },

  async updateNotificationStatus(id: string, status: string, error?: string) {
    const isConnected = await isDatabaseConnected();
    const now = new Date();

    if (isConnected) {
      try {
        await withPrismaRetry(() =>
          prisma.notification.update({
            where: { id },
            data: {
              status,
              ...(error !== undefined ? { lastError: error } : {}),
              updatedAt: now,
            },
          })
        );

        return;
      } catch (err) {
        console.error('[dbService] Prisma updateNotificationStatus failed:', err);
        throwIfProductionFallback('Database notification status update failed.');
      }
    }

    throwIfProductionFallback('Database unavailable. Cannot update notification status in memory.');

    const notif = memoryStore.notifications.get(id);

    if (notif) {
      notif.status = status;
      if (error !== undefined) notif.lastError = error;
      notif.updatedAt = now;
    }
  },

  async getPendingNotifications(limit = 100) {
    const isConnected = await isDatabaseConnected();

    if (isConnected) {
      try {
        return await withPrismaRetry(() =>
          prisma.notification.findMany({
            where: {
              status: { in: ['pending', 'retrying'] },
            },
            include: {
              application: true,
              deliveries: true,
            },
            orderBy: { createdAt: 'asc' },
            take: limit,
          })
        );
      } catch (err) {
        console.error('[dbService] Prisma getPendingNotifications failed:', err);
        throwIfProductionFallback('Database pending notification lookup failed.');
      }
    }

    throwIfProductionFallback('Database unavailable. Pending notifications cannot be loaded from memory.');

    return Array.from(memoryStore.notifications.values())
      .filter((notif) => notif.status === 'pending' || notif.status === 'retrying')
      .slice(0, limit)
      .map((notif) => ({
        ...notif,
        application: memoryStore.applications.get(notif.applicationId) || null,
        deliveries: Array.from(memoryStore.deliveries.values())
          .filter((delivery) => delivery.notificationId === notif.id),
      }));
  },

  async getNotificationById(id: string, userId?: string) {
    const isConnected = await isDatabaseConnected();

    if (isConnected) {
      try {
        const dbNotif = await withPrismaRetry(() =>
          prisma.notification.findUnique({
            where: { id },
            include: {
              application: true,
              deliveries: true,
            },
          })
        );

        if (!dbNotif) return null;

        if (userId && dbNotif.application?.userId !== userId) {
          return null;
        }

        return dbNotif;
      } catch (err) {
        console.error('[dbService] Prisma getNotificationById failed:', err);
        throwIfProductionFallback('Database notification lookup failed.');
      }
    }

    throwIfProductionFallback('Database unavailable. Notification lookup cannot use memory fallback.');

    const notif = memoryStore.notifications.get(id);
    if (!notif) return null;

    const app = memoryStore.applications.get(notif.applicationId);

    if (userId && (!app || app.userId !== userId)) {
      return null;
    }

    const deliveries = Array.from(memoryStore.deliveries.values())
      .filter((delivery) => delivery.notificationId === id);

    return {
      ...notif,
      application: app,
      deliveries,
    };
  },

  async getDeliveriesByNotificationId(notificationId: string) {
    const isConnected = await isDatabaseConnected();

    if (isConnected) {
      return await withPrismaRetry(() =>
        prisma.notificationDelivery.findMany({
          where: { notificationId },
        })
      );
    }

    throwIfProductionFallback('Database unavailable. Delivery lookup cannot use memory fallback.');

    return Array.from(memoryStore.deliveries.values())
      .filter((delivery) => delivery.notificationId === notificationId);
  },

  async updateNotificationDeliveryStatus(
    notificationId: string,
    status: 'delivered' | 'failed' | 'skipped',
    details?: {
      channel?: string;
      attempts?: number;
      latencyMs?: number;
      error?: string;
      statusCode?: number;
      responseBody?: string;
      provider?: string;
    }
  ) {
    if (details?.channel) {
      return this.upsertChannelDelivery(notificationId, details.channel, {
        status,
        statusCode: details.statusCode,
        attempts: details.attempts,
        latencyMs: details.latencyMs,
        errorMessage: details.error,
        responseBody: details.responseBody,
        provider: details.provider,
      });
    }

    const isConnected = await isDatabaseConnected();
    const now = new Date();

    if (isConnected) {
      try {
        await withPrismaRetry(() =>
          prisma.notification.update({
            where: { id: notificationId },
            data: { status, updatedAt: now },
          })
        );

        const delivery = await withPrismaRetry(() =>
          prisma.notificationDelivery.findFirst({
            where: { notificationId },
            orderBy: { createdAt: 'desc' },
          })
        );

        if (delivery) {
          await withPrismaRetry(() =>
            prisma.notificationDelivery.update({
              where: { id: delivery.id },
              data: {
                status,
                statusCode: details?.statusCode ?? (status === 'delivered' ? 200 : 500),
                attempts: details?.attempts ?? (delivery.attempts + 1),
                latencyMs: details?.latencyMs ?? 50,
                deliveredAt: status === 'delivered' ? now : null,
                failedAt: status === 'failed' || status === 'skipped' ? now : null,
                errorMessage: details?.error || null,
                responseBody:
                  details?.responseBody ||
                  (status === 'delivered' ? '{"delivered":true}' : null),
                updatedAt: now,
              },
            })
          );
        }

        return;
      } catch (err) {
        console.error('[dbService] Prisma recordDeliveryAttempt failed:', err);
        throwIfProductionFallback('Database delivery status update failed.');
      }
    }

    throwIfProductionFallback('Database unavailable. Cannot update delivery status in memory.');

    const notif = memoryStore.notifications.get(notificationId);

    if (notif) {
      notif.status = status;
      notif.updatedAt = now;
    }

    for (const delivery of memoryStore.deliveries.values()) {
      if (delivery.notificationId === notificationId) {
        delivery.status = status;
        delivery.statusCode = details?.statusCode ?? (status === 'delivered' ? 200 : 500);
        delivery.attempts = details?.attempts ?? (delivery.attempts + 1);
        delivery.latencyMs = details?.latencyMs ?? 50;
        delivery.deliveredAt = status === 'delivered' ? now : null;
        delivery.failedAt = status === 'failed' || status === 'skipped' ? now : null;
        delivery.errorMessage = details?.error || null;
        delivery.responseBody =
          details?.responseBody ||
          (status === 'delivered' ? '{"delivered":true}' : null);
        delivery.updatedAt = now;
      }
    }
  },

  /**
   * Upserts one delivery record per notification and channel.
   */
  async upsertChannelDelivery(
    notificationId: string,
    channel: string,
    data: {
      status: 'pending' | 'processing' | 'delivered' | 'failed' | 'skipped';
      statusCode?: number;
      attempts?: number;
      maxAttempts?: number;
      latencyMs?: number;
      deliveredAt?: Date | null;
      failedAt?: Date | null;
      errorMessage?: string | null;
      provider?: string | null;
      requestPayload?: Record<string, unknown> | null;
      responseBody?: string | null;
    }
  ) {
    const isConnected = await isDatabaseConnected();
    const now = new Date();
    const normalizedChannel = channel.toLowerCase();

    if (isConnected) {
      try {
        if (data.status === 'delivered') {
          await withPrismaRetry(() =>
            prisma.notification.update({
              where: { id: notificationId },
              data: { status: 'delivered', updatedAt: now },
            })
          );
        }

        const existing = await withPrismaRetry(() =>
          prisma.notificationDelivery.findFirst({
            where: {
              notificationId,
              channel: normalizedChannel,
            },
          })
        );

        if (existing) {
          return await withPrismaRetry(() =>
            prisma.notificationDelivery.update({
              where: { id: existing.id },
              data: {
                status: data.status,
                statusCode: data.statusCode ?? existing.statusCode,
                attempts:
                  data.attempts !== undefined
                    ? data.attempts
                    : existing.attempts + 1,
                maxAttempts: data.maxAttempts ?? existing.maxAttempts,
                latencyMs: data.latencyMs ?? existing.latencyMs,
                deliveredAt:
                  data.deliveredAt !== undefined
                    ? data.deliveredAt
                    : data.status === 'delivered'
                      ? now
                      : existing.deliveredAt,
                failedAt:
                  data.failedAt !== undefined
                    ? data.failedAt
                    : data.status === 'failed'
                      ? now
                      : existing.failedAt,
                errorMessage:
                  data.errorMessage !== undefined
                    ? data.errorMessage
                    : existing.errorMessage,
                provider:
                  data.provider !== undefined
                    ? data.provider
                    : existing.provider,
                requestPayload:
                  data.requestPayload !== undefined
                    ? (data.requestPayload as any)
                    : existing.requestPayload,
                responseBody:
                  data.responseBody !== undefined
                    ? data.responseBody
                    : existing.responseBody,
                updatedAt: now,
              },
            })
          );
        }

        return await withPrismaRetry(() =>
          prisma.notificationDelivery.create({
            data: {
              notificationId,
              channel: normalizedChannel,
              status: data.status,
              statusCode:
                data.statusCode ??
                (data.status === 'delivered'
                  ? 200
                  : data.status === 'skipped'
                    ? 403
                    : 500),
              attempts:
                data.attempts ??
                (data.status === 'delivered' ? 1 : 0),
              maxAttempts: data.maxAttempts ?? 3,
              latencyMs: data.latencyMs ?? 50,
              deliveredAt: data.deliveredAt !== undefined
                ? data.deliveredAt
                : data.status === 'delivered'
                  ? now
                  : null,
              failedAt: data.failedAt !== undefined
                ? data.failedAt
                : data.status === 'failed'
                  ? now
                  : null,
              errorMessage: data.errorMessage || null,
              provider: data.provider || null,
              requestPayload: (data.requestPayload as any) || undefined,
              responseBody:
                data.responseBody ||
                (data.status === 'delivered' ? '{"delivered":true}' : null),
            },
          })
        );
      } catch (err) {
        console.error('[dbService] Prisma notificationDelivery write failed:', err);
        throwIfProductionFallback('Database delivery persistence failed.');
      }
    }

    throwIfProductionFallback('Database unavailable. Cannot persist delivery in memory.');

    if (data.status === 'delivered') {
      const notif = memoryStore.notifications.get(notificationId);

      if (notif) {
        notif.status = 'delivered';
        notif.updatedAt = now;
      }
    }

    for (const delivery of memoryStore.deliveries.values()) {
      if (
        delivery.notificationId === notificationId &&
        delivery.channel.toLowerCase() === normalizedChannel
      ) {
        delivery.status = data.status;

        if (data.statusCode !== undefined) delivery.statusCode = data.statusCode;

        if (data.attempts !== undefined) {
          delivery.attempts = data.attempts;
        } else if (data.status === 'delivered' || data.status === 'failed') {
          delivery.attempts += 1;
        }

        if (data.maxAttempts !== undefined) {
          delivery.maxAttempts = data.maxAttempts;
        }

        if (data.latencyMs !== undefined) delivery.latencyMs = data.latencyMs;

        if (data.deliveredAt !== undefined) {
          delivery.deliveredAt = data.deliveredAt;
        } else if (data.status === 'delivered') {
          delivery.deliveredAt = now;
        }

        if (data.failedAt !== undefined) {
          delivery.failedAt = data.failedAt;
        } else if (data.status === 'failed') {
          delivery.failedAt = now;
        }

        if (data.errorMessage !== undefined) {
          delivery.errorMessage = data.errorMessage;
        }

        if (data.provider !== undefined) delivery.provider = data.provider;

        if (data.requestPayload !== undefined) {
          delivery.requestPayload = data.requestPayload;
        }

        if (data.responseBody !== undefined) {
          delivery.responseBody = data.responseBody;
        }

        delivery.updatedAt = now;
        return delivery;
      }
    }

    const deliveryId = `del_${Math.random().toString(36).substring(2, 9)}`;

    const newDelivery = {
      id: deliveryId,
      notificationId,
      channel: normalizedChannel,
      status: data.status,
      statusCode:
        data.statusCode ??
        (data.status === 'delivered'
          ? 200
          : data.status === 'skipped'
            ? 403
            : 500),
      attempts: data.attempts ?? (data.status === 'delivered' ? 1 : 0),
      maxAttempts: data.maxAttempts ?? 3,
      latencyMs: data.latencyMs ?? 50,
      deliveredAt:
        data.deliveredAt !== undefined
          ? data.deliveredAt
          : data.status === 'delivered'
            ? now
            : null,
      failedAt:
        data.failedAt !== undefined
          ? data.failedAt
          : data.status === 'failed'
            ? now
            : null,
      errorMessage: data.errorMessage || null,
      provider: data.provider || null,
      requestPayload: data.requestPayload || null,
      responseBody:
        data.responseBody ||
        (data.status === 'delivered' ? '{"delivered":true}' : null),
      createdAt: now,
      updatedAt: now,
    };

    memoryStore.deliveries.set(deliveryId, newDelivery);
    return newDelivery;
  },

  // ============================================================
  // ANALYTICS
  // ============================================================

  async getChannelDeliveryStats(userId: string) {
    const apps = await this.getApplicationsByUserId(userId);
    const appIds = new Set(apps.map((app) => app.id));
    const isConnected = await isDatabaseConnected();

    if (isConnected) {
      const notifications = await withPrismaRetry(() =>
        prisma.notification.findMany({
          where: { applicationId: { in: Array.from(appIds) } },
          include: { deliveries: true },
        })
      );

      return this.computeChannelStats(notifications);
    }

    throwIfProductionFallback('Database unavailable. Channel statistics cannot use memory fallback.');

    const userNotifs = Array.from(memoryStore.notifications.values())
      .filter((notif) => appIds.has(notif.applicationId));

    const mapped = userNotifs.map((notif) => ({
      ...notif,
      deliveries: Array.from(memoryStore.deliveries.values())
        .filter((delivery) => delivery.notificationId === notif.id),
    }));

    return this.computeChannelStats(mapped);
  },

  computeChannelStats(notifications: any[]) {
    const inApp = { delivered: 0, failed: 0, skipped: 0, pending: 0 };
    const email = { delivered: 0, failed: 0, skipped: 0, pending: 0 };
    const push = { delivered: 0, failed: 0, skipped: 0, pending: 0 };

    for (const notif of notifications) {
      const deliveries = notif.deliveries || [];

      for (const delivery of deliveries) {
        const channel = (delivery.channel || '').toLowerCase();
        const status = (delivery.status || '').toLowerCase();

        let target:
          | { delivered: number; failed: number; skipped: number; pending: number }
          | null = null;

        if (channel === 'in_app') target = inApp;
        else if (channel === 'email') target = email;
        else if (channel === 'push') target = push;

        if (target) {
          if (status === 'delivered') target.delivered++;
          else if (status === 'failed') target.failed++;
          else if (status === 'skipped') target.skipped++;
          else target.pending++;
        }
      }
    }

    return {
      totalNotifications: notifications.length,
      inApp,
      email,
      push,
    };
  },

  async updateNotificationAiMetadata(
    id: string,
    aiData: {
      aiCategory: string;
      aiPriority: string;
      aiSummary?: string | null;
      aiShouldGroup?: boolean;
      finalPriority?: string;
      finalType?: string;
    }
  ) {
    const isConnected = await isDatabaseConnected();
    const now = new Date();

    if (isConnected) {
      try {
        return await withPrismaRetry(() =>
          prisma.notification.update({
            where: { id },
            data: {
              aiProcessed: true,
              aiCategory: aiData.aiCategory,
              aiPriority: aiData.aiPriority,
              aiSummary: aiData.aiSummary || null,
              aiShouldGroup: Boolean(aiData.aiShouldGroup),
              aiProcessedAt: now,
              ...(aiData.finalPriority
                ? { priority: aiData.finalPriority }
                : {}),
              ...(aiData.finalType ? { type: aiData.finalType } : {}),
            },
            include: {
              application: true,
              deliveries: true,
            },
          })
        );
      } catch (err) {
        console.error('[dbService] Prisma updateNotificationAiMetadata failed:', err);
        throwIfProductionFallback('Database AI metadata update failed.');
      }
    }

    throwIfProductionFallback('Database unavailable. Cannot update AI metadata in memory.');

    const notif = memoryStore.notifications.get(id);

    if (notif) {
      notif.aiProcessed = true;
      notif.aiCategory = aiData.aiCategory;
      notif.aiPriority = aiData.aiPriority;
      notif.aiSummary = aiData.aiSummary || null;
      notif.aiShouldGroup = Boolean(aiData.aiShouldGroup);
      notif.aiProcessedAt = now;

      if (aiData.finalPriority) notif.priority = aiData.finalPriority;
      if (aiData.finalType) notif.type = aiData.finalType;

      notif.updatedAt = now;
    }

    return notif;
  },

  async getAiAnalytics(userId: string) {
    const apps = await this.getApplicationsByUserId(userId);
    const appIds = new Set(apps.map((app) => app.id));
    const isConnected = await isDatabaseConnected();

    if (isConnected) {
      const notifications = await withPrismaRetry(() =>
        prisma.notification.findMany({
          where: { applicationId: { in: Array.from(appIds) } },
        })
      );

      return this.computeAiStats(notifications);
    }

    throwIfProductionFallback('Database unavailable. AI analytics cannot use memory fallback.');

    const userNotifs = Array.from(memoryStore.notifications.values())
      .filter((notif) => appIds.has(notif.applicationId));

    return this.computeAiStats(userNotifs);
  },

  computeAiStats(notifications: any[]) {
    let analyzed = 0;
    let failures = 0;
    let highPriority = 0;
    let criticalPriority = 0;
    let grouped = 0;
    let summarized = 0;

    for (const notif of notifications) {
      if (notif.aiProcessed) analyzed++;

      if (
        notif.metadata?.aiFallback ||
        (notif.aiCategory === 'SYSTEM' && notif.metadata?.fallback)
      ) {
        failures++;
      }

      if (notif.priority === 'high' || notif.aiPriority === 'high') {
        highPriority++;
      }

      if (notif.priority === 'critical' || notif.aiPriority === 'critical') {
        criticalPriority++;
      }

      if (notif.aiShouldGroup) grouped++;
      if (notif.aiSummary) summarized++;
    }

    return {
      analyzed,
      failures,
      highPriority,
      criticalPriority,
      grouped,
      summarized,
      total: notifications.length,
    };
  },

  // ============================================================
  // READ / UNREAD OPERATIONS
  // ============================================================

  async markNotificationRead(id: string, userId?: string) {
    const isConnected = await isDatabaseConnected();
    const now = new Date();

    if (isConnected) {
      if (userId) {
        const existing = await withPrismaRetry(() =>
          prisma.notification.findFirst({
            where: { id, application: { userId } },
          })
        );

        if (!existing) return null;
      }

      return await withPrismaRetry(() =>
        prisma.notification.update({
          where: { id },
          data: { status: 'read', readAt: now },
        })
      );
    }

    throwIfProductionFallback('Database unavailable. Cannot mark notification read in memory.');

    const notif = memoryStore.notifications.get(id);

    if (notif) {
      if (userId) {
        const app = memoryStore.applications.get(notif.applicationId);
        if (!app || app.userId !== userId) return null;
      }

      notif.status = 'read';
      notif.readAt = now;
      notif.updatedAt = now;
    }

    return notif;
  },

  async getNotificationByIdForApp(id: string, applicationId: string) {
    const isConnected = await isDatabaseConnected();

    if (isConnected) {
      return await withPrismaRetry(() =>
        prisma.notification.findFirst({
          where: { id, applicationId },
        })
      );
    }

    throwIfProductionFallback('Database unavailable. Notification lookup cannot use memory fallback.');

    const notif = memoryStore.notifications.get(id);

    if (notif && notif.applicationId === applicationId) {
      return notif;
    }

    return null;
  },

  async getNotificationsForApp(
    applicationId: string,
    filter?: {
      recipientId?: string;
      status?: string;
      type?: string;
      priority?: string;
      limit?: number;
      offset?: number;
    }
  ) {
    const isConnected = await isDatabaseConnected();
    const limit = Math.min(Math.max(Number(filter?.limit) || 20, 1), 100);
    const offset = Math.max(Number(filter?.offset) || 0, 0);

    if (isConnected) {
      const whereClause = {
        applicationId,
        ...(filter?.recipientId ? { recipientId: filter.recipientId } : {}),
        ...(filter?.status && filter.status !== 'all'
          ? { status: filter.status }
          : {}),
        ...(filter?.type && filter.type !== 'all'
          ? { type: filter.type }
          : {}),
        ...(filter?.priority && filter.priority !== 'all'
          ? { priority: filter.priority }
          : {}),
      };

      const [total, notifications] = await Promise.all([
        withPrismaRetry(() =>
          prisma.notification.count({ where: whereClause })
        ),
        withPrismaRetry(() =>
          prisma.notification.findMany({
            where: whereClause,
            orderBy: { createdAt: 'desc' },
            take: limit,
            skip: offset,
          })
        ),
      ]);

      return {
        total,
        notifications,
        count: notifications.length,
      };
    }

    throwIfProductionFallback('Database unavailable. App notifications cannot use memory fallback.');

    let items = Array.from(memoryStore.notifications.values())
      .filter((notif) => notif.applicationId === applicationId);

    if (filter?.recipientId) {
      items = items.filter((notif) => notif.recipientId === filter.recipientId);
    }

    if (filter?.status && filter.status !== 'all') {
      items = items.filter((notif) => notif.status === filter.status);
    }

    if (filter?.type && filter.type !== 'all') {
      items = items.filter((notif) => notif.type === filter.type);
    }

    if (filter?.priority && filter.priority !== 'all') {
      items = items.filter((notif) => notif.priority === filter.priority);
    }

    items.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

    const total = items.length;
    const paginated = items.slice(offset, offset + limit);

    return {
      total,
      notifications: paginated,
      count: paginated.length,
    };
  },

  async markNotificationReadForApp(id: string, applicationId: string) {
    const isConnected = await isDatabaseConnected();
    const now = new Date();

    if (isConnected) {
      const existing = await withPrismaRetry(() =>
        prisma.notification.findFirst({
          where: { id, applicationId },
        })
      );

      if (!existing) {
        throw new Error('Notification not found or unauthorized.');
      }

      return await withPrismaRetry(() =>
        prisma.notification.update({
          where: { id },
          data: { status: 'read', readAt: now },
        })
      );
    }

    throwIfProductionFallback('Database unavailable. Cannot mark app notification read in memory.');

    const notif = memoryStore.notifications.get(id);

    if (!notif || notif.applicationId !== applicationId) {
      throw new Error('Notification not found or unauthorized.');
    }

    notif.status = 'read';
    notif.readAt = now;
    notif.updatedAt = now;

    return notif;
  },

  async markAllNotificationsRead(userId: string) {
    const isConnected = await isDatabaseConnected();
    const now = new Date();

    if (isConnected) {
      return await withPrismaRetry(() =>
        prisma.notification.updateMany({
          where: {
            application: { userId },
            status: { not: 'read' },
          },
          data: { status: 'read', readAt: now },
        })
      );
    }

    throwIfProductionFallback('Database unavailable. Cannot mark notifications read in memory.');

    const userApps = Array.from(memoryStore.applications.values())
      .filter((app) => app.userId === userId);

    const userAppIds = new Set(userApps.map((app) => app.id));

    let updated = 0;

    for (const notif of memoryStore.notifications.values()) {
      if (userAppIds.has(notif.applicationId) && notif.status !== 'read') {
        notif.status = 'read';
        notif.readAt = now;
        notif.updatedAt = now;
        updated++;
      }
    }

    return { count: updated };
  },

  // ============================================================
  // DELIVERY LOG OPERATIONS
  // ============================================================

  async getDeliveries(options: {
    userId: string;
    status?: string;
    channel?: string;
    startDate?: Date;
  }) {
    const isConnected = await isDatabaseConnected();

    if (isConnected) {
      try {
        return await withPrismaRetry(() =>
          prisma.notificationDelivery.findMany({
            where: {
              notification: {
                application: { userId: options.userId },
              },
              ...(options.status && options.status !== 'all'
                ? { status: options.status }
                : {}),
              ...(options.channel && options.channel !== 'all'
                ? { channel: options.channel }
                : {}),
              ...(options.startDate
                ? { createdAt: { gte: options.startDate } }
                : {}),
            },
            include: {
              notification: {
                include: {
                  application: true,
                },
              },
            },
            orderBy: { createdAt: 'desc' },
          })
        );
      } catch (err) {
        console.error('[dbService] Prisma getDeliveries failed:', err);
        throwIfProductionFallback('Database delivery lookup failed.');
      }
    }

    throwIfProductionFallback('Database unavailable. Deliveries cannot be loaded from memory.');

    const userApps = Array.from(memoryStore.applications.values())
      .filter((app) => app.userId === options.userId);

    const userAppIds = new Set(userApps.map((app) => app.id));

    let deliveries = Array.from(memoryStore.deliveries.values())
      .map((delivery) => {
        const notif = memoryStore.notifications.get(delivery.notificationId);
        const app = notif
          ? memoryStore.applications.get(notif.applicationId)
          : null;

        return {
          ...delivery,
          notification: notif
            ? { ...notif, application: app }
            : null,
        };
      })
      .filter(
        (delivery) =>
          delivery.notification &&
          userAppIds.has(delivery.notification.applicationId)
      );

    if (options.status && options.status !== 'all') {
      deliveries = deliveries.filter(
        (delivery) =>
          delivery.status.toLowerCase() === options.status!.toLowerCase()
      );
    }

    if (options.channel && options.channel !== 'all') {
      deliveries = deliveries.filter(
        (delivery) =>
          delivery.channel.toLowerCase() === options.channel!.toLowerCase()
      );
    }

    if (options.startDate) {
      deliveries = deliveries.filter(
        (delivery) => delivery.createdAt >= options.startDate!
      );
    }

    return deliveries;
  },

  // ============================================================
  // USER NOTIFICATION PREFERENCES
  // ============================================================

  async getUserPreferences(userId: string) {
    const isConnected = await isDatabaseConnected();

    if (isConnected) {
      return await withPrismaRetry(() =>
        prisma.notificationPreference.findMany({
          where: { userId },
        })
      );
    }

    throwIfProductionFallback('Database unavailable. Preferences cannot be loaded from memory.');

    return Array.from(memoryStore.preferences.values())
      .filter((preference) => preference.userId === userId);
  },

  async upsertUserPreference(data: {
    userId: string;
    category: string;
    inAppEnabled?: boolean;
    emailEnabled?: boolean;
    pushEnabled?: boolean;
  }) {
    const category = data.category || 'all';
    const isConnected = await isDatabaseConnected();

    if (isConnected) {
      return await withPrismaRetry(() =>
        prisma.notificationPreference.upsert({
          where: {
            userId_category: {
              userId: data.userId,
              category,
            },
          },
          update: {
            ...(data.inAppEnabled !== undefined
              ? { inAppEnabled: data.inAppEnabled }
              : {}),
            ...(data.emailEnabled !== undefined
              ? { emailEnabled: data.emailEnabled }
              : {}),
            ...(data.pushEnabled !== undefined
              ? { pushEnabled: data.pushEnabled }
              : {}),
          },
          create: {
            userId: data.userId,
            category,
            inAppEnabled: data.inAppEnabled ?? true,
            emailEnabled: data.emailEnabled ?? true,
            pushEnabled: data.pushEnabled ?? false,
          },
        })
      );
    }

    throwIfProductionFallback('Database unavailable. Cannot save preferences in memory.');

    const key = `${data.userId}:${category}`;
    const now = new Date();
    const existing = memoryStore.preferences.get(key);

    const updated = {
      id: existing?.id || `pref_${Math.random().toString(36).substring(2, 9)}`,
      userId: data.userId,
      category,
      inAppEnabled: data.inAppEnabled ?? existing?.inAppEnabled ?? true,
      emailEnabled: data.emailEnabled ?? existing?.emailEnabled ?? true,
      pushEnabled: data.pushEnabled ?? existing?.pushEnabled ?? false,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };

    memoryStore.preferences.set(key, updated);
    return updated;
  },

  getMemoryPreferences() {
    return memoryStore.preferences;
  },
};
pplicationId !== 'all') {
      notifs = notifs.filter((n) => n.applicationId === options.applicationId);
    }
    if (options.status && options.status !== 'all') {
      notifs = notifs.filter((n) => n.status === options.status);
    }
    if (options.startDate) {
      notifs = notifs.filter((n) => n.createdAt >= options.startDate!);
    }

    return notifs.map((n) => {
      const app = memoryStore.applications.get(n.applicationId);
      const dels = Array.from(memoryStore.deliveries.values()).filter((d) => d.notificationId === n.id);
      return {
        ...n,
        application: { id: app?.id, name: app?.name, environment: app?.environment },
        deliveries: dels,
      };
    });
  },

  async createNotification(data: {
    applicationId: string;
    recipientId: string;
    type: string;
    title: string;
    message: string;
    priority?: string;
    channel?: string;
    actionUrl?: string;
    metadata?: Record<string, unknown>;
    initialStatus?: 'pending' | 'delivered';
    idempotencyKey?: string;
  }) {
    const channel = data.channel || 'in_app';
    const status = data.initialStatus || 'pending';
    const isConnected = await isDatabaseConnected();

    // Touch application activity
    await this.touchApplicationActivity(data.applicationId);

    if (isConnected) {
      try {
        return await withPrismaRetry(() =>
          prisma.notification.create({
            data: {
              applicationId: data.applicationId,
              recipientId: data.recipientId,
              idempotencyKey: data.idempotencyKey || undefined,
              type: data.type,
              title: data.title,
              message: data.message,
              priority: data.priority || 'normal',
              status,
              attemptCount: 0,
              lastError: null,
              retryHistory: [],
              actionUrl: data.actionUrl,
              metadata: (data.metadata as any) ?? undefined,
              deliveries: {
                create: {
                  channel,
                  status,
                  statusCode: status === 'delivered' ? 200 : 0,
                  attempts: status === 'delivered' ? 1 : 0,
                  latencyMs: status === 'delivered' ? Math.floor(Math.random() * 60) + 20 : 0,
                  deliveredAt: status === 'delivered' ? new Date() : null,
                  requestPayload: (data.metadata as any) ?? undefined,
                  responseBody: status === 'delivered' ? '{"delivered":true,"provider":"NotifyX-Prisma"}' : undefined,
                },
              },
            },
            include: {
              application: true,
              deliveries: true,
            },
          })
        );
      } catch (err) {
        console.warn('[dbService] Prisma notification.create failed, using memory fallback:', err);
      }
    }

    const notifId = `notif_${Math.random().toString(36).substring(2, 9)}`;
    const now = new Date();
    const newNotif = {
      id: notifId,
      applicationId: data.applicationId,
      recipientId: data.recipientId,
      idempotencyKey: data.idempotencyKey || null,
      type: data.type,
      title: data.title,
      message: data.message,
      priority: data.priority || 'normal',
      status,
      attemptCount: 0,
      lastError: null,
      retryHistory: [],
      readAt: null,
      actionUrl: data.actionUrl || null,
      metadata: data.metadata || null,
      aiProcessed: false,
      aiCategory: null,
      aiPriority: null,
      aiSummary: null,
      aiShouldGroup: false,
      aiProcessedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    memoryStore.notifications.set(notifId, newNotif);

    const deliveryId = `del_${Math.random().toString(36).substring(2, 9)}`;
    const newDelivery = {
      id: deliveryId,
      notificationId: notifId,
      channel,
      status,
      statusCode: status === 'delivered' ? 200 : 0,
      attempts: status === 'delivered' ? 1 : 0,
      maxAttempts: 3,
      latencyMs: status === 'delivered' ? Math.floor(Math.random() * 60) + 20 : 0,
      deliveredAt: status === 'delivered' ? now : null,
      failedAt: null,
      errorMessage: null,
      requestPayload: data.metadata || null,
      responseBody: status === 'delivered' ? '{"delivered":true,"provider":"NotifyX-Prisma"}' : null,
      createdAt: now,
      updatedAt: now,
    };
    memoryStore.deliveries.set(deliveryId, newDelivery);

    const app = memoryStore.applications.get(data.applicationId);
    return {
      ...newNotif,
      application: app,
      deliveries: [newDelivery],
    };
  },

  async findNotificationByIdempotencyKey(applicationId: string, idempotencyKey: string) {
    const isConnected = await isDatabaseConnected();
    if (isConnected) {
      return await prisma.notification.findUnique({
        where: {
          applicationId_idempotencyKey: {
            applicationId,
            idempotencyKey,
          },
        },
        include: {
          application: true,
          deliveries: true,
        },
      });
    }

    for (const notif of memoryStore.notifications.values()) {
      if (notif.applicationId === applicationId && notif.idempotencyKey === idempotencyKey) {
        const app = memoryStore.applications.get(applicationId);
        const dels = Array.from(memoryStore.deliveries.values()).filter((d) => d.notificationId === notif.id);
        return {
          ...notif,
          application: app,
          deliveries: dels,
        };
      }
    }
    return null;
  },

  async recordNotificationAttempt(
    notificationId: string,
    details: {
      attempt: number;
      maxAttempts: number;
      error?: string;
      delayMs?: number;
      status: 'retrying' | 'delivered' | 'failed' | 'skipped';
    }
  ) {
    const isConnected = await isDatabaseConnected();
    const now = new Date();
    const entry = {
      attempt: details.attempt,
      maxAttempts: details.maxAttempts,
      timestamp: now.toISOString(),
      error: details.error || null,
      delayMs: details.delayMs || 0,
      status: details.status,
    };

    if (isConnected) {
      try {
        const existing = await withPrismaRetry(() =>
          prisma.notification.findUnique({
            where: { id: notificationId },
            select: { retryHistory: true },
          })
        );
        if (existing) {
          const history = Array.isArray(existing?.retryHistory)
            ? [...existing.retryHistory, entry]
            : [entry];

          await withPrismaRetry(() =>
            prisma.notification.update({
              where: { id: notificationId },
              data: {
                status: details.status,
                attemptCount: details.attempt,
                lastError: details.error || null,
                retryHistory: history as any,
                updatedAt: now,
              },
            })
          );
          return;
        }
      } catch (err) {
        console.warn('[dbService] Prisma recordNotificationAttempt failed, using memory fallback:', err);
      }
    }

    const notif = memoryStore.notifications.get(notificationId);
    if (notif) {
      notif.status = details.status;
      notif.attemptCount = details.attempt;
      notif.lastError = details.error || null;
      notif.retryHistory = [...(notif.retryHistory || []), entry];
      notif.updatedAt = now;
    }
  },

  /**
   * Directly updates notification status and optional error in database/memory.
   */
  async updateNotificationStatus(id: string, status: string, error?: string) {
    const isConnected = await isDatabaseConnected();
    const now = new Date();
    if (isConnected) {
      try {
        await withPrismaRetry(() =>
          prisma.notification.update({
            where: { id },
            data: {
              status,
              ...(error !== undefined ? { lastError: error } : {}),
              updatedAt: now,
            },
          })
        );
        return;
      } catch (err) {
        console.warn('[dbService] Prisma updateNotificationStatus failed:', err);
      }
    }
    const notif = memoryStore.notifications.get(id);
    if (notif) {
      notif.status = status;
      if (error !== undefined) notif.lastError = error;
      notif.updatedAt = now;
    }
  },

  /**
   * Fetches un-processed or interrupted notifications for process restart recovery.
   */
  async getPendingNotifications(limit = 100) {
    const isConnected = await isDatabaseConnected();
    if (isConnected) {
      try {
        return await withPrismaRetry(() =>
          prisma.notification.findMany({
            where: {
              status: { in: ['pending', 'retrying'] },
            },
            include: {
              application: true,
              deliveries: true,
            },
            orderBy: { createdAt: 'asc' },
            take: limit,
          })
        );
      } catch (err) {
        console.warn('[dbService] Prisma getPendingNotifications failed, using memory fallback:', err);
      }
    }

    return Array.from(memoryStore.notifications.values())
      .filter((n) => n.status === 'pending' || n.status === 'retrying')
      .slice(0, limit)
      .map((n) => {
        const app = memoryStore.applications.get(n.applicationId);
        const dels = Array.from(memoryStore.deliveries.values()).filter((d) => d.notificationId === n.id);
        return {
          ...n,
          application: app || null,
          deliveries: dels,
        };
      });
  },

  async getNotificationById(id: string, userId?: string) {
    const isConnected = await isDatabaseConnected();
    if (isConnected) {
      try {
        const dbNotif = await withPrismaRetry(() =>
          prisma.notification.findUnique({
            where: { id },
            include: {
              application: true,
              deliveries: true,
            },
          })
        );
        if (dbNotif) {
          if (userId && dbNotif.application?.userId !== userId) {
            return null; // Enforce tenant isolation against IDOR
          }
          return dbNotif;
        }
      } catch (err) {
        console.warn('[dbService] Prisma getNotificationById failed, using fallback:', err);
      }
    }

    const notif = memoryStore.notifications.get(id);
    if (!notif) return null;
    const app = memoryStore.applications.get(notif.applicationId);
    if (userId && (!app || app.userId !== userId)) {
      return null; // Enforce tenant isolation against IDOR
    }
    const dels = Array.from(memoryStore.deliveries.values()).filter((d) => d.notificationId === id);
    return {
      ...notif,
      application: app,
      deliveries: dels,
    };
  },

  async getDeliveriesByNotificationId(notificationId: string) {
    const isConnected = await isDatabaseConnected();
    if (isConnected) {
      return await prisma.notificationDelivery.findMany({
        where: { notificationId },
      });
    }
    return Array.from(memoryStore.deliveries.values()).filter((d) => d.notificationId === notificationId);
  },

  async updateNotificationDeliveryStatus(
    notificationId: string,
    status: 'delivered' | 'failed' | 'skipped',
    details?: {
      channel?: string;
      attempts?: number;
      latencyMs?: number;
      error?: string;
      statusCode?: number;
      responseBody?: string;
      provider?: string;
    }
  ) {
    if (details?.channel) {
      return this.upsertChannelDelivery(notificationId, details.channel, {
        status,
        statusCode: details.statusCode,
        attempts: details.attempts,
        latencyMs: details.latencyMs,
        errorMessage: details.error,
        responseBody: details.responseBody,
        provider: details.provider,
      });
    }

    const isConnected = await isDatabaseConnected();
    const now = new Date();
    const finalNotifStatus = status;

    if (isConnected) {
      try {
        await withPrismaRetry(() =>
          prisma.notification.update({
            where: { id: notificationId },
            data: { status: finalNotifStatus, updatedAt: now },
          })
        );

        const delivery = await withPrismaRetry(() =>
          prisma.notificationDelivery.findFirst({
            where: { notificationId },
            orderBy: { createdAt: 'desc' },
          })
        );

        if (delivery) {
          await withPrismaRetry(() =>
            prisma.notificationDelivery.update({
              where: { id: delivery.id },
              data: {
                status,
                statusCode: details?.statusCode ?? (status === 'delivered' ? 200 : 500),
                attempts: details?.attempts ?? (delivery.attempts + 1),
                latencyMs: details?.latencyMs ?? 50,
                deliveredAt: status === 'delivered' ? now : null,
                failedAt: status === 'failed' || status === 'skipped' ? now : null,
                errorMessage: details?.error || null,
                responseBody: details?.responseBody || (status === 'delivered' ? '{"delivered":true}' : null),
                updatedAt: now,
              },
            })
          );
        }
        return;
      } catch (err) {
        console.warn('[dbService] Prisma recordDeliveryAttempt failed, using memory fallback:', err);
      }
    }

    const notif = memoryStore.notifications.get(notificationId);
    if (notif) {
      notif.status = finalNotifStatus;
      notif.updatedAt = now;
    }

    for (const del of memoryStore.deliveries.values()) {
      if (del.notificationId === notificationId) {
        del.status = status;
        del.statusCode = details?.statusCode ?? (status === 'delivered' ? 200 : 500);
        del.attempts = details?.attempts ?? (del.attempts + 1);
        del.latencyMs = details?.latencyMs ?? 50;
        del.deliveredAt = status === 'delivered' ? now : null;
        del.failedAt = status === 'failed' || status === 'skipped' ? now : null;
        del.errorMessage = details?.error || null;
        del.responseBody = details?.responseBody || (status === 'delivered' ? '{"delivered":true}' : null);
        del.updatedAt = now;
      }
    }
  },

  /**
   * Authoritatively upserts a channel delivery record.
   * Guarantees exactly one delivery record per (notificationId, channel) combination
   * without duplicating records during retries.
   */
  async upsertChannelDelivery(
    notificationId: string,
    channel: string,
    data: {
      status: 'pending' | 'processing' | 'delivered' | 'failed' | 'skipped';
      statusCode?: number;
      attempts?: number;
      maxAttempts?: number;
      latencyMs?: number;
      deliveredAt?: Date | null;
      failedAt?: Date | null;
      errorMessage?: string | null;
      provider?: string | null;
      requestPayload?: Record<string, unknown> | null;
      responseBody?: string | null;
    }
  ) {
    const isConnected = await isDatabaseConnected();
    const now = new Date();
    const normalizedChannel = channel.toLowerCase();

    // Update notification overall status if delivered
    if (data.status === 'delivered') {
      if (isConnected) {
        await prisma.notification.update({
          where: { id: notificationId },
          data: { status: 'delivered', updatedAt: now },
        }).catch(() => {});
      } else {
        const notif = memoryStore.notifications.get(notificationId);
        if (notif) {
          notif.status = 'delivered';
          notif.updatedAt = now;
        }
      }
    }

    if (isConnected) {
      try {
        const existing = await withPrismaRetry(() =>
          prisma.notificationDelivery.findFirst({
            where: { notificationId, channel: normalizedChannel },
          })
        );

        if (existing) {
          return await withPrismaRetry(() =>
            prisma.notificationDelivery.update({
              where: { id: existing.id },
              data: {
                status: data.status,
                statusCode: data.statusCode ?? existing.statusCode,
                attempts: data.attempts !== undefined ? data.attempts : existing.attempts + 1,
                maxAttempts: data.maxAttempts ?? existing.maxAttempts,
                latencyMs: data.latencyMs ?? existing.latencyMs,
                deliveredAt: data.deliveredAt !== undefined ? data.deliveredAt : (data.status === 'delivered' ? now : existing.deliveredAt),
                failedAt: data.failedAt !== undefined ? data.failedAt : (data.status === 'failed' ? now : existing.failedAt),
                errorMessage: data.errorMessage !== undefined ? data.errorMessage : existing.errorMessage,
                responseBody: data.responseBody !== undefined ? data.responseBody : existing.responseBody,
                updatedAt: now,
              },
            })
          );
        } else {
          return await withPrismaRetry(() =>
            prisma.notificationDelivery.create({
              data: {
                notificationId,
                channel: normalizedChannel,
                status: data.status,
                statusCode: data.statusCode ?? (data.status === 'delivered' ? 200 : data.status === 'skipped' ? 403 : 500),
                attempts: data.attempts ?? (data.status === 'delivered' ? 1 : 0),
                maxAttempts: data.maxAttempts ?? 3,
                latencyMs: data.latencyMs ?? 50,
                deliveredAt: data.status === 'delivered' ? now : null,
                failedAt: data.status === 'failed' ? now : null,
                errorMessage: data.errorMessage || null,
                requestPayload: (data.requestPayload as any) || undefined,
                responseBody: data.responseBody || (data.status === 'delivered' ? '{"delivered":true}' : null),
              },
            })
          );
        }
      } catch (err) {
        console.warn('[dbService] Prisma notificationDelivery write failed, using fallback:', err);
      }
    }

    // In-Memory store
    for (const del of memoryStore.deliveries.values()) {
      if (del.notificationId === notificationId && del.channel.toLowerCase() === normalizedChannel) {
        del.status = data.status;
        if (data.statusCode !== undefined) del.statusCode = data.statusCode;
        if (data.attempts !== undefined) del.attempts = data.attempts;
        else if (data.status === 'delivered' || data.status === 'failed') del.attempts += 1;
        if (data.latencyMs !== undefined) del.latencyMs = data.latencyMs;
        if (data.deliveredAt !== undefined) del.deliveredAt = data.deliveredAt;
        else if (data.status === 'delivered') del.deliveredAt = now;
        if (data.failedAt !== undefined) del.failedAt = data.failedAt;
        else if (data.status === 'failed') del.failedAt = now;
        if (data.errorMessage !== undefined) del.errorMessage = data.errorMessage;
        if (data.provider !== undefined) del.provider = data.provider;
        if (data.responseBody !== undefined) del.responseBody = data.responseBody;
        del.updatedAt = now;
        return del;
      }
    }

    const deliveryId = `del_${Math.random().toString(36).substring(2, 9)}`;
    const newDelivery = {
      id: deliveryId,
      notificationId,
      channel: normalizedChannel,
      status: data.status,
      statusCode: data.statusCode ?? (data.status === 'delivered' ? 200 : data.status === 'skipped' ? 403 : 500),
      attempts: data.attempts ?? (data.status === 'delivered' ? 1 : 0),
      maxAttempts: data.maxAttempts ?? 3,
      latencyMs: data.latencyMs ?? 50,
      deliveredAt: data.status === 'delivered' ? now : null,
      failedAt: data.status === 'failed' ? now : null,
      errorMessage: data.errorMessage || null,
      provider: data.provider || null,
      requestPayload: data.requestPayload || null,
      responseBody: data.responseBody || (data.status === 'delivered' ? '{"delivered":true}' : null),
      createdAt: now,
      updatedAt: now,
    };
    memoryStore.deliveries.set(deliveryId, newDelivery);
    return newDelivery;
  },

  async getChannelDeliveryStats(userId: string) {
    const apps = await this.getApplicationsByUserId(userId);
    const appIds = new Set(apps.map((a) => a.id));

    const isConnected = await isDatabaseConnected();
    if (isConnected) {
      const notifications = await prisma.notification.findMany({
        where: { applicationId: { in: Array.from(appIds) } },
        include: { deliveries: true },
      });
      return this.computeChannelStats(notifications);
    }

    const userNotifs = Array.from(memoryStore.notifications.values()).filter((n) =>
      appIds.has(n.applicationId)
    );
    const mapped = userNotifs.map((n) => {
      const dels = Array.from(memoryStore.deliveries.values()).filter((d) => d.notificationId === n.id);
      return { ...n, deliveries: dels };
    });
    return this.computeChannelStats(mapped);
  },

  computeChannelStats(notifications: any[]) {
    const inApp = { delivered: 0, failed: 0, skipped: 0, pending: 0 };
    const email = { delivered: 0, failed: 0, skipped: 0, pending: 0 };
    const push = { delivered: 0, failed: 0, skipped: 0, pending: 0 };

    for (const notif of notifications) {
      const dels = notif.deliveries || [];
      for (const d of dels) {
        const ch = (d.channel || '').toLowerCase();
        const st = (d.status || '').toLowerCase();

        let target: { delivered: number; failed: number; skipped: number; pending: number } | null = null;
        if (ch === 'in_app') target = inApp;
        else if (ch === 'email') target = email;
        else if (ch === 'push') target = push;

        if (target) {
          if (st === 'delivered') target.delivered++;
          else if (st === 'failed') target.failed++;
          else if (st === 'skipped') target.skipped++;
          else target.pending++;
        }
      }
    }

    return {
      totalNotifications: notifications.length,
      inApp,
      email,
      push,
    };
  },

  async updateNotificationAiMetadata(
    id: string,
    aiData: {
      aiCategory: string;
      aiPriority: string;
      aiSummary?: string | null;
      aiShouldGroup?: boolean;
      finalPriority?: string;
      finalType?: string;
    }
  ) {
    const isConnected = await isDatabaseConnected();
    const now = new Date();

    if (isConnected) {
      try {
        return await withPrismaRetry(() =>
          prisma.notification.update({
            where: { id },
            data: {
              aiProcessed: true,
              aiCategory: aiData.aiCategory,
              aiPriority: aiData.aiPriority,
              aiSummary: aiData.aiSummary || null,
              aiShouldGroup: Boolean(aiData.aiShouldGroup),
              aiProcessedAt: now,
              ...(aiData.finalPriority ? { priority: aiData.finalPriority } : {}),
              ...(aiData.finalType ? { type: aiData.finalType } : {}),
            },
            include: {
              application: true,
              deliveries: true,
            },
          })
        );
      } catch (err) {
        console.warn('[dbService] Prisma updateNotificationAiMetadata failed, using memory fallback:', err);
      }
    }

    const notif = memoryStore.notifications.get(id);
    if (notif) {
      notif.aiProcessed = true;
      notif.aiCategory = aiData.aiCategory;
      notif.aiPriority = aiData.aiPriority;
      notif.aiSummary = aiData.aiSummary || null;
      notif.aiShouldGroup = Boolean(aiData.aiShouldGroup);
      notif.aiProcessedAt = now;
      if (aiData.finalPriority) notif.priority = aiData.finalPriority;
      if (aiData.finalType) notif.type = aiData.finalType;
      notif.updatedAt = now;
    }
    return notif;
  },

  async getAiAnalytics(userId: string) {
    const apps = await this.getApplicationsByUserId(userId);
    const appIds = new Set(apps.map((a) => a.id));

    const isConnected = await isDatabaseConnected();
    if (isConnected) {
      const notifications = await prisma.notification.findMany({
        where: { applicationId: { in: Array.from(appIds) } },
      });
      return this.computeAiStats(notifications);
    }

    const userNotifs = Array.from(memoryStore.notifications.values()).filter((n) =>
      appIds.has(n.applicationId)
    );
    return this.computeAiStats(userNotifs);
  },

  computeAiStats(notifications: any[]) {
    let analyzed = 0;
    let failures = 0;
    let highPriority = 0;
    let criticalPriority = 0;
    let grouped = 0;
    let summarized = 0;

    for (const n of notifications) {
      if (n.aiProcessed) {
        analyzed++;
      }
      if (n.metadata?.aiFallback || (n.aiCategory === 'SYSTEM' && n.metadata?.fallback)) {
        failures++;
      }
      if (n.priority === 'high' || n.aiPriority === 'high') {
        highPriority++;
      }
      if (n.priority === 'critical' || n.aiPriority === 'critical') {
        criticalPriority++;
      }
      if (n.aiShouldGroup) {
        grouped++;
      }
      if (n.aiSummary) {
        summarized++;
      }
    }

    return {
      analyzed,
      failures,
      highPriority,
      criticalPriority,
      grouped,
      summarized,
      total: notifications.length,
    };
  },

  async markNotificationRead(id: string, userId?: string) {
    const isConnected = await isDatabaseConnected();
    const now = new Date();

    if (isConnected) {
      if (userId) {
        const existing = await prisma.notification.findFirst({
          where: { id, application: { userId } },
        });
        if (!existing) return null;
      }

      return await prisma.notification.update({
        where: { id },
        data: { status: 'read', readAt: now },
      });
    }

    const notif = memoryStore.notifications.get(id);
    if (notif) {
      if (userId) {
        const app = memoryStore.applications.get(notif.applicationId);
        if (!app || app.userId !== userId) return null;
      }

      notif.status = 'read';
      notif.readAt = now;
      notif.updatedAt = now;
    }
    return notif;
  },

  async getNotificationByIdForApp(id: string, applicationId: string) {
    const isConnected = await isDatabaseConnected();
    if (isConnected) {
      return await prisma.notification.findFirst({
        where: { id, applicationId },
      });
    }
    const notif = memoryStore.notifications.get(id);
    if (notif && notif.applicationId === applicationId) {
      return notif;
    }
    return null;
  },

  async getNotificationsForApp(
    applicationId: string,
    filter?: {
      recipientId?: string;
      status?: string;
      type?: string;
      priority?: string;
      limit?: number;
      offset?: number;
    }
  ) {
    const isConnected = await isDatabaseConnected();
    const limit = Math.min(Math.max(Number(filter?.limit) || 20, 1), 100);
    const offset = Math.max(Number(filter?.offset) || 0, 0);

    if (isConnected) {
      const whereClause = {
        applicationId,
        ...(filter?.recipientId ? { recipientId: filter.recipientId } : {}),
        ...(filter?.status && filter.status !== 'all' ? { status: filter.status } : {}),
        ...(filter?.type && filter.type !== 'all' ? { type: filter.type } : {}),
        ...(filter?.priority && filter.priority !== 'all' ? { priority: filter.priority } : {}),
      };

      const [total, notifications] = await Promise.all([
        prisma.notification.count({ where: whereClause }),
        prisma.notification.findMany({
          where: whereClause,
          orderBy: { createdAt: 'desc' },
          take: limit,
          skip: offset,
        }),
      ]);

      return { total, notifications, count: notifications.length };
    }

    let items = Array.from(memoryStore.notifications.values()).filter((n) => n.applicationId === applicationId);

    if (filter?.recipientId) {
      items = items.filter((n) => n.recipientId === filter.recipientId);
    }
    if (filter?.status && filter.status !== 'all') {
      items = items.filter((n) => n.status === filter.status);
    }
    if (filter?.type && filter.type !== 'all') {
      items = items.filter((n) => n.type === filter.type);
    }
    if (filter?.priority && filter.priority !== 'all') {
      items = items.filter((n) => n.priority === filter.priority);
    }

    items.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    const total = items.length;
    const paginated = items.slice(offset, offset + limit);

    return { total, notifications: paginated, count: paginated.length };
  },

  async markNotificationReadForApp(id: string, applicationId: string) {
    const isConnected = await isDatabaseConnected();
    const now = new Date();

    if (isConnected) {
      const existing = await prisma.notification.findFirst({
        where: { id, applicationId },
      });
      if (!existing) {
        throw new Error('Notification not found or unauthorized.');
      }
      return await prisma.notification.update({
        where: { id },
        data: { status: 'read', readAt: now },
      });
    }

    const notif = memoryStore.notifications.get(id);
    if (!notif || notif.applicationId !== applicationId) {
      throw new Error('Notification not found or unauthorized.');
    }
    notif.status = 'read';
    notif.readAt = now;
    notif.updatedAt = now;
    return notif;
  },

  async markAllNotificationsRead(userId: string) {
    const isConnected = await isDatabaseConnected();
    const now = new Date();

    if (isConnected) {
      return await prisma.notification.updateMany({
        where: {
          application: { userId },
          status: { not: 'read' },
        },
        data: { status: 'read', readAt: now },
      });
    }

    const userApps = Array.from(memoryStore.applications.values()).filter((a) => a.userId === userId);
    const userAppIds = new Set(userApps.map((a) => a.id));

    let updated = 0;
    for (const notif of memoryStore.notifications.values()) {
      if (userAppIds.has(notif.applicationId) && notif.status !== 'read') {
        notif.status = 'read';
        notif.readAt = now;
        notif.updatedAt = now;
        updated++;
      }
    }
    return { count: updated };
  },

  // DELIVERY LOGS OPERATIONS
  async getDeliveries(options: { userId: string; status?: string; channel?: string; startDate?: Date }) {
    const isConnected = await isDatabaseConnected();

    if (isConnected) {
      try {
        const dbDeliveries = await withPrismaRetry(() =>
          prisma.notificationDelivery.findMany({
            where: {
              notification: {
                application: { userId: options.userId },
              },
              ...(options.status && options.status !== 'all' ? { status: options.status } : {}),
              ...(options.channel && options.channel !== 'all' ? { channel: options.channel } : {}),
              ...(options.startDate ? { createdAt: { gte: options.startDate } } : {}),
            },
            include: {
              notification: {
                include: {
                  application: true,
                },
              },
            },
            orderBy: { createdAt: 'desc' },
          })
        );
        if (dbDeliveries.length > 0) {
          return dbDeliveries;
        }
      } catch (err) {
        console.warn('[dbService] Prisma getDeliveries failed, falling back:', err);
      }
    }

    const userApps = Array.from(memoryStore.applications.values()).filter((a) => a.userId === options.userId);
    const userAppIds = new Set(userApps.map((a) => a.id));

    let deliveries = Array.from(memoryStore.deliveries.values())
      .map((d) => {
        const notif = memoryStore.notifications.get(d.notificationId);
        const app = notif ? memoryStore.applications.get(notif.applicationId) : null;
        return {
          ...d,
          notification: notif ? { ...notif, application: app } : null,
        };
      })
      .filter((d) => d.notification && userAppIds.has(d.notification.applicationId));

    if (options.status && options.status !== 'all') {
      deliveries = deliveries.filter((d) => d.status.toLowerCase() === options.status!.toLowerCase());
    }
    if (options.channel && options.channel !== 'all') {
      deliveries = deliveries.filter((d) => d.channel.toLowerCase() === options.channel!.toLowerCase());
    }
    if (options.startDate) {
      deliveries = deliveries.filter((d) => d.createdAt >= options.startDate!);
    }

    return deliveries;
  },

  // USER NOTIFICATION PREFERENCES OPERATIONS
  async getUserPreferences(userId: string) {
    const isConnected = await isDatabaseConnected();
    if (isConnected) {
      return await prisma.notificationPreference.findMany({
        where: { userId },
      });
    }
    return Array.from(memoryStore.preferences.values()).filter(
      (p) => p.userId === userId
    );
  },

  async upsertUserPreference(data: {
    userId: string;
    category: string;
    inAppEnabled?: boolean;
    emailEnabled?: boolean;
    pushEnabled?: boolean;
  }) {
    const category = data.category || 'all';
    const isConnected = await isDatabaseConnected();

    if (isConnected) {
      return await prisma.notificationPreference.upsert({
        where: {
          userId_category: {
            userId: data.userId,
            category,
          },
        },
        update: {
          ...(data.inAppEnabled !== undefined ? { inAppEnabled: data.inAppEnabled } : {}),
          ...(data.emailEnabled !== undefined ? { emailEnabled: data.emailEnabled } : {}),
          ...(data.pushEnabled !== undefined ? { pushEnabled: data.pushEnabled } : {}),
        },
        create: {
          userId: data.userId,
          category,
          inAppEnabled: data.inAppEnabled ?? true,
          emailEnabled: data.emailEnabled ?? true,
          pushEnabled: data.pushEnabled ?? false,
        },
      });
    }

    const key = `${data.userId}:${category}`;
    const now = new Date();
    const existing = memoryStore.preferences.get(key);

    const updated = {
      id: existing?.id || `pref_${Math.random().toString(36).substring(2, 9)}`,
      userId: data.userId,
      category,
      inAppEnabled: data.inAppEnabled ?? existing?.inAppEnabled ?? true,
      emailEnabled: data.emailEnabled ?? existing?.emailEnabled ?? true,
      pushEnabled: data.pushEnabled ?? existing?.pushEnabled ?? false,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };

    memoryStore.preferences.set(key, updated);
    return updated;
  },

  getMemoryPreferences() {
    return memoryStore.preferences;
  },
};
