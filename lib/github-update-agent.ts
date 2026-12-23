import { createOpenAI } from '@ai-sdk/openai';
import { Octokit } from '@octokit/rest';
import { generateText, tool } from 'ai';
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { APP_VERSION } from './changelog';
import { handleOpenAiPassthrough } from './proxy-handler';
import { redactSensitiveTokens } from './security';
import {
  GITHUB_OWNER,
  GITHUB_REPO,
  UPDATE_MODEL_ID,
  buildGitHubBranchName,
  evaluateSuggestionRulesLocal,
  parseGatekeeperDecision,
  sanitizeRepoPath,
  validateStagedFileChange,
  type AgentStepLog,
  type StagedFileChange,
  type SuggestUpdateResponse,
} from './update-suggester';

const MAX_LISTED_FILES = 160;
const MAX_READ_CHARS = 36_000;

function createInternalFreeRouterModel() {
  const internalFetch: typeof fetch = async (input, init) => {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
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

    return handleOpenAiPassthrough(req, '/chat/completions');
  };

  const provider = createOpenAI({
    baseURL: 'http://freerouter.internal/api/v1',
    apiKey: 'freerouter-zero-key',
    fetch: internalFetch,
  });

  return provider.chat(UPDATE_MODEL_ID);
}

function makeStep(
  toolName: string,
  detail: string,
  outcome: AgentStepLog['outcome']
): AgentStepLog {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    tool: toolName,
    detail: redactSensitiveTokens(detail).slice(0, 220),
    outcome,
    timestamp: Date.now(),
  };
}

function formatErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  return redactSensitiveTokens(raw).slice(0, 320);
}

export async function runAutonomousUpdateAgent(params: {
  suggestion: string;
  isCreator: boolean;
  requesterLabel: string;
}): Promise<SuggestUpdateResponse> {
  const steps: AgentStepLog[] = [];
  const localEval = evaluateSuggestionRulesLocal(params.suggestion, {
    isCreator: params.isCreator,
  });

  if (!localEval.allowed) {
    return {
      status: 'rejected_rules',
      version: APP_VERSION,
      model: UPDATE_MODEL_ID,
      repository: `${GITHUB_OWNER}/${GITHUB_REPO}`,
      bypassCreator: localEval.bypassed,
      rules: localEval.rules,
      summary: localEval.summary,
      steps: [makeStep('rules_gate', localEval.summary, 'blocked')],
    };
  }

  if (localEval.bypassed) {
    steps.push(
      makeStep('creator_bypass', 'Verified creator account bypassed rule gate.', 'info')
    );
  } else {
    steps.push(makeStep('rules_local', 'Passed local serious (no pop culture) and lossless (preserving the core idea) checks.', 'ok'));
  }

  const githubToken = process.env.GITHUB_ACCESS_TOKEN?.trim();
  if (!githubToken) {
    return {
      status: 'unavailable',
      version: APP_VERSION,
      model: UPDATE_MODEL_ID,
      repository: `${GITHUB_OWNER}/${GITHUB_REPO}`,
      bypassCreator: localEval.bypassed,
      rules: localEval.rules,
      summary: 'GitHub token is not configured on this server.',
      error:
        'GITHUB_ACCESS_TOKEN is missing from the server environment. Configure it to enable autonomous pull requests on sr52005400/FreeRouter.',
      steps: [
        ...steps,
        makeStep('github_auth', 'GITHUB_ACCESS_TOKEN environment variable is unset.', 'error'),
      ],
    };
  }

  const model = createInternalFreeRouterModel();
  let effectiveEval = localEval;

  if (!params.isCreator) {
    try {
      const gateResult = await generateText({
        model,
        temperature: 0,
        system: [
          'You are the strict update gatekeeper for FreeRouter (an OpenAI/Anthropic-compatible passthrough proxy with an AES-256-GCM key vault).',
          'Evaluate the user update suggestion strictly against two rules:',
          '1. serious: Genuine, constructive product or engineering improvement with NO pop culture references (no memes, jokes, movies, TV, anime, games, celebrities, fandoms, viral slang, spam, trolling, or malicious intent).',
          '2. lossless: Preserves the core idea of FreeRouter along with existing data, user keys, encryption, authentication, security controls, and API compatibility.',
          'Return ONLY valid JSON with this exact shape:',
          '{"serious":{"passed":boolean,"reason":"short reason"},"lossless":{"passed":boolean,"reason":"short reason"},"summary":"one short sentence"}',
        ].join('\n'),
        prompt: `Update suggestion:\n"""\n${params.suggestion}\n"""`,
      });

      const parsedDecision = parseGatekeeperDecision(gateResult.text);
      if (parsedDecision) {
        effectiveEval = parsedDecision;
        if (!parsedDecision.allowed) {
          steps.push(makeStep('rules_ai', parsedDecision.summary, 'blocked'));
          return {
            status: 'rejected_rules',
            version: APP_VERSION,
            model: UPDATE_MODEL_ID,
            repository: `${GITHUB_OWNER}/${GITHUB_REPO}`,
            bypassCreator: false,
            rules: parsedDecision.rules,
            summary: parsedDecision.summary,
            steps,
          };
        }
        steps.push(makeStep('rules_ai', `Approved by ${UPDATE_MODEL_ID} gatekeeper.`, 'ok'));
      } else {
        steps.push(
          makeStep('rules_ai', 'Gatekeeper returned non-JSON; proceeding with local checks.', 'info')
        );
      }
    } catch (err) {
      const errMsg = formatErrorMessage(err);
      steps.push(makeStep('rules_ai', `Model call unavailable: ${errMsg}`, 'error'));
      return {
        status: 'unavailable',
        version: APP_VERSION,
        model: UPDATE_MODEL_ID,
        repository: `${GITHUB_OWNER}/${GITHUB_REPO}`,
        bypassCreator: false,
        rules: localEval.rules,
        summary: `Could not reach ${UPDATE_MODEL_ID} through FreeRouter.`,
        error: `FreeRouter could not execute ${UPDATE_MODEL_ID}: ${errMsg}. Add a healthy provider serving ${UPDATE_MODEL_ID} in Key Vault and retry.`,
        steps,
      };
    }
  }

  const octokit = new Octokit({ auth: githubToken });
  let defaultBranch = 'main';
  let baseCommitSha = '';
  let baseTreeSha = '';

  try {
    const repoResp = await octokit.repos.get({ owner: GITHUB_OWNER, repo: GITHUB_REPO });
    defaultBranch = repoResp.data.default_branch || 'main';
    const refResp = await octokit.git.getRef({
      owner: GITHUB_OWNER,
      repo: GITHUB_REPO,
      ref: `heads/${defaultBranch}`,
    });
    baseCommitSha = refResp.data.object.sha;
    const commitResp = await octokit.git.getCommit({
      owner: GITHUB_OWNER,
      repo: GITHUB_REPO,
      commit_sha: baseCommitSha,
    });
    baseTreeSha = commitResp.data.tree.sha;
    steps.push(
      makeStep('github_connect', `Connected to ${GITHUB_OWNER}/${GITHUB_REPO} (${defaultBranch}).`, 'ok')
    );
  } catch (err) {
    const errMsg = formatErrorMessage(err);
    steps.push(makeStep('github_connect', errMsg, 'error'));
    return {
      status: 'unavailable',
      version: APP_VERSION,
      model: UPDATE_MODEL_ID,
      repository: `${GITHUB_OWNER}/${GITHUB_REPO}`,
      bypassCreator: effectiveEval.bypassed,
      rules: effectiveEval.rules,
      summary: 'Failed to connect to GitHub repository.',
      error: `Unable to access ${GITHUB_OWNER}/${GITHUB_REPO} with GITHUB_ACCESS_TOKEN: ${errMsg}`,
      steps,
    };
  }

  const stagedChanges = new Map<string, StagedFileChange>();

  try {
    const agentResult = await generateText({
      model,
      stopWhen: () => false,
      temperature: 0.2,
      system: [
        `You are an autonomous software engineer maintaining the GitHub repository ${GITHUB_OWNER}/${GITHUB_REPO}.`,
        'You operate inside an agentic harness with three tools: list_repo_files, read_repo_file, and stage_file_update.',
        'Workflow:',
        '1. Call list_repo_files to understand the repository layout.',
        '2. Call read_repo_file on the exact relevant files before modifying them.',
        '3. Call stage_file_update with COMPLETE, syntactically valid updated file contents (never leave placeholders or truncated snippets).',
        '4. Preserve existing functionality, security checks, encryption, auth, and API compatibility (lossless edits).',
        '5. Never write secrets, tokens, or credentials into any file.',
        '6. Once all needed changes are staged, reply with a concise 2-sentence engineering summary of what you updated.',
      ].join('\n'),
      prompt: [
        `Requested update for ${GITHUB_OWNER}/${GITHUB_REPO}:`,
        params.suggestion,
        '',
        params.isCreator
          ? 'Note: Submitted by the verified project creator.'
          : 'Note: Passed quality rules (serious — no pop culture; lossless — preserving the core idea).',
      ].join('\n'),
      tools: {
        list_repo_files: tool({
          description: 'List source files in the GitHub repository (filtered to safe text files).',
          inputSchema: z.object({
            pathPrefix: z.string().optional().describe('Optional folder prefix such as "components/" or "lib/".'),
          }),
          execute: async ({ pathPrefix }) => {
            const treeResp = await octokit.git.getTree({
              owner: GITHUB_OWNER,
              repo: GITHUB_REPO,
              tree_sha: baseTreeSha,
              recursive: 'true',
            });
            const normalizedPrefix = (pathPrefix || '').trim().replace(/^\/+/, '');
            const files = (treeResp.data.tree || [])
              .filter((entry) => entry.type === 'blob' && typeof entry.path === 'string')
              .map((entry) => entry.path as string)
              .filter((p) => !p.startsWith('node_modules/') && !p.startsWith('.next/') && !p.startsWith('.git/'))
              .filter((p) => (!normalizedPrefix ? true : p.startsWith(normalizedPrefix)))
              .slice(0, MAX_LISTED_FILES);
            steps.push(
              makeStep(
                'list_repo_files',
                `Listed ${files.length} files${normalizedPrefix ? ` under ${normalizedPrefix}` : ''}.`,
                'ok'
              )
            );
            return { branch: defaultBranch, count: files.length, files };
          },
        }),
        read_repo_file: tool({
          description: 'Read the UTF-8 contents of a file from the GitHub repository.',
          inputSchema: z.object({
            path: z.string().min(1).describe('Repository-relative file path.'),
          }),
          execute: async ({ path: rawPath }) => {
            const check = sanitizeRepoPath(rawPath);
            if (!check.ok) {
              steps.push(makeStep('read_repo_file', `Blocked ${rawPath}: ${check.error}`, 'blocked'));
              return { error: check.error };
            }
            try {
              const fileResp = await octokit.repos.getContent({
                owner: GITHUB_OWNER,
                repo: GITHUB_REPO,
                path: check.path,
                ref: baseCommitSha,
              });
              if (Array.isArray(fileResp.data) || fileResp.data.type !== 'file') {
                return { error: `${check.path} is not a regular file.` };
              }
              const rawContent = Buffer.from(fileResp.data.content, 'base64').toString('utf8');
              const truncated = rawContent.length > MAX_READ_CHARS;
              const content = truncated ? rawContent.slice(0, MAX_READ_CHARS) : rawContent;
              steps.push(
                makeStep(
                  'read_repo_file',
                  `Read ${check.path} (${rawContent.length.toLocaleString()} chars${truncated ? ', truncated' : ''}).`,
                  'ok'
                )
              );
              return { path: check.path, truncated, totalChars: rawContent.length, content };
            } catch (err) {
              const errMsg = formatErrorMessage(err);
              steps.push(makeStep('read_repo_file', `Failed ${check.path}: ${errMsg}`, 'error'));
              return { error: errMsg };
            }
          },
        }),
        stage_file_update: tool({
          description: 'Stage a full file creation or update to include in the Pull Request.',
          inputSchema: z.object({
            path: z.string().min(1).describe('Repository-relative file path.'),
            content: z.string().describe('Full replacement UTF-8 contents for the file.'),
            summary: z.string().min(1).describe('Short description of the change in this file.'),
          }),
          execute: async ({ path: rawPath, content, summary }) => {
            const pathCheck = sanitizeRepoPath(rawPath);
            const alreadyStaged = pathCheck.ok && stagedChanges.has(pathCheck.path);
            const validated = validateStagedFileChange(
              stagedChanges.size,
              { path: rawPath, content, summary },
              alreadyStaged
            );
            if (!validated.ok) {
              steps.push(makeStep('stage_file_update', `Rejected ${rawPath}: ${validated.error}`, 'blocked'));
              return { staged: false, error: validated.error };
            }
            stagedChanges.set(validated.value.path, validated.value);
            steps.push(
              makeStep('stage_file_update', `Staged ${validated.value.path}: ${validated.value.summary}`, 'ok')
            );
            return {
              staged: true,
              path: validated.value.path,
              totalStagedFiles: stagedChanges.size,
            };
          },
        }),
      },
    });

    const summaryText = redactSensitiveTokens(agentResult.text || '').trim().slice(0, 600);

    if (stagedChanges.size === 0) {
      steps.push(makeStep('commit_pr', 'No file changes were staged during the agent run.', 'info'));
      return {
        status: 'no_changes',
        version: APP_VERSION,
        model: UPDATE_MODEL_ID,
        repository: `${GITHUB_OWNER}/${GITHUB_REPO}`,
        bypassCreator: effectiveEval.bypassed,
        rules: effectiveEval.rules,
        summary:
          summaryText ||
          'The update agent analyzed the repository but did not stage any file edits.',
        steps,
      };
    }

    const branchName = buildGitHubBranchName(params.suggestion);
    const changesList = Array.from(stagedChanges.values());
    const treeItems: Array<{ path: string; mode: '100644'; type: 'blob'; sha: string }> = [];

    for (const file of changesList) {
      const blobResp = await octokit.git.createBlob({
        owner: GITHUB_OWNER,
        repo: GITHUB_REPO,
        content: file.content,
        encoding: 'utf-8',
      });
      treeItems.push({
        path: file.path,
        mode: '100644',
        type: 'blob',
        sha: blobResp.data.sha,
      });
    }

    const newTreeResp = await octokit.git.createTree({
      owner: GITHUB_OWNER,
      repo: GITHUB_REPO,
      base_tree: baseTreeSha,
      tree: treeItems,
    });

    const shortTitle = params.suggestion.replace(/\s+/g, ' ').trim().slice(0, 68);
    const commitMsg = `feat(auto): ${shortTitle}\n\nGenerated via FreeRouter ${UPDATE_MODEL_ID} agent harness.`;

    const newCommitResp = await octokit.git.createCommit({
      owner: GITHUB_OWNER,
      repo: GITHUB_REPO,
      message: commitMsg,
      tree: newTreeResp.data.sha,
      parents: [baseCommitSha],
    });

    await octokit.git.createRef({
      owner: GITHUB_OWNER,
      repo: GITHUB_REPO,
      ref: `refs/heads/${branchName}`,
      sha: newCommitResp.data.sha,
    });

    const prBody = [
      `## Automated Update Proposal (${APP_VERSION})`,
      '',
      `**Requested by:** ${params.requesterLabel}`,
      `**Model:** \`${UPDATE_MODEL_ID}\` via FreeRouter`,
      `**Rule gate:** ${effectiveEval.bypassed ? 'Bypassed (verified creator account)' : 'Passed (serious: no pop culture, lossless: preserving the core idea)'}`,
      '',
      '### Suggestion',
      params.suggestion,
      '',
      '### Agent Summary',
      summaryText || 'Applied staged edits preserving existing architecture and API contracts.',
      '',
      '### Changed Files',
      ...changesList.map((f) => `- \`${f.path}\` — ${f.summary}`),
    ].join('\n');

    const prResp = await octokit.pulls.create({
      owner: GITHUB_OWNER,
      repo: GITHUB_REPO,
      title: `feat: ${shortTitle}`,
      head: branchName,
      base: defaultBranch,
      body: prBody,
    });

    steps.push(
      makeStep('commit_pr', `Opened Pull Request #${prResp.data.number} on branch ${branchName}.`, 'ok')
    );

    return {
      status: 'pr_created',
      version: APP_VERSION,
      model: UPDATE_MODEL_ID,
      repository: `${GITHUB_OWNER}/${GITHUB_REPO}`,
      bypassCreator: effectiveEval.bypassed,
      rules: effectiveEval.rules,
      summary:
        summaryText ||
        `Opened Pull Request #${prResp.data.number} with ${changesList.length} updated file(s).`,
      prUrl: prResp.data.html_url,
      prNumber: prResp.data.number,
      branch: branchName,
      changedFiles: changesList.map((f) => ({
        path: f.path,
        summary: f.summary,
        bytes: Buffer.byteLength(f.content, 'utf8'),
      })),
      steps,
    };
  } catch (err) {
    const errMsg = formatErrorMessage(err);
    steps.push(makeStep('agent_error', errMsg, 'error'));
    return {
      status: 'unavailable',
      version: APP_VERSION,
      model: UPDATE_MODEL_ID,
      repository: `${GITHUB_OWNER}/${GITHUB_REPO}`,
      bypassCreator: effectiveEval.bypassed,
      rules: effectiveEval.rules,
      summary: `Agent execution failed while updating ${GITHUB_OWNER}/${GITHUB_REPO}.`,
      error: errMsg,
      steps,
    };
  }
}
