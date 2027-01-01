import { and, asc, desc, eq, gt, sql } from 'drizzle-orm';
import { db } from './index.ts';
import { conversations, generatedDocuments, messages, usageLogs, users } from './schema.ts';

export async function listUserConversations(userId: number) {
  try {
    return await db
      .select({
        id: conversations.id,
        title: conversations.title,
        model: conversations.model,
        createdAt: conversations.createdAt,
        updatedAt: conversations.updatedAt,
      })
      .from(conversations)
      .where(eq(conversations.userId, userId))
      .orderBy(desc(conversations.updatedAt));
  } catch (error) {
    console.error('Failed to list conversations:', error);
    throw new Error('Unable to load your conversation history.', { cause: error });
  }
}

export async function createConversation(userId: number, title = 'New Conversation') {
  try {
    const cleanTitle = title.trim().slice(0, 80) || 'New Conversation';
    const [created] = await db
      .insert(conversations)
      .values({
        userId,
        title: cleanTitle,
        model: 'gemini-3.5-flash-lite',
      })
      .returning({
        id: conversations.id,
        title: conversations.title,
        model: conversations.model,
        createdAt: conversations.createdAt,
        updatedAt: conversations.updatedAt,
      });
    if (!created) {
      throw new Error('Conversation could not be created.');
    }
    return created;
  } catch (error) {
    console.error('Failed to create conversation:', error);
    throw new Error('Unable to start a new conversation.', { cause: error });
  }
}

export async function getOwnedConversation(conversationId: number, userId: number) {
  try {
    const [row] = await db
      .select()
      .from(conversations)
      .where(and(eq(conversations.id, conversationId), eq(conversations.userId, userId)));
    return row ?? null;
  } catch (error) {
    console.error('Failed to fetch conversation:', error);
    throw new Error('Unable to load this conversation.', { cause: error });
  }
}

export async function getConversationMessages(conversationId: number) {
  try {
    return await db
      .select({
        id: messages.id,
        conversationId: messages.conversationId,
        role: messages.role,
        content: messages.content,
        attachmentName: messages.attachmentName,
        attachmentMimeType: messages.attachmentMimeType,
        sourcesJson: messages.sourcesJson,
        followUpsJson: messages.followUpsJson,
        createdAt: messages.createdAt,
      })
      .from(messages)
      .where(eq(messages.conversationId, conversationId))
      .orderBy(asc(messages.createdAt), asc(messages.id));
  } catch (error) {
    console.error('Failed to load messages:', error);
    throw new Error('Unable to load messages for this conversation.', { cause: error });
  }
}

export async function renameConversation(conversationId: number, userId: number, title: string) {
  try {
    const cleanTitle = title.trim().slice(0, 80);
    if (!cleanTitle) {
      throw new Error('Conversation title cannot be empty.');
    }
    const [updated] = await db
      .update(conversations)
      .set({
        title: cleanTitle,
        updatedAt: new Date(),
      })
      .where(and(eq(conversations.id, conversationId), eq(conversations.userId, userId)))
      .returning({
        id: conversations.id,
        title: conversations.title,
        model: conversations.model,
        createdAt: conversations.createdAt,
        updatedAt: conversations.updatedAt,
      });
    return updated ?? null;
  } catch (error) {
    console.error('Failed to rename conversation:', error);
    if (error instanceof Error && error.message === 'Conversation title cannot be empty.') {
      throw error;
    }
    throw new Error('Unable to rename this conversation.', { cause: error });
  }
}

export async function deleteConversation(conversationId: number, userId: number) {
  try {
    const [deleted] = await db
      .delete(conversations)
      .where(and(eq(conversations.id, conversationId), eq(conversations.userId, userId)))
      .returning({ id: conversations.id });
    return deleted ?? null;
  } catch (error) {
    console.error('Failed to delete conversation:', error);
    throw new Error('Unable to delete this conversation.', { cause: error });
  }
}

export async function insertMessage(input: {
  conversationId: number;
  role: 'user' | 'assistant';
  content: string;
  attachmentName?: string | null;
  attachmentMimeType?: string | null;
  sourcesJson?: string | null;
  followUpsJson?: string | null;
}) {
  try {
    const [created] = await db
      .insert(messages)
      .values({
        conversationId: input.conversationId,
        role: input.role,
        content: input.content,
        attachmentName: input.attachmentName ?? null,
        attachmentMimeType: input.attachmentMimeType ?? null,
        sourcesJson: input.sourcesJson ?? null,
        followUpsJson: input.followUpsJson ?? null,
      })
      .returning({
        id: messages.id,
        conversationId: messages.conversationId,
        role: messages.role,
        content: messages.content,
        attachmentName: messages.attachmentName,
        attachmentMimeType: messages.attachmentMimeType,
        sourcesJson: messages.sourcesJson,
        followUpsJson: messages.followUpsJson,
        createdAt: messages.createdAt,
      });
    if (!created) {
      throw new Error('Message could not be saved.');
    }
    return created;
  } catch (error) {
    console.error('Failed to insert message:', error);
    throw new Error('Unable to save message right now.', { cause: error });
  }
}

export async function updateUserMessageAndTruncateAfter(
  conversationId: number,
  messageId: number,
  newContent: string,
) {
  try {
    const [updated] = await db
      .update(messages)
      .set({ content: newContent })
      .where(
        and(
          eq(messages.id, messageId),
          eq(messages.conversationId, conversationId),
          eq(messages.role, 'user'),
        ),
      )
      .returning({
        id: messages.id,
        conversationId: messages.conversationId,
        role: messages.role,
        content: messages.content,
        attachmentName: messages.attachmentName,
        attachmentMimeType: messages.attachmentMimeType,
        sourcesJson: messages.sourcesJson,
        followUpsJson: messages.followUpsJson,
        createdAt: messages.createdAt,
      });
    if (!updated) {
      return null;
    }
    await db
      .delete(messages)
      .where(and(eq(messages.conversationId, conversationId), gt(messages.id, messageId)));
    return updated;
  } catch (error) {
    console.error('Failed to edit message:', error);
    throw new Error('Unable to update your message right now.', { cause: error });
  }
}

export async function deleteMessageById(messageId: number, conversationId: number) {
  try {
    await db
      .delete(messages)
      .where(and(eq(messages.id, messageId), eq(messages.conversationId, conversationId)));
  } catch (error) {
    console.error('Failed to delete message:', error);
    throw new Error('Unable to update conversation messages.', { cause: error });
  }
}

export async function updateConversationAfterReply(
  conversationId: number,
  userId: number,
  lastInteractionId: string | null,
  newTitle?: string,
) {
  try {
    const updates: {
      lastInteractionId: string | null;
      updatedAt: Date;
      title?: string;
    } = {
      lastInteractionId,
      updatedAt: new Date(),
    };
    if (newTitle) {
      updates.title = newTitle.trim().slice(0, 80);
    }
    const [updated] = await db
      .update(conversations)
      .set(updates)
      .where(and(eq(conversations.id, conversationId), eq(conversations.userId, userId)))
      .returning({
        id: conversations.id,
        title: conversations.title,
        updatedAt: conversations.updatedAt,
      });
    return updated ?? null;
  } catch (error) {
    console.error('Failed to update conversation metadata:', error);
    throw new Error('Unable to update conversation.', { cause: error });
  }
}

export async function deductCreditsAndLogUsage(
  userId: number,
  feature: string,
  creditsCost: number,
  metadata?: string,
) {
  try {
    const updatedUsers = await db
      .update(users)
      .set({
        creditsRemaining: sql`${users.creditsRemaining} - ${creditsCost}`,
        creditsUsed: sql`${users.creditsUsed} + ${creditsCost}`,
        updatedAt: new Date(),
      })
      .where(and(eq(users.id, userId), gt(users.creditsRemaining, creditsCost - 1)))
      .returning({
        creditsRemaining: users.creditsRemaining,
        creditsUsed: users.creditsUsed,
      });

    if (updatedUsers[0]) {
      await db.insert(usageLogs).values({
        userId,
        feature,
        creditsCost,
        metadata: metadata?.slice(0, 200) ?? null,
      });
      return updatedUsers[0];
    }

    const [current] = await db
      .select({
        creditsRemaining: users.creditsRemaining,
        creditsUsed: users.creditsUsed,
      })
      .from(users)
      .where(eq(users.id, userId));
    return current ?? { creditsRemaining: 0, creditsUsed: 0 };
  } catch (error) {
    console.error('Failed to record usage credits:', error);
    return null;
  }
}

export async function getUserUsageLogs(userId: number, limit = 20) {
  try {
    return await db
      .select({
        id: usageLogs.id,
        feature: usageLogs.feature,
        creditsCost: usageLogs.creditsCost,
        metadata: usageLogs.metadata,
        createdAt: usageLogs.createdAt,
      })
      .from(usageLogs)
      .where(eq(usageLogs.userId, userId))
      .orderBy(desc(usageLogs.createdAt))
      .limit(limit);
  } catch (error) {
    console.error('Failed to fetch usage logs:', error);
    throw new Error('Unable to load usage history.', { cause: error });
  }
}

export async function listUserDocuments(userId: number) {
  try {
    return await db
      .select({
        id: generatedDocuments.id,
        title: generatedDocuments.title,
        format: generatedDocuments.format,
        sourceName: generatedDocuments.sourceName,
        content: generatedDocuments.content,
        createdAt: generatedDocuments.createdAt,
      })
      .from(generatedDocuments)
      .where(eq(generatedDocuments.userId, userId))
      .orderBy(desc(generatedDocuments.createdAt));
  } catch (error) {
    console.error('Failed to list documents:', error);
    throw new Error('Unable to load your saved documents.', { cause: error });
  }
}

export async function createGeneratedDocument(input: {
  userId: number;
  title: string;
  format: 'pdf' | 'docx' | 'csv' | 'txt' | 'pptx';
  sourceName?: string | null;
  content: string;
}) {
  try {
    const [created] = await db
      .insert(generatedDocuments)
      .values({
        userId: input.userId,
        title: input.title.trim().slice(0, 120) || 'Untitled Document',
        format: input.format,
        sourceName: input.sourceName ?? null,
        content: input.content,
      })
      .returning({
        id: generatedDocuments.id,
        title: generatedDocuments.title,
        format: generatedDocuments.format,
        sourceName: generatedDocuments.sourceName,
        content: generatedDocuments.content,
        createdAt: generatedDocuments.createdAt,
      });
    if (!created) {
      throw new Error('Document could not be saved.');
    }
    return created;
  } catch (error) {
    console.error('Failed to save generated document:', error);
    throw new Error('Unable to save your generated document.', { cause: error });
  }
}

export async function updateGeneratedDocument(
  documentId: number,
  userId: number,
  title: string,
  content: string,
) {
  try {
    const [updated] = await db
      .update(generatedDocuments)
      .set({
        title: title.trim().slice(0, 120) || 'Untitled Presentation',
        content,
      })
      .where(
        and(eq(generatedDocuments.id, documentId), eq(generatedDocuments.userId, userId)),
      )
      .returning({
        id: generatedDocuments.id,
        title: generatedDocuments.title,
        format: generatedDocuments.format,
        sourceName: generatedDocuments.sourceName,
        content: generatedDocuments.content,
        createdAt: generatedDocuments.createdAt,
      });
    return updated ?? null;
  } catch (error) {
    console.error('Failed to update document:', error);
    throw new Error('Unable to save changes right now.', { cause: error });
  }
}

export async function getOwnedDocument(documentId: number, userId: number) {
  try {
    const [row] = await db
      .select()
      .from(generatedDocuments)
      .where(
        and(eq(generatedDocuments.id, documentId), eq(generatedDocuments.userId, userId)),
      );
    return row ?? null;
  } catch (error) {
    console.error('Failed to load document:', error);
    throw new Error('Unable to load this document.', { cause: error });
  }
}

export async function deleteGeneratedDocument(documentId: number, userId: number) {
  try {
    const [deleted] = await db
      .delete(generatedDocuments)
      .where(
        and(eq(generatedDocuments.id, documentId), eq(generatedDocuments.userId, userId)),
      )
      .returning({ id: generatedDocuments.id });
    return deleted ?? null;
  } catch (error) {
    console.error('Failed to delete document:', error);
    throw new Error('Unable to delete this document.', { cause: error });
  }
}

export function deriveConversationTitle(text: string, attachmentName?: string | null): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) {
    return attachmentName ? `File: ${attachmentName.slice(0, 42)}` : 'New Conversation';
  }
  if (cleaned.length <= 46) {
    return cleaned;
  }
  const sliced = cleaned.slice(0, 46);
  const lastSpace = sliced.lastIndexOf(' ');
  return `${(lastSpace > 20 ? sliced.slice(0, lastSpace) : sliced).trim()}…`;
}
