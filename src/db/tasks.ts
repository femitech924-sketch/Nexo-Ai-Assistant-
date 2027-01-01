import { and, asc, desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import { tasks } from './schema.ts';

export type TaskPriority = 'low' | 'medium' | 'high';

function normalizePriority(raw: unknown): TaskPriority {
  if (raw === 'low' || raw === 'high') return raw;
  return 'medium';
}

export async function listUserTasks(userId: number) {
  try {
    return await db
      .select({
        id: tasks.id,
        title: tasks.title,
        priority: tasks.priority,
        dueDate: tasks.dueDate,
        completed: tasks.completed,
        createdAt: tasks.createdAt,
      })
      .from(tasks)
      .where(eq(tasks.userId, userId))
      .orderBy(asc(tasks.completed), desc(tasks.createdAt));
  } catch (error) {
    console.error('Failed to list tasks:', error);
    throw new Error('Unable to load your tasks right now.', { cause: error });
  }
}

export async function createTask(input: {
  userId: number;
  title: string;
  priority?: unknown;
  dueDate?: string | null;
}) {
  try {
    const cleanTitle = input.title.trim().slice(0, 180);
    if (!cleanTitle) {
      throw new Error('Task title cannot be empty.');
    }
    const [created] = await db
      .insert(tasks)
      .values({
        userId: input.userId,
        title: cleanTitle,
        priority: normalizePriority(input.priority),
        dueDate: input.dueDate?.trim() ? input.dueDate.trim().slice(0, 32) : null,
        completed: false,
      })
      .returning({
        id: tasks.id,
        title: tasks.title,
        priority: tasks.priority,
        dueDate: tasks.dueDate,
        completed: tasks.completed,
        createdAt: tasks.createdAt,
      });
    if (!created) {
      throw new Error('Task could not be created.');
    }
    return created;
  } catch (error) {
    console.error('Failed to create task:', error);
    throw new Error('Unable to save task right now.', { cause: error });
  }
}

export async function createTasksBatch(
  userId: number,
  items: Array<{ title: string; priority?: unknown; dueDate?: string | null }>,
) {
  const clean = items
    .map((item) => ({
      userId,
      title: item.title.trim().slice(0, 180),
      priority: normalizePriority(item.priority),
      dueDate: item.dueDate?.trim() ? item.dueDate.trim().slice(0, 32) : null,
      completed: false,
    }))
    .filter((item) => item.title.length > 0)
    .slice(0, 20);

  if (clean.length === 0) {
    return [];
  }

  try {
    return await db
      .insert(tasks)
      .values(clean)
      .returning({
        id: tasks.id,
        title: tasks.title,
        priority: tasks.priority,
        dueDate: tasks.dueDate,
        completed: tasks.completed,
        createdAt: tasks.createdAt,
      });
  } catch (error) {
    console.error('Failed to batch insert tasks:', error);
    throw new Error('Unable to save plan tasks right now.', { cause: error });
  }
}

export async function updateTask(
  taskId: number,
  userId: number,
  patch: { title?: string; priority?: unknown; dueDate?: string | null; completed?: boolean },
) {
  try {
    const updates: {
      title?: string;
      priority?: string;
      dueDate?: string | null;
      completed?: boolean;
    } = {};

    if (typeof patch.title === 'string' && patch.title.trim()) {
      updates.title = patch.title.trim().slice(0, 180);
    }
    if (patch.priority !== undefined) {
      updates.priority = normalizePriority(patch.priority);
    }
    if (patch.dueDate !== undefined) {
      updates.dueDate = patch.dueDate?.trim() ? patch.dueDate.trim().slice(0, 32) : null;
    }
    if (typeof patch.completed === 'boolean') {
      updates.completed = patch.completed;
    }

    const [updated] = await db
      .update(tasks)
      .set(updates)
      .where(and(eq(tasks.id, taskId), eq(tasks.userId, userId)))
      .returning({
        id: tasks.id,
        title: tasks.title,
        priority: tasks.priority,
        dueDate: tasks.dueDate,
        completed: tasks.completed,
        createdAt: tasks.createdAt,
      });
    return updated ?? null;
  } catch (error) {
    console.error('Failed to update task:', error);
    throw new Error('Unable to update task right now.', { cause: error });
  }
}

export async function deleteTask(taskId: number, userId: number) {
  try {
    const [deleted] = await db
      .delete(tasks)
      .where(and(eq(tasks.id, taskId), eq(tasks.userId, userId)))
      .returning({ id: tasks.id });
    return deleted ?? null;
  } catch (error) {
    console.error('Failed to delete task:', error);
    throw new Error('Unable to delete task right now.', { cause: error });
  }
}

export async function clearCompletedTasks(userId: number) {
  try {
    const deleted = await db
      .delete(tasks)
      .where(and(eq(tasks.userId, userId), eq(tasks.completed, true)))
      .returning({ id: tasks.id });
    return deleted.length;
  } catch (error) {
    console.error('Failed to clear completed tasks:', error);
    throw new Error('Unable to clear completed tasks.', { cause: error });
  }
}
