import { count, eq } from 'drizzle-orm';
import { db } from './index.ts';
import { conversations, generatedDocuments, users } from './schema.ts';

export interface UpsertUserInput {
  uid: string;
  email: string;
  displayName?: string | null;
  photoUrl?: string | null;
}

export async function getOrCreateUser(input: UpsertUserInput) {
  try {
    const result = await db
      .insert(users)
      .values({
        uid: input.uid,
        email: input.email,
        displayName: input.displayName ?? null,
        photoUrl: input.photoUrl ?? null,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: input.email,
          displayName: input.displayName ?? undefined,
          photoUrl: input.photoUrl ?? undefined,
          updatedAt: new Date(),
        },
      })
      .returning();

    const user = result[0];
    if (!user) {
      throw new Error('User record could not be created.');
    }
    return user;
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Unable to load your account right now. Please try again.', { cause: error });
  }
}

export async function getUserConversationCount(userId: number): Promise<number> {
  try {
    const rows = await db
      .select({ total: count() })
      .from(conversations)
      .where(eq(conversations.userId, userId));
    return Number(rows[0]?.total ?? 0);
  } catch (error) {
    console.error('Failed to count conversations:', error);
    throw new Error('Unable to load account summary right now.', { cause: error });
  }
}

export async function getUserDocumentCount(userId: number): Promise<number> {
  try {
    const rows = await db
      .select({ total: count() })
      .from(generatedDocuments)
      .where(eq(generatedDocuments.userId, userId));
    return Number(rows[0]?.total ?? 0);
  } catch (error) {
    console.error('Failed to count documents:', error);
    throw new Error('Unable to load document summary right now.', { cause: error });
  }
}

export async function updateUserTheme(uid: string, theme: 'dark' | 'light') {
  try {
    const result = await db
      .update(users)
      .set({
        themePreference: theme,
        updatedAt: new Date(),
      })
      .where(eq(users.uid, uid))
      .returning({
        themePreference: users.themePreference,
      });
    return result[0] ?? null;
  } catch (error) {
    console.error('Failed to update theme preference:', error);
    throw new Error('Unable to save theme preference right now.', { cause: error });
  }
}

export async function updateUserCustomInstructions(uid: string, instructions: string) {
  try {
    const cleaned = instructions.trim().slice(0, 1500);
    const result = await db
      .update(users)
      .set({
        customInstructions: cleaned,
        updatedAt: new Date(),
      })
      .where(eq(users.uid, uid))
      .returning({
        customInstructions: users.customInstructions,
      });
    return result[0] ?? null;
  } catch (error) {
    console.error('Failed to update custom instructions:', error);
    throw new Error('Unable to save your personal memory right now.', { cause: error });
  }
}
