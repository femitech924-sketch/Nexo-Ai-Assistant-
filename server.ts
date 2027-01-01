import 'dotenv/config';
import express, { type Response } from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import {
  getOrCreateUser,
  getUserConversationCount,
  getUserDocumentCount,
  updateUserCustomInstructions,
  updateUserTheme,
} from './src/db/users.ts';
import {
  createConversation,
  createGeneratedDocument,
  deductCreditsAndLogUsage,
  deleteConversation,
  deleteGeneratedDocument,
  deleteMessageById,
  deriveConversationTitle,
  getConversationMessages,
  getOwnedConversation,
  getOwnedDocument,
  getUserUsageLogs,
  insertMessage,
  listUserConversations,
  listUserDocuments,
  renameConversation,
  updateConversationAfterReply,
  updateGeneratedDocument,
  updateUserMessageAndTruncateAfter,
} from './src/db/chat.ts';
import {
  buildSystemInstruction,
  buildUserContentBlocks,
  extractWebSourcesFromSteps,
  generateFollowUpSuggestions,
  getDefaultModel,
  getGeminiClient,
  mapGeminiError,
  thinkingModeToLevel,
  validateAttachment,
  type ChatAttachmentInput,
  type WebSource,
} from './src/lib/gemini.ts';
import {
  buildDocumentBuffer,
  getDocumentMimeType,
  sanitizeDownloadFilename,
  type DocumentFormat,
} from './src/lib/documents.ts';
import { isValidPresentationTheme, normalizeDeck } from './src/lib/presentations.ts';
import {
  clearCompletedTasks,
  createTask,
  createTasksBatch,
  deleteTask,
  listUserTasks,
  updateTask,
} from './src/db/tasks.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env['PORT'] ?? 3000);
const isProduction = process.env['NODE_ENV'] === 'production';

function parsePositiveId(raw: string): number | null {
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) {
    return null;
  }
  return num;
}

function writeSse(res: Response, payload: Record<string, unknown>) {
  if (!res.writableEnded) {
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  }
}

async function resolveCurrentUser(req: AuthRequest) {
  const decoded = req.user!;
  return getOrCreateUser({
    uid: decoded.uid,
    email: decoded.email ?? '',
    displayName: typeof decoded.name === 'string' ? decoded.name : null,
    photoUrl: typeof decoded.picture === 'string' ? decoded.picture : null,
  });
}

function buildTranscriptPrefix(
  priorMessages: Array<{ role: string; content: string; attachmentName: string | null }>,
): string {
  const recent = priorMessages.slice(-20);
  if (recent.length === 0) return '';
  const lines = recent.map((m) => {
    const speaker = m.role === 'user' ? 'User' : 'NEXO AI';
    const note = m.attachmentName ? ` [Attached file: ${m.attachmentName}]` : '';
    const trimmed = m.content.slice(0, 6000);
    return `${speaker}${note}:\n${trimmed}`;
  });
  return `Earlier conversation context:\n${lines.join('\n\n---\n\n')}\n\n---\n\nLatest user message:\n`;
}

async function streamGeminiReply(options: {
  res: Response;
  model: string;
  customInstructions: string;
  thinkingMode: unknown;
  webSearch: boolean;
  priorMessages: Array<{ role: string; content: string; attachmentName: string | null }>;
  promptText: string;
  attachment: ChatAttachmentInput | null;
  isClientClosed: () => boolean;
}): Promise<{ fullText: string; interactionId: string | null; sources: WebSource[] }> {
  const ai = getGeminiClient();

  const userBlocks = await buildUserContentBlocks(options.promptText, options.attachment);
  const inputPayload =
    options.priorMessages.length > 0
      ? [{ type: 'text', text: buildTranscriptPrefix(options.priorMessages) }, ...userBlocks]
      : userBlocks;

  const requestedModel = options.model || getDefaultModel();
  const effectiveModel =
    requestedModel === 'gemini-helium' ? getDefaultModel() : requestedModel;

  const params: Record<string, unknown> = {
    model: effectiveModel,
    input: inputPayload,
    system_instruction: buildSystemInstruction(options.customInstructions),
    generation_config: {
      thinking_level: thinkingModeToLevel(options.thinkingMode, Boolean(options.attachment)),
    },
    stream: true,
    store: false,
  };

  if (options.webSearch) {
    params['tools'] = [{ type: 'google_search' }];
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error('The AI service took too long to respond. Please try again.'));
    }, options.webSearch ? 18000 : 25000);
    timer.unref?.();
  });

  let stream: AsyncIterable<{
    event_type?: string;
    error?: { message?: string };
    interaction?: {
      id?: string;
      output_text?: string;
      steps?: unknown;
    };
    delta?: { type?: string; text?: string };
  }>;

  try {
    stream = (await Promise.race([
      ai.interactions.create(params as Parameters<typeof ai.interactions.create>[0]),
      timeoutPromise,
    ])) as typeof stream;
  } finally {
    if (timer) clearTimeout(timer);
  }

  let fullText = '';
  let interactionId: string | null = null;
  let sources: WebSource[] = [];

  for await (const event of stream) {
    if (options.isClientClosed()) {
      break;
    }
    if (event.event_type === 'error') {
      throw new Error(event.error?.message || 'AI stream returned an error.');
    }
    if (
      (event.event_type === 'interaction.created' ||
        event.event_type === 'interaction.completed') &&
      event.interaction?.id
    ) {
      interactionId = event.interaction.id;
    }
    if (event.event_type === 'interaction.completed' && event.interaction) {
      if (event.interaction.steps) {
        const extracted = extractWebSourcesFromSteps(event.interaction.steps);
        if (extracted.length > 0) {
          sources = extracted;
        }
      }
      if (
        !fullText &&
        typeof event.interaction.output_text === 'string' &&
        event.interaction.output_text.trim()
      ) {
        fullText = event.interaction.output_text;
        writeSse(options.res, { type: 'delta', text: fullText });
      }
    } else if (
      event.event_type === 'step.delta' &&
      event.delta?.type === 'text' &&
      event.delta.text
    ) {
      fullText += event.delta.text;
      writeSse(options.res, { type: 'delta', text: event.delta.text });
    }
  }

  return { fullText, interactionId, sources };
}

function isValidDocumentFormat(raw: unknown): raw is DocumentFormat {
  return raw === 'pdf' || raw === 'docx' || raw === 'csv' || raw === 'txt' || raw === 'pptx';
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '12mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.get('/api/me', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await resolveCurrentUser(req);
      const [conversationCount, documentCount] = await Promise.all([
        getUserConversationCount(user.id),
        getUserDocumentCount(user.id),
      ]);

      res.json({
        user: {
          id: user.id,
          email: user.email,
          displayName: user.displayName,
          photoUrl: user.photoUrl,
          plan: user.plan,
          creditsRemaining: user.creditsRemaining,
          creditsUsed: user.creditsUsed,
          themePreference: user.themePreference,
          customInstructions: user.customInstructions,
          conversationCount,
          documentCount,
          createdAt: user.createdAt,
        },
      });
    } catch (error) {
      console.error('GET /api/me failed:', error);
      const message =
        error instanceof Error ? error.message : 'Unable to load account details.';
      res.status(500).json({ error: message });
    }
  });

  app.get('/api/usage', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await resolveCurrentUser(req);
      const logs = await getUserUsageLogs(user.id, 25);
      res.json({ logs });
    } catch (error) {
      console.error('GET /api/usage failed:', error);
      const message = error instanceof Error ? error.message : 'Unable to load usage history.';
      res.status(500).json({ error: message });
    }
  });

  app.patch('/api/me/theme', requireAuth, async (req: AuthRequest, res) => {
    try {
      const theme = req.body?.theme;
      if (theme !== 'dark' && theme !== 'light') {
        res.status(400).json({ error: 'Theme must be either "dark" or "light".' });
        return;
      }

      const user = await resolveCurrentUser(req);
      const updated = await updateUserTheme(user.uid, theme);
      if (!updated) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }

      res.json({ themePreference: updated.themePreference });
    } catch (error) {
      console.error('PATCH /api/me/theme failed:', error);
      const message =
        error instanceof Error ? error.message : 'Unable to update theme preference.';
      res.status(500).json({ error: message });
    }
  });

  app.patch('/api/me/instructions', requireAuth, async (req: AuthRequest, res) => {
    try {
      const raw = typeof req.body?.customInstructions === 'string' ? req.body.customInstructions : '';
      const user = await resolveCurrentUser(req);
      const updated = await updateUserCustomInstructions(user.uid, raw);
      if (!updated) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }
      res.json({ customInstructions: updated.customInstructions });
    } catch (error) {
      console.error('PATCH /api/me/instructions failed:', error);
      const message =
        error instanceof Error ? error.message : 'Unable to save personal memory.';
      res.status(500).json({ error: message });
    }
  });

  app.get('/api/conversations', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await resolveCurrentUser(req);
      const items = await listUserConversations(user.id);
      res.json({ conversations: items });
    } catch (error) {
      console.error('GET /api/conversations failed:', error);
      const message = error instanceof Error ? error.message : 'Unable to load conversations.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/conversations', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await resolveCurrentUser(req);
      const title =
        typeof req.body?.title === 'string' && req.body.title.trim()
          ? req.body.title.trim()
          : 'New Conversation';
      const created = await createConversation(user.id, title);
      res.status(201).json({ conversation: created });
    } catch (error) {
      console.error('POST /api/conversations failed:', error);
      const message = error instanceof Error ? error.message : 'Unable to create conversation.';
      res.status(500).json({ error: message });
    }
  });

  app.get('/api/conversations/:id/messages', requireAuth, async (req: AuthRequest, res) => {
    try {
      const conversationId = parsePositiveId(req.params['id'] ?? '');
      if (!conversationId) {
        res.status(400).json({ error: 'Invalid conversation ID.' });
        return;
      }

      const user = await resolveCurrentUser(req);
      const conversation = await getOwnedConversation(conversationId, user.id);
      if (!conversation) {
        res.status(404).json({ error: 'Conversation not found.' });
        return;
      }

      const items = await getConversationMessages(conversationId);
      res.json({
        conversation: {
          id: conversation.id,
          title: conversation.title,
          model: conversation.model,
          createdAt: conversation.createdAt,
          updatedAt: conversation.updatedAt,
        },
        messages: items,
      });
    } catch (error) {
      console.error('GET /api/conversations/:id/messages failed:', error);
      const message = error instanceof Error ? error.message : 'Unable to load messages.';
      res.status(500).json({ error: message });
    }
  });

  app.patch('/api/conversations/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const conversationId = parsePositiveId(req.params['id'] ?? '');
      if (!conversationId) {
        res.status(400).json({ error: 'Invalid conversation ID.' });
        return;
      }
      const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
      if (!title) {
        res.status(400).json({ error: 'Please enter a valid conversation title.' });
        return;
      }

      const user = await resolveCurrentUser(req);
      const updated = await renameConversation(conversationId, user.id, title);
      if (!updated) {
        res.status(404).json({ error: 'Conversation not found.' });
        return;
      }

      res.json({ conversation: updated });
    } catch (error) {
      console.error('PATCH /api/conversations/:id failed:', error);
      const message = error instanceof Error ? error.message : 'Unable to rename conversation.';
      res.status(500).json({ error: message });
    }
  });

  app.delete('/api/conversations/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const conversationId = parsePositiveId(req.params['id'] ?? '');
      if (!conversationId) {
        res.status(400).json({ error: 'Invalid conversation ID.' });
        return;
      }

      const user = await resolveCurrentUser(req);
      const deleted = await deleteConversation(conversationId, user.id);
      if (!deleted) {
        res.status(404).json({ error: 'Conversation not found.' });
        return;
      }

      res.json({ deletedId: deleted.id });
    } catch (error) {
      console.error('DELETE /api/conversations/:id failed:', error);
      const message = error instanceof Error ? error.message : 'Unable to delete conversation.';
      res.status(500).json({ error: message });
    }
  });

  app.get('/api/conversations/:id/export', requireAuth, async (req: AuthRequest, res) => {
    try {
      const conversationId = parsePositiveId(req.params['id'] ?? '');
      if (!conversationId) {
        res.status(400).json({ error: 'Invalid conversation ID.' });
        return;
      }

      const formatRaw = String(req.query['format'] ?? 'pdf').toLowerCase();
      const format: 'pdf' | 'txt' = formatRaw === 'txt' ? 'txt' : 'pdf';

      const user = await resolveCurrentUser(req);
      const conversation = await getOwnedConversation(conversationId, user.id);
      if (!conversation) {
        res.status(404).json({ error: 'Conversation not found.' });
        return;
      }

      const items = await getConversationMessages(conversationId);
      if (items.length === 0) {
        res.status(400).json({ error: 'This conversation has no messages to export yet.' });
        return;
      }

      const body = items
        .map((m) => {
          const speaker = m.role === 'user' ? 'You' : 'NEXO AI';
          const stamp = new Date(m.createdAt).toLocaleString();
          const attachNote = m.attachmentName ? `\n[Attached file: ${m.attachmentName}]` : '';
          return `## ${speaker} (${stamp})${attachNote}\n\n${m.content}`;
        })
        .join('\n\n---\n\n');

      const buffer = await buildDocumentBuffer(conversation.title, body, format);
      const filename = sanitizeDownloadFilename(conversation.title, format);

      res.setHeader('Content-Type', getDocumentMimeType(format));
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Content-Length', String(buffer.length));
      res.send(buffer);
    } catch (error) {
      console.error('GET /api/conversations/:id/export failed:', error);
      res.status(500).json({ error: 'Unable to export this conversation right now.' });
    }
  });

  app.post('/api/conversations/:id/messages', requireAuth, async (req: AuthRequest, res) => {
    const conversationId = parsePositiveId(req.params['id'] ?? '');
    if (!conversationId) {
      res.status(400).json({ error: 'Invalid conversation ID.' });
      return;
    }

    const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
    const thinkingMode = req.body?.thinkingMode;
    const webSearch = Boolean(req.body?.webSearch);

    let attachment: ChatAttachmentInput | null = null;
    try {
      attachment = validateAttachment(req.body?.attachment);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid file.' });
      return;
    }

    if (!content && !attachment) {
      res.status(400).json({ error: 'Please type a message or attach a file.' });
      return;
    }

    let user;
    let conversation;
    let priorMessages;
    try {
      user = await resolveCurrentUser(req);
      if (user.creditsRemaining <= 0) {
        res.status(402).json({
          error: 'You have used all available credits. Upgrade options arrive in Phase 10.',
        });
        return;
      }
      conversation = await getOwnedConversation(conversationId, user.id);
      if (!conversation) {
        res.status(404).json({ error: 'Conversation not found.' });
        return;
      }
      priorMessages = await getConversationMessages(conversationId);
    } catch (error) {
      console.error('Pre-stream validation failed:', error);
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Unable to send message right now.',
      });
      return;
    }

    const displayUserText =
      content || (attachment ? `Please analyze the attached file: ${attachment.name}` : '');

    let savedUserMessage;
    try {
      savedUserMessage = await insertMessage({
        conversationId,
        role: 'user',
        content: displayUserText,
        attachmentName: attachment?.name ?? null,
        attachmentMimeType: attachment?.mimeType ?? null,
      });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Unable to save your message.',
      });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();
    res.write(': ok\n\n');

    let clientClosed = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        clientClosed = true;
      }
    });

    writeSse(res, { type: 'user_message', message: savedUserMessage });

    try {
      const { fullText, interactionId, sources } = await streamGeminiReply({
        res,
        model: conversation.model || getDefaultModel(),
        customInstructions: user.customInstructions,
        thinkingMode,
        webSearch,
        priorMessages,
        promptText: content,
        attachment,
        isClientClosed: () => clientClosed,
      });

      const assistantText = fullText.trim();
      if (!assistantText) {
        if (!clientClosed) {
          writeSse(res, {
            type: 'error',
            error: 'No response was returned. Please try again.',
          });
        }
        res.end();
        return;
      }

      const followUps = clientClosed
        ? []
        : await generateFollowUpSuggestions(displayUserText, assistantText);

      const savedAssistantMessage = await insertMessage({
        conversationId,
        role: 'assistant',
        content: assistantText,
        sourcesJson: sources.length > 0 ? JSON.stringify(sources) : null,
        followUpsJson: followUps.length > 0 ? JSON.stringify(followUps) : null,
      });

      const shouldAutoTitle =
        priorMessages.length === 0 && conversation.title === 'New Conversation';
      const nextTitle = shouldAutoTitle
        ? deriveConversationTitle(displayUserText, attachment?.name)
        : undefined;

      const updatedConv = await updateConversationAfterReply(
        conversationId,
        user.id,
        interactionId,
        nextTitle,
      );

      const creditState = await deductCreditsAndLogUsage(
        user.id,
        'chat',
        1,
        nextTitle || conversation.title,
      );

      writeSse(res, {
        type: 'done',
        message: savedAssistantMessage,
        conversationTitle: updatedConv?.title ?? conversation.title,
        conversationUpdatedAt: updatedConv?.updatedAt ?? new Date().toISOString(),
        creditsRemaining: creditState?.creditsRemaining ?? user.creditsRemaining,
        creditsUsed: creditState?.creditsUsed ?? user.creditsUsed,
      });
      res.end();
    } catch (error) {
      console.error('Streaming AI reply failed:', error);
      writeSse(res, {
        type: 'error',
        error: mapGeminiError(error, { webSearch }),
      });
      res.end();
    }
  });

  app.put(
    '/api/conversations/:id/messages/:messageId',
    requireAuth,
    async (req: AuthRequest, res) => {
      const conversationId = parsePositiveId(req.params['id'] ?? '');
      const messageId = parsePositiveId(req.params['messageId'] ?? '');
      if (!conversationId || !messageId) {
        res.status(400).json({ error: 'Invalid message ID.' });
        return;
      }

      const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
      const thinkingMode = req.body?.thinkingMode;
      const webSearch = Boolean(req.body?.webSearch);
      if (!content) {
        res.status(400).json({ error: 'Message content cannot be empty.' });
        return;
      }

      let user;
      let conversation;
      let updatedUserMessage;
      let priorBeforeEdited;
      try {
        user = await resolveCurrentUser(req);
        if (user.creditsRemaining <= 0) {
          res.status(402).json({
            error: 'You have used all available credits. Upgrade options arrive in Phase 10.',
          });
          return;
        }
        conversation = await getOwnedConversation(conversationId, user.id);
        if (!conversation) {
          res.status(404).json({ error: 'Conversation not found.' });
          return;
        }
        const existingMessages = await getConversationMessages(conversationId);
        const targetIndex = existingMessages.findIndex(
          (m) => m.id === messageId && m.role === 'user',
        );
        if (targetIndex === -1) {
          res.status(404).json({ error: 'Message not found.' });
          return;
        }
        priorBeforeEdited = existingMessages.slice(0, targetIndex);
        updatedUserMessage = await updateUserMessageAndTruncateAfter(
          conversationId,
          messageId,
          content,
        );
        if (!updatedUserMessage) {
          res.status(404).json({ error: 'Message could not be updated.' });
          return;
        }
      } catch (error) {
        console.error('Edit message validation failed:', error);
        res.status(500).json({
          error: error instanceof Error ? error.message : 'Unable to edit message.',
        });
        return;
      }

      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders();
      res.write(': ok\n\n');

      let clientClosed = false;
      res.on('close', () => {
        if (!res.writableEnded) {
          clientClosed = true;
        }
      });

      writeSse(res, { type: 'user_message', message: updatedUserMessage });

      try {
        const { fullText, interactionId, sources } = await streamGeminiReply({
          res,
          model: conversation.model || getDefaultModel(),
          customInstructions: user.customInstructions,
          thinkingMode,
          webSearch,
          priorMessages: priorBeforeEdited,
          promptText: content,
          attachment: null,
          isClientClosed: () => clientClosed,
        });

        const assistantText = fullText.trim();
        if (!assistantText) {
          if (!clientClosed) {
            writeSse(res, {
              type: 'error',
              error: 'No response was returned. Please try again.',
            });
          }
          res.end();
          return;
        }

        const followUps = clientClosed
          ? []
          : await generateFollowUpSuggestions(content, assistantText);

        const savedAssistantMessage = await insertMessage({
          conversationId,
          role: 'assistant',
          content: assistantText,
          sourcesJson: sources.length > 0 ? JSON.stringify(sources) : null,
          followUpsJson: followUps.length > 0 ? JSON.stringify(followUps) : null,
        });

        const updatedConv = await updateConversationAfterReply(
          conversationId,
          user.id,
          interactionId,
        );

        const creditState = await deductCreditsAndLogUsage(
          user.id,
          'chat',
          1,
          `Edited: ${conversation.title}`,
        );

        writeSse(res, {
          type: 'done',
          message: savedAssistantMessage,
          conversationTitle: updatedConv?.title ?? conversation.title,
          conversationUpdatedAt: updatedConv?.updatedAt ?? new Date().toISOString(),
          creditsRemaining: creditState?.creditsRemaining ?? user.creditsRemaining,
          creditsUsed: creditState?.creditsUsed ?? user.creditsUsed,
        });
        res.end();
      } catch (error) {
        console.error('Streaming edit reply failed:', error);
        writeSse(res, {
          type: 'error',
          error: mapGeminiError(error, { webSearch }),
        });
        res.end();
      }
    },
  );

  app.post('/api/conversations/:id/regenerate', requireAuth, async (req: AuthRequest, res) => {
    const conversationId = parsePositiveId(req.params['id'] ?? '');
    if (!conversationId) {
      res.status(400).json({ error: 'Invalid conversation ID.' });
      return;
    }

    const thinkingMode = req.body?.thinkingMode;
    const webSearch = Boolean(req.body?.webSearch);

    let user;
    let conversation;
    let allMessages;
    try {
      user = await resolveCurrentUser(req);
      if (user.creditsRemaining <= 0) {
        res.status(402).json({
          error: 'You have used all available credits. Upgrade options arrive in Phase 10.',
        });
        return;
      }
      conversation = await getOwnedConversation(conversationId, user.id);
      if (!conversation) {
        res.status(404).json({ error: 'Conversation not found.' });
        return;
      }
      allMessages = await getConversationMessages(conversationId);
    } catch (error) {
      console.error('Regenerate validation failed:', error);
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Unable to regenerate response.',
      });
      return;
    }

    if (allMessages.length === 0) {
      res.status(400).json({ error: 'There is no message to regenerate yet.' });
      return;
    }

    const lastMessage = allMessages[allMessages.length - 1];
    let removedAssistantId: number | null = null;
    let messagesUpToUser = allMessages;

    if (lastMessage && lastMessage.role === 'assistant') {
      removedAssistantId = lastMessage.id;
      messagesUpToUser = allMessages.slice(0, -1);
    }

    const lastUserMessage = messagesUpToUser[messagesUpToUser.length - 1];
    if (!lastUserMessage || lastUserMessage.role !== 'user') {
      res.status(400).json({ error: 'Could not locate your last prompt to regenerate.' });
      return;
    }

    const priorBeforeLastUser = messagesUpToUser.slice(0, -1);

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();
    res.write(': ok\n\n');

    let clientClosed = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        clientClosed = true;
      }
    });

    try {
      const { fullText, interactionId, sources } = await streamGeminiReply({
        res,
        model: conversation.model || getDefaultModel(),
        customInstructions: user.customInstructions,
        thinkingMode,
        webSearch,
        priorMessages: priorBeforeLastUser,
        promptText: lastUserMessage.content,
        attachment: null,
        isClientClosed: () => clientClosed,
      });

      const assistantText = fullText.trim();
      if (!assistantText) {
        if (!clientClosed) {
          writeSse(res, {
            type: 'error',
            error: 'No response was returned. Please try again.',
          });
        }
        res.end();
        return;
      }

      if (removedAssistantId) {
        await deleteMessageById(removedAssistantId, conversationId);
      }

      const followUps = clientClosed
        ? []
        : await generateFollowUpSuggestions(lastUserMessage.content, assistantText);

      const savedAssistantMessage = await insertMessage({
        conversationId,
        role: 'assistant',
        content: assistantText,
        sourcesJson: sources.length > 0 ? JSON.stringify(sources) : null,
        followUpsJson: followUps.length > 0 ? JSON.stringify(followUps) : null,
      });

      const updatedConv = await updateConversationAfterReply(
        conversationId,
        user.id,
        interactionId,
      );

      const creditState = await deductCreditsAndLogUsage(
        user.id,
        'chat',
        1,
        `Regenerated: ${conversation.title}`,
      );

      writeSse(res, {
        type: 'done',
        message: savedAssistantMessage,
        conversationTitle: updatedConv?.title ?? conversation.title,
        conversationUpdatedAt: updatedConv?.updatedAt ?? new Date().toISOString(),
        creditsRemaining: creditState?.creditsRemaining ?? user.creditsRemaining,
        creditsUsed: creditState?.creditsUsed ?? user.creditsUsed,
      });
      res.end();
    } catch (error) {
      console.error('Streaming regenerate failed:', error);
      writeSse(res, {
        type: 'error',
        error: mapGeminiError(error, { webSearch }),
      });
      res.end();
    }
  });

  // ---------------- DOCUMENT STUDIO API ----------------

  app.get('/api/documents', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await resolveCurrentUser(req);
      const documents = await listUserDocuments(user.id);
      res.json({ documents });
    } catch (error) {
      console.error('GET /api/documents failed:', error);
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Unable to load documents.',
      });
    }
  });

  app.post('/api/documents/analyze', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await resolveCurrentUser(req);
      if (user.creditsRemaining <= 0) {
        res.status(402).json({
          error: 'You have used all available credits. Upgrade options arrive in Phase 10.',
        });
        return;
      }

      let attachment: ChatAttachmentInput | null = null;
      try {
        attachment = validateAttachment(req.body?.attachment);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid file.' });
        return;
      }
      if (!attachment) {
        res.status(400).json({ error: 'Please upload a PDF, DOCX, TXT, CSV, or image file.' });
        return;
      }

      const mode = typeof req.body?.mode === 'string' ? req.body.mode : 'summarize';
      const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';

      let instructionPrompt =
        'Provide a clear, well-structured summary of this document including its main purpose, key sections, and important details.';
      if (mode === 'key_points') {
        instructionPrompt =
          'Extract the most important key points, facts, numbers, and takeaways from this document as a concise bullet list.';
      } else if (mode === 'action_items') {
        instructionPrompt =
          'Identify all action items, tasks, deadlines, decisions, and next steps mentioned in this document.';
      } else if (mode === 'qa') {
        if (!question) {
          res.status(400).json({ error: 'Please type your question about the document.' });
          return;
        }
        instructionPrompt = `Answer the following question accurately using ONLY the contents of this uploaded document. If the answer is not found in the document, state that clearly.\n\nQuestion: ${question}`;
      }

      const blocks = await buildUserContentBlocks(instructionPrompt, attachment);
      const ai = getGeminiClient();

      const interaction = await ai.interactions.create({
        model: getDefaultModel(),
        input: blocks as Parameters<typeof ai.interactions.create>[0]['input'],
        system_instruction: buildSystemInstruction(user.customInstructions),
        generation_config: { thinking_level: 'low' },
        store: false,
      });

      const resultText = interaction.output_text?.trim();
      if (!resultText) {
        res.status(502).json({ error: 'Could not extract an answer from this document.' });
        return;
      }

      const creditState = await deductCreditsAndLogUsage(
        user.id,
        'document',
        1,
        `Analyzed: ${attachment.name}`,
      );

      res.json({
        result: resultText,
        sourceName: attachment.name,
        creditsRemaining: creditState?.creditsRemaining ?? user.creditsRemaining,
        creditsUsed: creditState?.creditsUsed ?? user.creditsUsed,
      });
    } catch (error) {
      console.error('POST /api/documents/analyze failed:', error);
      res.status(500).json({ error: mapGeminiError(error) });
    }
  });

  app.post('/api/documents/generate', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await resolveCurrentUser(req);
      if (user.creditsRemaining < 2) {
        res.status(402).json({
          error: 'Generating a formatted document requires 2 credits.',
        });
        return;
      }

      const formatRaw = req.body?.format;
      if (!isValidDocumentFormat(formatRaw)) {
        res.status(400).json({ error: 'Format must be pdf, docx, csv, or txt.' });
        return;
      }

      const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
      const titleInput = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
      if (!prompt) {
        res.status(400).json({ error: 'Please describe the document you want NEXO AI to create.' });
        return;
      }

      let attachment: ChatAttachmentInput | null = null;
      if (req.body?.attachment) {
        try {
          attachment = validateAttachment(req.body.attachment);
        } catch (err) {
          res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid file.' });
          return;
        }
      }

      const formatInstructions =
        formatRaw === 'csv'
          ? 'Return ONLY valid raw CSV data (with a header row on line 1, comma-separated values, double-quoting any field containing commas or quotes). Do NOT include markdown code fences, commentary, or introductory text.'
          : 'Write clean, well-structured professional document text using simple Markdown headings (#, ##, ###), paragraphs, and - bullet points where helpful. Do NOT include any preamble like "Sure, here is your document."';

      const docPrompt = `${titleInput ? `Document Title: ${titleInput}\n` : ''}Task: Create a complete, ready-to-use ${formatRaw.toUpperCase()} document based on the request below.\n\nRequest:\n${prompt}\n\nFormatting rules:\n${formatInstructions}`;

      const blocks = await buildUserContentBlocks(docPrompt, attachment);
      const ai = getGeminiClient();

      const interaction = await ai.interactions.create({
        model: getDefaultModel(),
        input: blocks as Parameters<typeof ai.interactions.create>[0]['input'],
        system_instruction: buildSystemInstruction(user.customInstructions),
        generation_config: { thinking_level: 'low' },
        store: false,
      });

      let generatedText = interaction.output_text?.trim() ?? '';
      if (!generatedText) {
        res.status(502).json({ error: 'Could not generate document content. Please try again.' });
        return;
      }

      if (formatRaw === 'csv') {
        generatedText = generatedText
          .replace(/^```(?:csv)?\s*/i, '')
          .replace(/\s*```$/i, '')
          .trim();
      }

      const docTitle = titleInput || deriveConversationTitle(prompt, attachment?.name);

      const savedDoc = await createGeneratedDocument({
        userId: user.id,
        title: docTitle,
        format: formatRaw,
        sourceName: attachment?.name ?? null,
        content: generatedText,
      });

      const creditState = await deductCreditsAndLogUsage(
        user.id,
        'document',
        2,
        `Generated ${formatRaw.toUpperCase()}: ${docTitle}`,
      );

      res.status(201).json({
        document: savedDoc,
        creditsRemaining: creditState?.creditsRemaining ?? user.creditsRemaining,
        creditsUsed: creditState?.creditsUsed ?? user.creditsUsed,
      });
    } catch (error) {
      console.error('POST /api/documents/generate failed:', error);
      res.status(500).json({ error: mapGeminiError(error) });
    }
  });

  app.get('/api/documents/:id/download', requireAuth, async (req: AuthRequest, res) => {
    try {
      const documentId = parsePositiveId(req.params['id'] ?? '');
      if (!documentId) {
        res.status(400).json({ error: 'Invalid document ID.' });
        return;
      }

      const user = await resolveCurrentUser(req);
      const doc = await getOwnedDocument(documentId, user.id);
      if (!doc) {
        res.status(404).json({ error: 'Document not found.' });
        return;
      }

      const format: DocumentFormat = isValidDocumentFormat(doc.format) ? doc.format : 'txt';
      const buffer = await buildDocumentBuffer(doc.title, doc.content, format);
      const filename = sanitizeDownloadFilename(doc.title, format);

      res.setHeader('Content-Type', getDocumentMimeType(format));
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Content-Length', String(buffer.length));
      res.send(buffer);
    } catch (error) {
      console.error('GET /api/documents/:id/download failed:', error);
      res.status(500).json({ error: 'Unable to build download file right now.' });
    }
  });

  app.delete('/api/documents/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const documentId = parsePositiveId(req.params['id'] ?? '');
      if (!documentId) {
        res.status(400).json({ error: 'Invalid document ID.' });
        return;
      }

      const user = await resolveCurrentUser(req);
      const deleted = await deleteGeneratedDocument(documentId, user.id);
      if (!deleted) {
        res.status(404).json({ error: 'Document not found.' });
        return;
      }

      res.json({ deletedId: deleted.id });
    } catch (error) {
      console.error('DELETE /api/documents/:id failed:', error);
      res.status(500).json({ error: 'Unable to delete this document.' });
    }
  });

  app.post('/api/documents/save', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await resolveCurrentUser(req);
      const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
      const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
      const formatRaw = req.body?.format;
      const format: 'pdf' | 'docx' | 'txt' =
        formatRaw === 'pdf' || formatRaw === 'docx' || formatRaw === 'txt' ? formatRaw : 'txt';
      const sourceName =
        typeof req.body?.sourceName === 'string' ? req.body.sourceName.trim().slice(0, 80) : 'Writing Studio';

      if (!content) {
        res.status(400).json({ error: 'Nothing to save yet.' });
        return;
      }

      const savedDoc = await createGeneratedDocument({
        userId: user.id,
        title: title || deriveConversationTitle(content),
        format,
        sourceName,
        content,
      });

      res.status(201).json({ document: savedDoc });
    } catch (error) {
      console.error('POST /api/documents/save failed:', error);
      res.status(500).json({ error: 'Unable to save this draft to your documents.' });
    }
  });

  // ---------------- WRITING & SEO STUDIO API ----------------

  app.post('/api/writing/generate', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await resolveCurrentUser(req);
      if (user.creditsRemaining <= 0) {
        res.status(402).json({
          error: 'You have used all available credits.',
        });
        return;
      }

      const template = typeof req.body?.template === 'string' ? req.body.template : 'email';
      const tone = typeof req.body?.tone === 'string' ? req.body.tone.trim().slice(0, 40) : 'Professional';
      const language = typeof req.body?.language === 'string' ? req.body.language.trim().slice(0, 40) : 'English';
      const length = typeof req.body?.length === 'string' ? req.body.length.trim().slice(0, 30) : 'Medium';
      const brief = typeof req.body?.brief === 'string' ? req.body.brief.trim() : '';

      if (!brief) {
        res.status(400).json({ error: 'Please enter a short description of what you want to write.' });
        return;
      }

      const templateLabels: Record<string, string> = {
        email: 'a ready-to-send email (include a clear Subject line, greeting, body, and sign-off)',
        letter: 'a formal, well-formatted letter',
        article: 'a clear, engaging blog article with headings and subheadings',
        proposal: 'a persuasive business proposal with Overview, Scope, Timeline, and Next Steps',
        social: '3 ready-to-post social media captions with clean hashtags (separate clearly)',
        marketing: 'high-converting marketing copy with headline, value points, and call-to-action',
        cv: 'a polished professional CV / cover letter section tailored to the goal',
        custom: 'well-structured written content matching the user request',
      };

      const lengthGuide =
        length === 'Short'
          ? 'Keep it concise and punchy (under 180 words).'
          : length === 'Detailed'
            ? 'Make it thorough and comprehensive (500–850 words where appropriate).'
            : 'Aim for a balanced, practical length (220–420 words).';

      const prompt = `Write ${templateLabels[template] ?? templateLabels['custom']}.
Tone: ${tone}
Language: ${language}
Length guidance: ${lengthGuide}

User brief:
${brief.slice(0, 4000)}

Output rules:
- Output ONLY the finished piece in clean Markdown so the user can copy, edit, or export it immediately.
- Do NOT include intro chatter like "Here is your draft."`;

      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: getDefaultModel(),
        input: prompt,
        system_instruction: buildSystemInstruction(user.customInstructions),
        generation_config: { thinking_level: 'low' },
        store: false,
      });

      const content = interaction.output_text?.trim() ?? '';
      if (!content) {
        res.status(502).json({ error: 'Could not generate your draft. Please try again.' });
        return;
      }

      const creditState = await deductCreditsAndLogUsage(
        user.id,
        'writing',
        1,
        `Drafted ${template}: ${deriveConversationTitle(brief)}`,
      );

      res.json({
        content,
        creditsRemaining: creditState?.creditsRemaining ?? user.creditsRemaining,
        creditsUsed: creditState?.creditsUsed ?? user.creditsUsed,
      });
    } catch (error) {
      console.error('POST /api/writing/generate failed:', error);
      res.status(500).json({ error: mapGeminiError(error) });
    }
  });

  app.post('/api/writing/improve', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await resolveCurrentUser(req);
      if (user.creditsRemaining <= 0) {
        res.status(402).json({
          error: 'You have used all available credits.',
        });
        return;
      }

      const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      const action = typeof req.body?.action === 'string' ? req.body.action : 'grammar';
      const targetLanguage =
        typeof req.body?.targetLanguage === 'string'
          ? req.body.targetLanguage.trim().slice(0, 40)
          : 'French';

      if (!text) {
        res.status(400).json({ error: 'Please paste the text you want to improve.' });
        return;
      }
      if (text.length > 10000) {
        res.status(400).json({ error: 'Text is too long. Please keep it under 10,000 characters.' });
        return;
      }

      const actionPrompts: Record<string, string> = {
        grammar: 'Fix all grammar, spelling, punctuation, and phrasing issues while keeping the original meaning and voice.',
        rewrite: 'Rewrite this text so it flows more clearly, naturally, and persuasively while keeping every important fact.',
        shorten: 'Make this text significantly shorter, tighter, and easier to scan without losing the core message.',
        expand: 'Expand this text with clearer detail, smoother transitions, and stronger supporting explanations.',
        professional: 'Rewrite this text in a confident, polished, executive-ready professional tone.',
        translate: `Translate this text accurately and naturally into ${targetLanguage}, preserving formatting and meaning.`,
      };

      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: getDefaultModel(),
        input: `Task: ${actionPrompts[action] ?? actionPrompts['grammar']}\n\nOriginal text:\n${text}`,
        system_instruction:
          'You are a careful editor. Return the requested JSON containing revisedText (the improved text ONLY) and summaryOfChanges (a short 1-sentence summary of what changed).',
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              revisedText: { type: 'string' },
              summaryOfChanges: { type: 'string' },
            },
            required: ['revisedText', 'summaryOfChanges'],
          },
        },
        store: false,
      });

      const raw = interaction.output_text?.trim();
      if (!raw) {
        res.status(502).json({ error: 'Could not revise your text right now.' });
        return;
      }

      const parsed = JSON.parse(raw) as { revisedText?: string; summaryOfChanges?: string };
      const revisedText = typeof parsed.revisedText === 'string' ? parsed.revisedText.trim() : '';
      const summaryOfChanges =
        typeof parsed.summaryOfChanges === 'string' ? parsed.summaryOfChanges.trim() : 'Updated phrasing and clarity.';

      if (!revisedText) {
        res.status(502).json({ error: 'No revised text was returned. Please try again.' });
        return;
      }

      const creditState = await deductCreditsAndLogUsage(
        user.id,
        'writing',
        1,
        action === 'translate' ? `Translated to ${targetLanguage}` : `Improved (${action})`,
      );

      res.json({
        originalText: text,
        revisedText,
        summaryOfChanges,
        creditsRemaining: creditState?.creditsRemaining ?? user.creditsRemaining,
        creditsUsed: creditState?.creditsUsed ?? user.creditsUsed,
      });
    } catch (error) {
      console.error('POST /api/writing/improve failed:', error);
      res.status(500).json({ error: mapGeminiError(error) });
    }
  });

  app.post('/api/writing/seo-optimize', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await resolveCurrentUser(req);
      if (user.creditsRemaining <= 0) {
        res.status(402).json({
          error: 'You have used all available credits.',
        });
        return;
      }

      const keyword = typeof req.body?.keyword === 'string' ? req.body.keyword.trim().slice(0, 100) : '';
      const seoTitle = typeof req.body?.seoTitle === 'string' ? req.body.seoTitle.trim().slice(0, 200) : '';
      const metaDescription =
        typeof req.body?.metaDescription === 'string'
          ? req.body.metaDescription.trim().slice(0, 400)
          : '';
      const body = typeof req.body?.body === 'string' ? req.body.body.trim().slice(0, 8000) : '';

      if (!keyword && !seoTitle && !body) {
        res.status(400).json({ error: 'Enter a focus keyword, title, or content so NEXO AI can optimize it.' });
        return;
      }

      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: getDefaultModel(),
        input: `Optimize the following page for search engines and human readability.

Focus keyword: ${keyword || '(none provided — infer best one from content)'}
Current SEO title: ${seoTitle || '(missing)'}
Current meta description: ${metaDescription || '(missing)'}
Content excerpt:
${body || '(no body text provided)'}

Requirements:
- seoTitle: compelling, natural, 45–58 characters, includes focus keyword near the start.
- metaDescription: persuasive with a subtle call to action, 135–155 characters, includes focus keyword.
- suggestedHeadings: 3 concise H2 subheading ideas.
- improvements: 3–5 specific, practical tips to improve ranking and readability.`,
        system_instruction: 'Return crisp, accurate SEO recommendations in the requested JSON format only.',
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              seoTitle: { type: 'string' },
              metaDescription: { type: 'string' },
              suggestedHeadings: { type: 'array', items: { type: 'string' } },
              improvements: { type: 'array', items: { type: 'string' } },
            },
            required: ['seoTitle', 'metaDescription', 'suggestedHeadings', 'improvements'],
          },
        },
        store: false,
      });

      const raw = interaction.output_text?.trim();
      if (!raw) {
        res.status(502).json({ error: 'Could not generate SEO suggestions right now.' });
        return;
      }

      const parsed = JSON.parse(raw) as {
        seoTitle?: string;
        metaDescription?: string;
        suggestedHeadings?: string[];
        improvements?: string[];
      };

      const creditState = await deductCreditsAndLogUsage(
        user.id,
        'seo',
        1,
        `SEO optimize: ${keyword || seoTitle || 'page draft'}`,
      );

      res.json({
        suggestion: {
          seoTitle: String(parsed.seoTitle ?? '').trim(),
          metaDescription: String(parsed.metaDescription ?? '').trim(),
          suggestedHeadings: Array.isArray(parsed.suggestedHeadings)
            ? parsed.suggestedHeadings.map(String).slice(0, 5)
            : [],
          improvements: Array.isArray(parsed.improvements)
            ? parsed.improvements.map(String).slice(0, 6)
            : [],
        },
        creditsRemaining: creditState?.creditsRemaining ?? user.creditsRemaining,
        creditsUsed: creditState?.creditsUsed ?? user.creditsUsed,
      });
    } catch (error) {
      console.error('POST /api/writing/seo-optimize failed:', error);
      res.status(500).json({ error: mapGeminiError(error) });
    }
  });

  // ---------------- PRESENTATION STUDIO API ----------------

  app.post('/api/presentations/generate', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await resolveCurrentUser(req);
      if (user.creditsRemaining < 2) {
        res.status(402).json({
          error: 'Creating a presentation deck requires 2 credits.',
        });
        return;
      }

      const topic = typeof req.body?.topic === 'string' ? req.body.topic.trim() : '';
      const audience =
        typeof req.body?.audience === 'string' && req.body.audience.trim()
          ? req.body.audience.trim().slice(0, 80)
          : 'Business Audience';
      const slideCountRaw = Number(req.body?.slideCount ?? 6);
      const slideCount = Math.min(12, Math.max(4, Number.isFinite(slideCountRaw) ? Math.round(slideCountRaw) : 6));
      const theme = isValidPresentationTheme(req.body?.theme) ? req.body.theme : 'midnight';

      if (!topic) {
        res.status(400).json({ error: 'Please describe the topic for your presentation.' });
        return;
      }

      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: getDefaultModel(),
        input: `Create a compelling, ready-to-present ${slideCount}-slide PowerPoint deck.

Topic & details: ${topic.slice(0, 3000)}
Audience / Goal: ${audience}

Rules:
- Generate EXACTLY ${slideCount} slides.
- Slide 1 must use layout "title" with a crisp deckTitle and short subtitle in bullets[0].
- Vary subsequent slide layouts between "bullets", "two_column" (4 or 6 short bullets), and at most one "quote" slide (quote text in bullets[0], attribution/source in bullets[1]).
- Keep bullets punchy and presentation-ready (max 14 words each, 3–6 bullets per content slide).
- Include helpful speakerNotes for every slide so the presenter knows what to say.`,
        system_instruction: `${buildSystemInstruction(user.customInstructions)}\n\nReturn strictly valid JSON matching the requested presentation schema.`,
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              deckTitle: { type: 'string' },
              subtitle: { type: 'string' },
              slides: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    title: { type: 'string' },
                    layout: { type: 'string', enum: ['title', 'bullets', 'two_column', 'quote'] },
                    bullets: { type: 'array', items: { type: 'string' } },
                    speakerNotes: { type: 'string' },
                  },
                  required: ['title', 'layout', 'bullets', 'speakerNotes'],
                },
              },
            },
            required: ['deckTitle', 'subtitle', 'slides'],
          },
        },
        store: false,
      });

      const raw = interaction.output_text?.trim();
      if (!raw) {
        res.status(502).json({ error: 'Could not generate slides right now. Please try again.' });
        return;
      }

      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const deck = normalizeDeck({ ...parsed, audience, theme }, deriveConversationTitle(topic));

      const savedDoc = await createGeneratedDocument({
        userId: user.id,
        title: deck.deckTitle,
        format: 'pptx',
        sourceName: audience,
        content: JSON.stringify(deck),
      });

      const creditState = await deductCreditsAndLogUsage(
        user.id,
        'presentation',
        2,
        `Deck (${deck.slides.length} slides): ${deck.deckTitle}`,
      );

      res.status(201).json({
        document: savedDoc,
        deck,
        creditsRemaining: creditState?.creditsRemaining ?? user.creditsRemaining,
        creditsUsed: creditState?.creditsUsed ?? user.creditsUsed,
      });
    } catch (error) {
      console.error('POST /api/presentations/generate failed:', error);
      res.status(500).json({ error: mapGeminiError(error) });
    }
  });

  app.patch('/api/presentations/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const documentId = parsePositiveId(req.params['id'] ?? '');
      if (!documentId) {
        res.status(400).json({ error: 'Invalid presentation ID.' });
        return;
      }

      const user = await resolveCurrentUser(req);
      const existing = await getOwnedDocument(documentId, user.id);
      if (!existing || existing.format !== 'pptx') {
        res.status(404).json({ error: 'Presentation not found.' });
        return;
      }

      const deck = normalizeDeck(req.body?.deck, existing.title);
      const updated = await updateGeneratedDocument(
        documentId,
        user.id,
        deck.deckTitle,
        JSON.stringify(deck),
      );

      if (!updated) {
        res.status(404).json({ error: 'Presentation could not be updated.' });
        return;
      }

      res.json({ document: updated, deck });
    } catch (error) {
      console.error('PATCH /api/presentations/:id failed:', error);
      res.status(500).json({ error: 'Unable to save presentation changes.' });
    }
  });

  // ---------------- PRODUCTIVITY TOOLS & TASKS API ----------------

  app.post('/api/tools/summarize', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await resolveCurrentUser(req);
      if (user.creditsRemaining <= 0) {
        res.status(402).json({ error: 'You have used all available credits.' });
        return;
      }

      const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      const style = typeof req.body?.style === 'string' ? req.body.style : 'short';
      if (!text) {
        res.status(400).json({ error: 'Please paste the text you want to summarize.' });
        return;
      }

      const stylePrompts: Record<string, string> = {
        short: 'Write a crisp, clear 1-paragraph summary (4–6 sentences) capturing only the core message.',
        bullets: 'Summarize the most important points as 5–8 clean, scannable bullet points.',
        executive: 'Write an executive summary with short sections: Overview, Key Findings, and Recommended Next Steps.',
        simple: 'Explain the main idea in very simple, everyday plain language anyone can understand quickly.',
      };

      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: getDefaultModel(),
        input: `${stylePrompts[style] ?? stylePrompts['short']}\n\nText to summarize:\n${text.slice(0, 12000)}`,
        system_instruction: `${buildSystemInstruction(user.customInstructions)}\n\nOutput only the summary with no preamble.`,
        generation_config: { thinking_level: 'low' },
        store: false,
      });

      const summary = interaction.output_text?.trim() ?? '';
      if (!summary) {
        res.status(502).json({ error: 'Could not summarize this text right now.' });
        return;
      }

      const creditState = await deductCreditsAndLogUsage(
        user.id,
        'tools',
        1,
        `Summarized (${style})`,
      );

      res.json({
        summary,
        creditsRemaining: creditState?.creditsRemaining ?? user.creditsRemaining,
        creditsUsed: creditState?.creditsUsed ?? user.creditsUsed,
      });
    } catch (error) {
      console.error('POST /api/tools/summarize failed:', error);
      res.status(500).json({ error: mapGeminiError(error) });
    }
  });

  app.post('/api/tools/translate', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await resolveCurrentUser(req);
      if (user.creditsRemaining <= 0) {
        res.status(402).json({ error: 'You have used all available credits.' });
        return;
      }

      const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      const sourceLanguage =
        typeof req.body?.sourceLanguage === 'string'
          ? req.body.sourceLanguage.trim().slice(0, 40)
          : 'Auto-detect';
      const targetLanguage =
        typeof req.body?.targetLanguage === 'string'
          ? req.body.targetLanguage.trim().slice(0, 40)
          : 'French';
      const tone =
        typeof req.body?.tone === 'string' ? req.body.tone.trim().slice(0, 30) : 'Natural';

      if (!text) {
        res.status(400).json({ error: 'Please enter text to translate.' });
        return;
      }

      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: getDefaultModel(),
        input: `Translate the text below from ${sourceLanguage} into ${targetLanguage} using a ${tone} tone. Preserve line breaks and formatting. Return ONLY the translated text.\n\nText:\n${text.slice(0, 10000)}`,
        system_instruction: 'You are an accurate multilingual translator. Output ONLY the final translation.',
        generation_config: { thinking_level: 'low' },
        store: false,
      });

      const translation = interaction.output_text?.trim() ?? '';
      if (!translation) {
        res.status(502).json({ error: 'Could not translate this text right now.' });
        return;
      }

      const creditState = await deductCreditsAndLogUsage(
        user.id,
        'tools',
        1,
        `Translated to ${targetLanguage}`,
      );

      res.json({
        translation,
        creditsRemaining: creditState?.creditsRemaining ?? user.creditsRemaining,
        creditsUsed: creditState?.creditsUsed ?? user.creditsUsed,
      });
    } catch (error) {
      console.error('POST /api/tools/translate failed:', error);
      res.status(500).json({ error: mapGeminiError(error) });
    }
  });

  app.post('/api/tools/plan', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await resolveCurrentUser(req);
      if (user.creditsRemaining <= 0) {
        res.status(402).json({ error: 'You have used all available credits.' });
        return;
      }

      const goal = typeof req.body?.goal === 'string' ? req.body.goal.trim() : '';
      const timeframe =
        typeof req.body?.timeframe === 'string' && req.body.timeframe.trim()
          ? req.body.timeframe.trim().slice(0, 40)
          : '1 week';
      const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, 1000) : '';

      if (!goal) {
        res.status(400).json({ error: 'Please describe the goal you want to plan.' });
        return;
      }

      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: getDefaultModel(),
        input: `Create a practical, realistic step-by-step action plan for this goal.

Goal: ${goal.slice(0, 1500)}
Timeframe: ${timeframe}
Extra notes / constraints: ${notes || 'None'}

Produce 6–10 concrete, actionable steps arranged in logical order.`,
        system_instruction: `${buildSystemInstruction(user.customInstructions)}\n\nReturn strictly valid JSON matching the requested plan schema.`,
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              planTitle: { type: 'string' },
              overview: { type: 'string' },
              steps: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    phase: { type: 'string' },
                    task: { type: 'string' },
                    priority: { type: 'string', enum: ['low', 'medium', 'high'] },
                    timeframe: { type: 'string' },
                  },
                  required: ['phase', 'task', 'priority', 'timeframe'],
                },
              },
            },
            required: ['planTitle', 'overview', 'steps'],
          },
        },
        store: false,
      });

      const raw = interaction.output_text?.trim();
      if (!raw) {
        res.status(502).json({ error: 'Could not build your plan right now.' });
        return;
      }

      const parsed = JSON.parse(raw) as {
        planTitle?: string;
        overview?: string;
        steps?: Array<{ phase?: string; task?: string; priority?: string; timeframe?: string }>;
      };

      const plan = {
        planTitle: String(parsed.planTitle ?? deriveConversationTitle(goal)).trim(),
        overview: String(parsed.overview ?? '').trim(),
        steps: Array.isArray(parsed.steps)
          ? parsed.steps
              .filter((s) => s && typeof s.task === 'string' && s.task.trim())
              .map((s) => ({
                phase: String(s.phase ?? 'Step').trim(),
                task: String(s.task ?? '').trim(),
                priority:
                  s.priority === 'low' || s.priority === 'high' ? s.priority : 'medium',
                timeframe: String(s.timeframe ?? timeframe).trim(),
              }))
              .slice(0, 12)
          : [],
      };

      const creditState = await deductCreditsAndLogUsage(
        user.id,
        'tools',
        1,
        `Planned: ${plan.planTitle}`,
      );

      res.json({
        plan,
        creditsRemaining: creditState?.creditsRemaining ?? user.creditsRemaining,
        creditsUsed: creditState?.creditsUsed ?? user.creditsUsed,
      });
    } catch (error) {
      console.error('POST /api/tools/plan failed:', error);
      res.status(500).json({ error: mapGeminiError(error) });
    }
  });

  app.get('/api/tasks', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await resolveCurrentUser(req);
      const items = await listUserTasks(user.id);
      res.json({ tasks: items });
    } catch (error) {
      console.error('GET /api/tasks failed:', error);
      res.status(500).json({ error: 'Unable to load your tasks.' });
    }
  });

  app.post('/api/tasks', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await resolveCurrentUser(req);
      const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
      if (!title) {
        res.status(400).json({ error: 'Please enter a task title.' });
        return;
      }
      const created = await createTask({
        userId: user.id,
        title,
        priority: req.body?.priority,
        dueDate: typeof req.body?.dueDate === 'string' ? req.body.dueDate : null,
      });
      res.status(201).json({ task: created });
    } catch (error) {
      console.error('POST /api/tasks failed:', error);
      res.status(500).json({ error: 'Unable to save task.' });
    }
  });

  app.post('/api/tasks/batch', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await resolveCurrentUser(req);
      const rawItems: unknown[] = Array.isArray(req.body?.items) ? req.body.items : [];
      const created = await createTasksBatch(
        user.id,
        rawItems
          .filter((item: unknown): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
          .map((item: Record<string, unknown>) => ({
            title: typeof item['title'] === 'string' ? item['title'] : '',
            priority: item['priority'],
            dueDate: typeof item['dueDate'] === 'string' ? item['dueDate'] : null,
          })),
      );
      res.status(201).json({ tasks: created });
    } catch (error) {
      console.error('POST /api/tasks/batch failed:', error);
      res.status(500).json({ error: 'Unable to add plan steps to your tasks.' });
    }
  });

  app.delete('/api/tasks/completed', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await resolveCurrentUser(req);
      const removedCount = await clearCompletedTasks(user.id);
      res.json({ removedCount });
    } catch (error) {
      console.error('DELETE /api/tasks/completed failed:', error);
      res.status(500).json({ error: 'Unable to clear completed tasks.' });
    }
  });

  app.patch('/api/tasks/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const taskId = parsePositiveId(req.params['id'] ?? '');
      if (!taskId) {
        res.status(400).json({ error: 'Invalid task ID.' });
        return;
      }
      const user = await resolveCurrentUser(req);
      const updated = await updateTask(taskId, user.id, {
        title: typeof req.body?.title === 'string' ? req.body.title : undefined,
        priority: req.body?.priority,
        dueDate:
          req.body?.dueDate === null || typeof req.body?.dueDate === 'string'
            ? req.body.dueDate
            : undefined,
        completed:
          typeof req.body?.completed === 'boolean' ? req.body.completed : undefined,
      });
      if (!updated) {
        res.status(404).json({ error: 'Task not found.' });
        return;
      }
      res.json({ task: updated });
    } catch (error) {
      console.error('PATCH /api/tasks/:id failed:', error);
      res.status(500).json({ error: 'Unable to update task.' });
    }
  });

  app.delete('/api/tasks/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const taskId = parsePositiveId(req.params['id'] ?? '');
      if (!taskId) {
        res.status(400).json({ error: 'Invalid task ID.' });
        return;
      }
      const user = await resolveCurrentUser(req);
      const deleted = await deleteTask(taskId, user.id);
      if (!deleted) {
        res.status(404).json({ error: 'Task not found.' });
        return;
      }
      res.json({ deletedId: deleted.id });
    } catch (error) {
      console.error('DELETE /api/tasks/:id failed:', error);
      res.status(500).json({ error: 'Unable to delete task.' });
    }
  });

  const httpServer = http.createServer(app);

  if (isProduction) {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`NEXO AI server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start NEXO AI server:', err);
  process.exit(1);
});
