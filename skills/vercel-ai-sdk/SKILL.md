---
name: vercel-ai-sdk
description: Vercel AI SDK 7 for Next.js 16 — streamText / generateText with Output.object for structured data, tools with inputSchema and stopWhen, ToolLoopAgent (durable WorkflowAgent in @ai-sdk/workflow), tool approval, useChat from @ai-sdk/react with message parts. Anthropic-first, provider-neutral. Samples checked against ai@7 types.
version: 2.0.0
license: MIT
---

# Vercel AI SDK 7 for Next.js 16

The TypeScript toolkit for AI features in Next.js apps: chat UI, structured output, agents with tool loops. Provider-neutral; the samples use Anthropic.

**Every sample below was checked against `ai@7.0.173` and `@ai-sdk/react@4.0.177` on 2026-11-14.** The SDK renames things at every major, so before writing code in a project: read its installed major (`npm ls ai`), and for anything not shown here read the current docs (`https://ai-sdk.dev/llms.txt`, or Context7 `/vercel/ai`). On a v4/v5/v6 project, do not paste these samples: run the codemod first (`npx @ai-sdk/codemod v7`) or follow that major's migration guide.

## Packages (verify with `npm view <pkg> version`)

| Package | Line on 2026-11-14 | Notes |
|---|---|---|
| `ai` | 7.x | Core. **Node 22+ and ESM-only.** v7 stable since 2026-06-25. |
| `@ai-sdk/react` | 4.x | `useChat`, `useObject`, `useCompletion`. **Separate install** (`ai/react` was removed in v5). |
| `@ai-sdk/anthropic` | 4.x | Anthropic provider. Others: `@ai-sdk/openai`, `@ai-sdk/google`, `@ai-sdk/groq`, `@ai-sdk/xai`. |
| `zod` | `^3.25.76` or `^4.1.8` | Peer dep for schemas. |
| `@ai-sdk/workflow` + `workflow@5` | optional | Durable `WorkflowAgent`. |
| `@ai-sdk/otel` | optional | OpenTelemetry spans and metrics. |
| `@ai-sdk/rsc` | experimental | `createStreamableValue` lives here; the docs recommend AI SDK UI (`useChat`) for production. |

```bash
npm install ai @ai-sdk/react @ai-sdk/anthropic zod
```

`.env.local`: `ANTHROPIC_API_KEY=` (never commit it; set it in the Vercel project env too).

Model ids change: check <https://platform.claude.com/docs/en/about-claude/models/overview> before hardcoding one. On 2026-11-14 the current ids are `claude-sonnet-5-5` (default), `claude-haiku-5-5` (cheap and fast), `claude-opus-5-5`. `claude-sonnet-4-5` retires 2026-11-30: replace it wherever you find it.

## Pick the call by the shape of the output

| Need | Call |
|---|---|
| One string, no streaming | `generateText` |
| Streamed text (chat, autocomplete) | `streamText` |
| One typed object | `generateText({ output: Output.object({ schema }) })` → `result.output` |
| Streamed typed object | `streamText({ output: Output.object({ schema }) })` → `partialOutputStream` |
| Multi-step tool use, reusable | `ToolLoopAgent` |

`generateObject` and `streamObject` still exist but are deprecated since v6: do not write new code with them.

## Pattern 1 — Chat route + `useChat`

**`app/api/chat/route.ts`**

```ts
import {
  streamText,
  convertToModelMessages,
  createUIMessageStreamResponse,
  toUIMessageStream,
  type UIMessage,
} from 'ai';
import { anthropic } from '@ai-sdk/anthropic';

export const maxDuration = 60; // seconds; see "Limits" below

export async function POST(req: Request) {
  const { messages }: { messages: UIMessage[] } = await req.json();

  const result = streamText({
    model: anthropic('claude-sonnet-5-5'),
    instructions: 'You are a concise assistant. Reply in 1-2 sentences.',
    messages: await convertToModelMessages(messages),
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({ stream: result.stream }),
  });
}
```

`useChat` posts `UIMessage[]`, so the route must convert them with `convertToModelMessages` (async). `streamText` returns at once: no `await`. This route trusts the request body as written; in a real app check the session first and validate the payload (trust boundary).

**`app/chat/page.tsx`**

```tsx
'use client';

import { useChat } from '@ai-sdk/react';
import { useState } from 'react';

export default function Chat() {
  const [input, setInput] = useState('');
  const { messages, sendMessage, status } = useChat();

  return (
    <div className="mx-auto max-w-2xl space-y-4 p-4">
      {messages.map((message) => (
        <div key={message.id} className={message.role === 'user' ? 'text-right' : ''}>
          {message.parts.map((part, i) =>
            part.type === 'text' ? <p key={`${message.id}-${i}`}>{part.text}</p> : null,
          )}
        </div>
      ))}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage({ text: input });
          setInput('');
        }}
        className="flex gap-2"
      >
        <label className="sr-only" htmlFor="chat-input">Message</label>
        <input
          id="chat-input"
          className="flex-1 rounded border px-3 py-2"
          value={input}
          onChange={(e) => setInput(e.currentTarget.value)}
          disabled={status !== 'ready'}
        />
        <button className="rounded px-4 py-2" disabled={status !== 'ready'}>Send</button>
      </form>
    </div>
  );
}
```

`useChat` no longer owns the input (keep your own `useState`), and a message is a list of `parts`, not a `content` string. Initial history is the `messages` option.

## Pattern 2 — Structured output

```ts
import { generateText, Output } from 'ai';
import { anthropic } from '@ai-sdk/anthropic';
import { z } from 'zod';

const personSchema = z.object({
  name: z.string(),
  email: z.email(),
  age: z.number().int().min(0).max(120),
  interests: z.array(z.string()).max(5),
});

export async function extractPerson(text: string) {
  const { output } = await generateText({
    model: anthropic('claude-sonnet-5-5'),
    output: Output.object({ schema: personSchema }),
    prompt: `Extract the person info from: ${text}`,
  });
  return output; // typed from the schema
}
```

Streaming the same shape: `const { partialOutputStream } = streamText({ model, output: Output.object({ schema }), prompt })`, then `for await (const partial of partialOutputStream)`. On the client, `useObject` from `@ai-sdk/react`. (`z.email()` is the Zod 4 form; on Zod 3 write `z.string().email()`.)

## Pattern 3 — Tools

```ts
import {
  streamText,
  tool,
  isStepCount,
  convertToModelMessages,
  createUIMessageStreamResponse,
  toUIMessageStream,
  type UIMessage,
} from 'ai';
import { anthropic } from '@ai-sdk/anthropic';
import { z } from 'zod';

export async function POST(req: Request) {
  const { messages }: { messages: UIMessage[] } = await req.json();

  const result = streamText({
    model: anthropic('claude-sonnet-5-5'),
    messages: await convertToModelMessages(messages),
    tools: {
      getWeather: tool({
        description: 'Get the current weather for a city',
        inputSchema: z.object({ city: z.string().describe('City name, e.g. "Paris"') }),
        execute: async ({ city }) => fetchWeather(city), // your implementation
      }),
    },
    stopWhen: isStepCount(5), // default is isStepCount(1): the model calls the tool and stops
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({ stream: result.stream }),
  });
}
```

Three renames to remember: `inputSchema` (not `parameters`), `stopWhen: isStepCount(n)` (not `maxSteps`), `maxOutputTokens` (not `maxTokens`).

## Pattern 4 — Reusable agent

```ts
import { ToolLoopAgent, tool, isStepCount } from 'ai';
import { anthropic } from '@ai-sdk/anthropic';
import { z } from 'zod';

export const researchAgent = new ToolLoopAgent({
  model: anthropic('claude-sonnet-5-5'),
  instructions: 'You are a research assistant. Cite a source for every claim.',
  tools: {
    webSearch: tool({
      description: 'Search the web',
      inputSchema: z.object({ query: z.string() }),
      execute: async ({ query }) => fetchSearchResults(query), // your implementation
    }),
  },
  stopWhen: isStepCount(10), // default for ToolLoopAgent is 20
});

const result = await researchAgent.generate({ prompt: 'Research Cache Components and list 3 facts.' });
```

In v7 `Agent` is only a type; the class is `ToolLoopAgent`. For an agent that must survive a deploy or a restart, use `WorkflowAgent` from `@ai-sdk/workflow` (`npm install @ai-sdk/workflow workflow@5`): each tool call becomes a durable step. Read <https://ai-sdk.dev/docs/agents/workflow-agent> first.

## Human approval before a tool runs

Server: add `toolApproval` next to `tools` on `streamText`, `generateText` or `ToolLoopAgent`:

```ts
toolApproval: { sendEmail: 'user-approval' },
```

Client: a tool part arrives in state `approval-requested`; answer it with `addToolApprovalResponse` from `useChat`:

```tsx
const { messages, addToolApprovalResponse } = useChat();
// inside message.parts.map(...):
if (part.type === 'tool-sendEmail' && part.state === 'approval-requested') {
  return (
    <div key={part.toolCallId}>
      <button onClick={() => addToolApprovalResponse({ id: part.approval.id, approved: true })}>Approve</button>
      <button onClick={() => addToolApprovalResponse({ id: part.approval.id, approved: false })}>Deny</button>
    </div>
  );
}
```

The client sends the whole history each turn, so a modified client could fake an approval. For a tool with real side effects (email, payment, delete) also set `experimental_toolApprovalSecret` from an env var on the server: see <https://ai-sdk.dev/docs/ai-sdk-ui/chatbot-tool-usage>.

## Where it runs

- `useChat` is a client hook: the file needs `'use client'`.
- A Server Component can call `generateText` directly and render the result (cheapest when no live typing effect is needed).
- With Cache Components on (the `create-next-app` default since Next 16.4) the edge runtime is not supported and the docs say to remove every `export const runtime`: leave the route on the default Node runtime. A tool that reaches a database needs Node anyway.

## Limits and cost

| Knob | Effect |
|---|---|
| `maxDuration` | Vercel function limit. With Fluid compute (default): Hobby up to 300 s, Pro default 300 s and up to 800 s. Source: <https://vercel.com/docs/functions/configuring-functions/duration> |
| `model: anthropic('claude-haiku-5-5')` | Much cheaper and faster than Sonnet, weaker reasoning. Check current prices on the models page. |
| `temperature: 0` | For extraction and classification, not for conversation. |
| `maxOutputTokens: 256` | Bounds the reply. |
| Prompt cache | `providerOptions: { anthropic: { cacheControl: { type: 'ephemeral' } } }` on the message or message part that ends the stable prefix. Read hits from `usage.inputTokenDetails`. |

## Common bugs

| Symptom | Cause | Fix |
|---|---|---|
| `Cannot find module 'ai/react'` | Removed in v5 | `npm install @ai-sdk/react`, import from there |
| `m.content` is undefined, nothing renders | Messages are `parts` | Map `message.parts`, render `part.text` for `type === 'text'` |
| Type error on `parameters` / `maxSteps` / `maxTokens` | v4 names | `inputSchema` / `stopWhen: isStepCount(n)` / `maxOutputTokens` |
| Model calls the tool, then silence | Default `stopWhen` is one step | `stopWhen: isStepCount(5)` |
| Model sees no history, or a validation error on messages | UI messages passed straight through | `messages: await convertToModelMessages(messages)` |
| `require is not defined` / `ERR_REQUIRE_ESM` | v7 is ESM-only, Node 22+ | Use `import`; upgrade Node |
| Deprecation warning on `toUIMessageStreamResponse()` | Deprecated in v7 | `createUIMessageStreamResponse({ stream: toUIMessageStream({ stream: result.stream }) })` |
| System message rejected | v7 rejects system messages inside `messages` by default | Put the text in `instructions` |

## When NOT to use the AI SDK

- One provider, no streaming UI: the provider's own SDK (`@anthropic-ai/sdk`) is leaner.
- Browser-only app with no server: there is nowhere safe to keep the API key.

## Sources (read 2026-11-14)

- [Next.js App Router quickstart](https://ai-sdk.dev/docs/getting-started/nextjs-app-router)
- [Migration guide 7.0](https://ai-sdk.dev/docs/migration-guides/migration-guide-7-0), [6.0](https://ai-sdk.dev/docs/migration-guides/migration-guide-6-0), [5.0](https://ai-sdk.dev/docs/migration-guides/migration-guide-5-0)
- [Generating structured data](https://ai-sdk.dev/docs/ai-sdk-core/generating-structured-data)
- [Building agents](https://ai-sdk.dev/docs/agents/building-agents)
- [Chatbot tool usage and approval](https://ai-sdk.dev/docs/ai-sdk-ui/chatbot-tool-usage)
- [Anthropic provider](https://ai-sdk.dev/providers/ai-sdk-providers/anthropic)
- `npm view ai version engines peerDependencies`
