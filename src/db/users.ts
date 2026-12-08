import { db } from './index.ts';
import { users, type UserRecord } from './schema.ts';

export async function getOrCreateUser(uid: string, email: string): Promise<UserRecord> {
  const safeEmail = typeof email === 'string' && email.trim().length > 0 ? email.trim() : `${uid}@verified.local`;

  try {
    const result = await db
      .insert(users)
      .values({
        uid,
        email: safeEmail,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: safeEmail,
          updatedAt: new Date(),
        },
      })
      .returning();

    return result[0];
  } catch (error) {
    console.error('Database query failed during user sync:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}
