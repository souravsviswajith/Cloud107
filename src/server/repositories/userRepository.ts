import { db, isDbConfigured } from '../../db';
import { users } from '../../db/schema';
import { eq } from 'drizzle-orm';

interface MemoryUser {
  id: number;
  uid: string;
  email: string;
  createdAt: Date;
}

const memoryUsers = new Map<string, MemoryUser>();
let nextMemoryUserId = 1;

export class UserRepository {
  async findByUid(uid: string) {
    if (!isDbConfigured) {
      return memoryUsers.get(uid) ?? null;
    }
    const result = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    return result.length > 0 ? result[0] : null;
  }

  async create(uid: string, email: string) {
    if (!isDbConfigured) {
      const existing = memoryUsers.get(uid);
      if (existing) return existing;
      const user: MemoryUser = {
        id: nextMemoryUserId++,
        uid,
        email,
        createdAt: new Date(),
      };
      memoryUsers.set(uid, user);
      return user;
    }
    const result = await db
      .insert(users)
      .values({
        uid,
        email,
      })
      .returning();
    return result[0];
  }
}
