import { db, isDbConfigured } from '../../db';
import { applications, applicationSessions } from '../../db/schema';
import { eq, and } from 'drizzle-orm';
import { Application, ApplicationSession, ApplicationSessionStatus } from '../../types';

const nowIso = new Date().toISOString();
const memoryApplications = new Map<string, Application>([
  [
    'terminal',
    {
      id: 'terminal',
      name: 'Terminal',
      category: 'Development',
      icon: 'Terminal',
      color: 'text-emerald-400',
      enabled: true,
      installed: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ],
  [
    'notes',
    {
      id: 'notes',
      name: 'Notes',
      category: 'Utilities',
      icon: 'StickyNote',
      color: 'text-amber-400',
      enabled: true,
      installed: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ],
  [
    'browser',
    {
      id: 'browser',
      name: 'Browser',
      category: 'Utilities',
      icon: 'Globe',
      color: 'text-blue-400',
      enabled: true,
      installed: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ],
  [
    'vscode',
    {
      id: 'vscode',
      name: 'VS Code',
      category: 'Development',
      icon: 'Code2',
      color: 'text-sky-400',
      enabled: true,
      installed: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ],
  [
    'compute-monitor',
    {
      id: 'compute-monitor',
      name: 'Compute Monitor',
      category: 'Engineering',
      icon: 'LayoutDashboard',
      color: 'text-purple-400',
      enabled: true,
      installed: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ],
]);

const memorySessions = new Map<string, ApplicationSession>();

export class ApplicationRepository {
  async findAll(): Promise<Application[]> {
    if (!isDbConfigured) {
      return Array.from(memoryApplications.values());
    }
    const records = await db.select().from(applications);
    return records.map(this.mapApplication);
  }

  async findById(id: string): Promise<Application | null> {
    if (!isDbConfigured) {
      return memoryApplications.get(id) ?? null;
    }
    const record = await db.select().from(applications).where(eq(applications.id, id)).limit(1);
    return record.length > 0 ? this.mapApplication(record[0]) : null;
  }

  async create(app: Omit<Application, 'createdAt' | 'updatedAt'>): Promise<Application> {
    if (!isDbConfigured) {
      const now = new Date().toISOString();
      const created: Application = {
        ...app,
        enabled: app.enabled ?? true,
        installed: app.installed ?? true,
        createdAt: now,
        updatedAt: now,
      };
      memoryApplications.set(created.id, created);
      return created;
    }
    const record = await db
      .insert(applications)
      .values({
        id: app.id,
        name: app.name,
        category: app.category,
        icon: app.icon,
        color: app.color,
        enabled: app.enabled ?? true,
        installed: app.installed ?? true,
      })
      .returning();
    return this.mapApplication(record[0]);
  }

  async createSession(
    session: Omit<ApplicationSession, 'createdAt' | 'updatedAt'>,
  ): Promise<ApplicationSession> {
    if (!isDbConfigured) {
      const now = new Date().toISOString();
      const created: ApplicationSession = { ...session, createdAt: now, updatedAt: now };
      memorySessions.set(created.id, created);
      return created;
    }
    const record = await db
      .insert(applicationSessions)
      .values({
        id: session.id,
        applicationId: session.applicationId,
        workspaceId: session.workspaceId,
        userId: session.userId,
        status: session.status,
      })
      .returning();
    return this.mapSession(record[0]);
  }

  async updateSessionStatus(id: string, status: string): Promise<ApplicationSession | null> {
    if (!isDbConfigured) {
      const session = memorySessions.get(id);
      if (!session) return null;
      const updated: ApplicationSession = {
        ...session,
        status: status as ApplicationSessionStatus,
        updatedAt: new Date().toISOString(),
      };
      memorySessions.set(id, updated);
      return updated;
    }
    const record = await db
      .update(applicationSessions)
      .set({ status, updatedAt: new Date() })
      .where(eq(applicationSessions.id, id))
      .returning();
    return record.length > 0 ? this.mapSession(record[0]) : null;
  }

  async findSessionById(id: string): Promise<ApplicationSession | null> {
    if (!isDbConfigured) {
      return memorySessions.get(id) ?? null;
    }
    const record = await db
      .select()
      .from(applicationSessions)
      .where(eq(applicationSessions.id, id))
      .limit(1);
    return record.length > 0 ? this.mapSession(record[0]) : null;
  }

  async findActiveSession(
    applicationId: string,
    workspaceId: string,
  ): Promise<ApplicationSession | null> {
    if (!isDbConfigured) {
      for (const session of memorySessions.values()) {
        if (
          session.applicationId === applicationId &&
          session.workspaceId === workspaceId &&
          session.status === 'running'
        ) {
          return session;
        }
      }
      return null;
    }
    const records = await db
      .select()
      .from(applicationSessions)
      .where(
        and(
          eq(applicationSessions.applicationId, applicationId),
          eq(applicationSessions.workspaceId, workspaceId),
          eq(applicationSessions.status, 'running'),
        ),
      )
      .limit(1);
    return records.length > 0 ? this.mapSession(records[0]) : null;
  }

  private mapApplication(record: Record<string, unknown>): Application {
    return {
      id: record.id as string,
      name: record.name as string,
      category: record.category as string,
      icon: record.icon as string,
      color: (record.color as string) ?? undefined,
      enabled: record.enabled as boolean,
      installed: record.installed as boolean,
      createdAt: (record.createdAt as Date).toISOString(),
      updatedAt: (record.updatedAt as Date).toISOString(),
    };
  }

  private mapSession(record: Record<string, unknown>): ApplicationSession {
    return {
      id: record.id as string,
      applicationId: record.applicationId as string,
      workspaceId: record.workspaceId as string,
      userId: record.userId as number,
      status: record.status as ApplicationSessionStatus,
      createdAt: (record.createdAt as Date).toISOString(),
      updatedAt: (record.updatedAt as Date).toISOString(),
    };
  }
}
