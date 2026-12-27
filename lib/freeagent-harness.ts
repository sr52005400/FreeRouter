import { createOpenAI } from '@ai-sdk/openai';
import { generateText, stepCountIs, tool } from 'ai';
import { NextRequest } from 'next/server';
import { z } from 'zod';
import {
  deleteWorkspaceEntry,
  executeInSession,
  listWorkspaceFiles,
  readWorkspaceFile,
  writeWorkspaceFile,
  type ContainerBackend,
} from './agent-container';
import { redactSensitiveTokens } from './security';
import { duckDuckGoSearch } from './web-tools';
import type { AgentToolActivity } from './types';

export type { AgentToolActivity };

export interface AgentChatMessageInput {
  role: 'user' | 'assistant';
  content: string;
}

export interface FreeAgentRunResult {
  ok: boolean;
  reply: string;
  model: string;
  backend: ContainerBackend;
  steps: AgentToolActivity[];
  error?: string;
}

function createInternalFreeRouterModel(modelId: string) {
  const internalFetch: typeof fetch = async (input, init) => {
    const rawUrl =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    const targetUrl = rawUrl.startsWith('http')
      ? rawUrl
      : 'http://freerouter.internal/api/v1/chat/completions';

    const headers = new Headers(init?.headers);
    if (!headers.has('content-type')) {
      headers.set('content-type', 'application/json');
    }

    const req = new NextRequest(targetUrl, {
      method: init?.method || 'POST',
      headers,
      body: init?.body ?? undefined,
    });

    const { handleOpenAiPassthrough } = await import('./proxy-handler');
    return handleOpenAiPassthrough(req, '/chat/completions');
  };

  const provider = createOpenAI({
    baseURL: 'http://freerouter.internal/api/v1',
    apiKey: 'freerouter-zero-key',
    fetch: internalFetch,
  });

  return provider.chat(modelId);
}

function recordActivity(
  list: AgentToolActivity[],
  entry: Omit<AgentToolActivity, 'id' | 'timestamp'>
) {
  list.push({
    ...entry,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    inputPreview: redactSensitiveTokens(entry.inputPreview).slice(0, 200),
    outputPreview: redactSensitiveTokens(entry.outputPreview).slice(0, 420),
    timestamp: Date.now(),
  });
}

export async function runFreeAgentTurn(params: {
  sessionId: string;
  model: string;
  backend: ContainerBackend;
  messages: AgentChatMessageInput[];
}): Promise<FreeAgentRunResult> {
  const cleanModel = params.model.trim() || 'gpt-4o-mini';
  const steps: AgentToolActivity[] = [];
  const languageModel = createInternalFreeRouterModel(cleanModel);

  const systemPrompt = [
    'You are FreeAgent, an autonomous coding and research assistant running inside FreeRouter.',
    `You have an isolated session workspace (${params.backend === 'docker' ? 'Docker container mounted at /workspace' : 'isolated sandbox container directory'}).`,
    'Available tools:',
    '- fs_list: List files and folders inside the workspace.',
    '- fs_read: Read a UTF-8 file from the workspace.',
    '- fs_write: Create or overwrite a file in the workspace (make sure web apps/games have a complete self-contained index.html or clean linked HTML/CSS/JS).',
    '- fs_delete: Remove a file or folder in the workspace.',
    '- terminal_exec: Run shell commands inside the workspace (e.g., node checks, listings, scripts).',
    '- web_search: Search the web using DuckDuckGo for documentation, APIs, or current facts.',
    'Guidelines:',
    '1. Inspect the workspace when relevant before modifying files.',
    '2. When building a website or game, write complete, working, responsive files into the workspace (with index.html as the entry point) so the user can preview immediately and publish to /apps/public/<domain>.',
    '3. Keep responses concise, helpful, and include syntax-tagged code fences only when explaining key code.',
    '4. Never attempt to read host secrets or escape the workspace.',
  ].join('\n');

  try {
    const result = await generateText({
      model: languageModel,
      system: systemPrompt,
      messages: params.messages.slice(-16).map((m) => ({
        role: m.role,
        content: m.content.slice(0, 16_000),
      })),
      stopWhen: stepCountIs(10),
      temperature: 0.3,
      tools: {
        fs_list: tool({
          description: 'List files and directories inside the session container workspace.',
          inputSchema: z.object({
            path: z.string().optional().describe('Optional relative folder path (default: workspace root).'),
          }),
          execute: async ({ path: target }) => {
            try {
              const files = await listWorkspaceFiles(params.sessionId, target || '');
              recordActivity(steps, {
                tool: 'fs_list',
                summary: `Listed ${files.length} item${files.length === 1 ? '' : 's'}`,
                inputPreview: target || '/',
                outputPreview: files.slice(0, 15).map((f) => f.path).join(', ') || '(empty)',
                status: 'ok',
              });
              return { count: files.length, files: files.slice(0, 100) };
            } catch (err) {
              const msg = err instanceof Error ? err.message : 'Failed to list files.';
              recordActivity(steps, {
                tool: 'fs_list',
                summary: 'Failed to list workspace',
                inputPreview: target || '/',
                outputPreview: msg,
                status: 'error',
              });
              return { error: msg };
            }
          },
        }),
        fs_read: tool({
          description: 'Read a UTF-8 text file from the session container workspace.',
          inputSchema: z.object({
            path: z.string().min(1).describe('Relative path to the file inside the workspace.'),
          }),
          execute: async ({ path: target }) => {
            try {
              const file = await readWorkspaceFile(params.sessionId, target);
              recordActivity(steps, {
                tool: 'fs_read',
                summary: `Read ${file.path} (${file.size} bytes)`,
                inputPreview: file.path,
                outputPreview: file.content.slice(0, 260),
                status: 'ok',
              });
              return { path: file.path, size: file.size, content: file.content.slice(0, 32_000) };
            } catch (err) {
              const msg = err instanceof Error ? err.message : 'Failed to read file.';
              recordActivity(steps, {
                tool: 'fs_read',
                summary: `Failed reading ${target}`,
                inputPreview: target,
                outputPreview: msg,
                status: 'error',
              });
              return { error: msg };
            }
          },
        }),
        fs_write: tool({
          description: 'Create or overwrite a UTF-8 file inside the session container workspace.',
          inputSchema: z.object({
            path: z.string().min(1).describe('Relative path to create or update.'),
            content: z.string().describe('Full file contents.'),
          }),
          execute: async ({ path: target, content }) => {
            try {
              const written = await writeWorkspaceFile(params.sessionId, target, content);
              recordActivity(steps, {
                tool: 'fs_write',
                summary: `Wrote ${written.path} (${written.size} bytes)`,
                inputPreview: `${written.path} (${written.size} bytes)`,
                outputPreview: 'File saved to container workspace.',
                status: 'ok',
              });
              return { ok: true, path: written.path, size: written.size };
            } catch (err) {
              const msg = err instanceof Error ? err.message : 'Failed to write file.';
              recordActivity(steps, {
                tool: 'fs_write',
                summary: `Failed writing ${target}`,
                inputPreview: target,
                outputPreview: msg,
                status: 'error',
              });
              return { error: msg };
            }
          },
        }),
        fs_delete: tool({
          description: 'Delete a file or directory inside the session container workspace.',
          inputSchema: z.object({
            path: z.string().min(1).describe('Relative path to remove.'),
          }),
          execute: async ({ path: target }) => {
            try {
              const deleted = await deleteWorkspaceEntry(params.sessionId, target);
              recordActivity(steps, {
                tool: 'fs_delete',
                summary: `Deleted ${deleted.path}`,
                inputPreview: deleted.path,
                outputPreview: 'Removed from workspace.',
                status: 'ok',
              });
              return deleted;
            } catch (err) {
              const msg = err instanceof Error ? err.message : 'Failed to delete path.';
              recordActivity(steps, {
                tool: 'fs_delete',
                summary: `Failed deleting ${target}`,
                inputPreview: target,
                outputPreview: msg,
                status: 'error',
              });
              return { error: msg };
            }
          },
        }),
        terminal_exec: tool({
          description: 'Execute a shell command inside the session container workspace.',
          inputSchema: z.object({
            command: z.string().min(1).max(2000).describe('Shell command to execute in workspace root.'),
          }),
          execute: async ({ command }) => {
            try {
              const execRes = await executeInSession(params.sessionId, command);
              const combinedOut = [execRes.stdout, execRes.stderr].filter(Boolean).join('\n').trim();
              recordActivity(steps, {
                tool: 'terminal_exec',
                summary: execRes.ok
                  ? `Ran command (${execRes.durationMs} ms)`
                  : `Command exited ${execRes.exitCode}`,
                inputPreview: command,
                outputPreview: combinedOut || `(exit ${execRes.exitCode})`,
                status: execRes.ok ? 'ok' : 'error',
              });
              return {
                ok: execRes.ok,
                exitCode: execRes.exitCode,
                stdout: execRes.stdout.slice(0, 12_000),
                stderr: execRes.stderr.slice(0, 4_000),
              };
            } catch (err) {
              const msg = err instanceof Error ? err.message : 'Terminal execution failed.';
              recordActivity(steps, {
                tool: 'terminal_exec',
                summary: 'Terminal execution error',
                inputPreview: command,
                outputPreview: msg,
                status: 'error',
              });
              return { ok: false, exitCode: 1, stdout: '', stderr: msg };
            }
          },
        }),
        web_search: tool({
          description: 'Search the web using DuckDuckGo for documentation, examples, or up-to-date information.',
          inputSchema: z.object({
            query: z.string().min(1).max(300).describe('Search query.'),
            maxResults: z.number().int().min(1).max(10).optional(),
          }),
          execute: async ({ query, maxResults }) => {
            try {
              const searchRes = await duckDuckGoSearch(query, maxResults ?? 6);
              recordActivity(steps, {
                tool: 'web_search',
                summary: `DuckDuckGo search: ${searchRes.results.length} result${searchRes.results.length === 1 ? '' : 's'}`,
                inputPreview: query,
                outputPreview:
                  searchRes.results
                    .slice(0, 3)
                    .map((r) => `${r.title} (${r.url})`)
                    .join('\n') ||
                  searchRes.note ||
                  'No results',
                status: searchRes.ok ? 'ok' : 'error',
              });
              return searchRes;
            } catch (err) {
              const msg = err instanceof Error ? err.message : 'Web search failed.';
              recordActivity(steps, {
                tool: 'web_search',
                summary: 'DuckDuckGo search failed',
                inputPreview: query,
                outputPreview: msg,
                status: 'error',
              });
              return { ok: false, provider: 'duckduckgo' as const, query, results: [], note: msg };
            }
          },
        }),
      },
    });

    const reply = redactSensitiveTokens(result.text || '').trim();
    return {
      ok: true,
      reply:
        reply ||
        (steps.length > 0
          ? 'Completed the requested actions in your container workspace.'
          : 'No response text was returned by the selected model.'),
      model: cleanModel,
      backend: params.backend,
      steps,
    };
  } catch (err) {
    const message = redactSensitiveTokens(
      err instanceof Error ? err.message : 'Agent execution failed.'
    ).slice(0, 500);
    return {
      ok: false,
      reply: '',
      model: cleanModel,
      backend: params.backend,
      steps,
      error: message,
    };
  }
}
