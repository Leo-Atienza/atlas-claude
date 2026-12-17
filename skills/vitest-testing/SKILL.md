---
id: SK-056
name: vitest-testing
description: Vitest 5 — unit and component tests with Testing Library, mocking, coverage that counts untested files, and the test pyramid (Vitest below, Playwright on top).
keywords: vitest, testing, unit-test, component-test, testing-library, mock, coverage, tdd, test-pyramid, react-testing
version: 2.0.0
---

# Vitest Testing

## When to Use This Skill

Apply when writing tests for any Vite-based or modern JS/TS project. Vitest is the default (native ESM, shared Vite config). **Test pyramid: Vitest for unit + component, Playwright for E2E.** Auto-activate on keywords: vitest, test, describe, it, expect, mock, coverage.

**Related skills:** Playwright for E2E browser testing — via the `anthropic-skills:playwright-cli` skill, the playwright plugin tools or the built-in browser (`mcp__Claude_Browser__*`) (the old SK-009 Playwright skill is retired).

## Versions (verified 2026-11-14 via `npm view`)

Vitest **5.1.0** (5.0 shipped 2026-09-03). Needs **Node 22.12+** and **Vite 6.4+** (`vite` is a peer dependency). `@testing-library/react` 16.3, `@testing-library/jest-dom` 7.0, `jsdom` 31 (Node 22.22.2+ / 24.15+ / 26). In an existing project read `npm ls vitest` first: on 3.x or 4.x, the [migration guide](https://vitest.dev/guide/migration) lists what changes.

What changed since most older samples were written:

| Change | Since | Effect |
|---|---|---|
| Default `pool` is `'forks'` | v4 | `threads` is opt-in. `poolOptions`, `maxThreads`, `maxForks`, `singleThread` are gone: use `maxWorkers`. |
| `coverage.all` removed | v4 | Only files imported by a test are reported, so a threshold ignores untested files unless `coverage.include` is set. |
| `clearMocks` defaults to `true` | v5 | Call history is cleared before every test (implementations kept). Asserting on a call made in a setup file, `beforeAll` or module scope now fails. |
| Unawaited `resolves` / `rejects` fail the test | v5 | Always `await expect(p).rejects...`. |
| `vi.mock` / `vi.hoisted` must be at module top level | v5 | Throws instead of warning. |
| Reports go to `.vitest/` | v5 | Add `.vitest` to `.gitignore`. `json` and `junit` reporters write files by default. |
| `test.sequential` / `describe.sequential` removed | v5 | Use `{ concurrent: false }`. |

## Installation

```bash
npm install -D vitest @vitejs/plugin-react @vitest/coverage-v8 @testing-library/react @testing-library/jest-dom @testing-library/user-event jsdom
```

## Configuration

```ts
// vitest.config.ts (or in vite.config.ts)
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    globals: true,                  // no import { describe, it, expect }
    environment: 'jsdom',           // 'node' for server code
    setupFiles: './src/test/setup.ts',
    include: ['**/*.{test,spec}.{ts,tsx}'],
    coverage: {
      provider: 'v8',               // needs @vitest/coverage-v8; or 'istanbul'
      include: ['src/**/*.{ts,tsx}'], // without this, files no test imports are not counted
      reporter: ['text', 'html', 'lcov'],
      thresholds: { lines: 80, branches: 80, functions: 80 },
    },
    css: true,                      // process CSS imports
  },
});
```

**Setup file:**
```ts
// src/test/setup.ts
import '@testing-library/jest-dom/vitest';
```

## Basic Test Structure (Arrange-Act-Assert)

```ts
import { describe, it, expect, beforeEach } from 'vitest';

describe('calculateTotal', () => {
  it('returns sum of item prices', () => {
    // Arrange
    const items = [{ price: 10 }, { price: 20 }, { price: 30 }];
    // Act
    const total = calculateTotal(items);
    // Assert
    expect(total).toBe(60);
  });

  it('returns 0 for empty array', () => {
    expect(calculateTotal([])).toBe(0);
  });

  it('throws on negative prices', () => {
    expect(() => calculateTotal([{ price: -5 }])).toThrow('Invalid price');
  });
});
```

## Component Testing with Testing Library

jsdom + Testing Library (below) is fast and still supported. Vitest's own docs now recommend **Browser Mode** for component tests (a real browser through `@vitest/browser-playwright`, rendering with `vitest-browser-react`): reach for it when a component depends on layout, real events or browser APIs jsdom fakes. See <https://vitest.dev/guide/browser/component-testing>.

```tsx
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import { Counter } from './Counter';

describe('Counter', () => {
  it('increments count on button click', async () => {
    const user = userEvent.setup();
    render(<Counter initialCount={0} />);

    expect(screen.getByText('Count: 0')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /increment/i }));

    expect(screen.getByText('Count: 1')).toBeInTheDocument();
  });

  it('calls onChange callback with new value', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<Counter initialCount={5} onChange={onChange} />);

    await user.click(screen.getByRole('button', { name: /increment/i }));

    expect(onChange).toHaveBeenCalledWith(6);
  });
});
```

## Mocking

**Module mocks:**
```ts
import { vi, describe, it, expect } from 'vitest';

// Mock entire module
vi.mock('./api', () => ({
  fetchUser: vi.fn(),
}));
import { fetchUser } from './api';

describe('UserService', () => {
  it('fetches and transforms user', async () => {
    vi.mocked(fetchUser).mockResolvedValue({ id: '1', name: 'Alice' });
    const result = await getUser('1');
    expect(result.displayName).toBe('Alice');
  });
});
```

**Spy on methods:**
```ts
const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
// ... test code that should log error ...
expect(spy).toHaveBeenCalledWith(expect.stringContaining('failed'));
spy.mockRestore();
```

**Mock timers:**
```ts
import { vi, beforeEach, afterEach } from 'vitest';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

it('debounces input', async () => {
  const callback = vi.fn();
  const debounced = debounce(callback, 300);

  debounced('hello');
  expect(callback).not.toHaveBeenCalled();

  vi.advanceTimersByTime(300);
  expect(callback).toHaveBeenCalledWith('hello');
});
```

**Mock fetch:**
```ts
import { vi } from 'vitest';

const mockFetch = vi.fn();
global.fetch = mockFetch;

mockFetch.mockResolvedValueOnce({
  ok: true,
  json: () => Promise.resolve({ id: '1', name: 'Alice' }),
});
```

## Async Testing

```ts
it('resolves with user data', async () => {
  const user = await fetchUser('1');
  expect(user).toEqual({ id: '1', name: 'Alice' });
});

it('rejects on not found', async () => {
  await expect(fetchUser('999')).rejects.toThrow('Not found');
});

// Wait for condition
import { waitFor } from '@testing-library/react';
await waitFor(() => {
  expect(screen.getByText('Loaded')).toBeInTheDocument();
});
```

## Testing Hooks

```tsx
import { renderHook, act } from '@testing-library/react';

it('increments counter', () => {
  const { result } = renderHook(() => useCounter(0));
  expect(result.current.count).toBe(0);

  act(() => result.current.increment());
  expect(result.current.count).toBe(1);
});
```

## Testing with TanStack Query

```tsx
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

it('displays user data', async () => {
  mockFetch.mockResolvedValueOnce({ ok: true, json: () => ({ name: 'Alice' }) });
  render(<UserProfile userId="1" />, { wrapper: createWrapper() });
  expect(await screen.findByText('Alice')).toBeInTheDocument();
});
```

## Snapshot Testing

```ts
it('matches snapshot', () => {
  const { container } = render(<Button variant="primary">Click</Button>);
  expect(container.firstChild).toMatchSnapshot();
});

// Inline snapshot (preferred — visible in test file)
it('serializes config', () => {
  expect(getConfig()).toMatchInlineSnapshot(`
    {
      "debug": false,
      "port": 3000,
    }
  `);
});
```

## Coverage

```bash
vitest run --coverage           # run with coverage
vitest --coverage --watch       # watch mode with coverage
```

## Test Pyramid Strategy

```
         /  E2E  \          Playwright — critical user flows (5-10 tests)
        /----------\
       / Component  \       Vitest + Testing Library — UI behavior (many)
      /--------------\
     /    Unit Tests   \    Vitest — pure functions, utils, hooks (most)
    /--------------------\
```

**Rules:**
- Unit tests: pure functions, utilities, hooks, reducers. Fast, isolated.
- Component tests: render + interact + assert. Mock external deps, not internal state.
- E2E tests: critical user paths only (auth flow, checkout, data CRUD). Slow, flaky risk.
- **Test behavior, not implementation.** Query by role/text, not class/id.
- **One assertion cluster per test.** Multiple related expects OK, but one logical check.
- **Co-locate tests:** `foo.ts` → `foo.test.ts` in same directory.

## CLI Commands

```bash
vitest                   # watch mode (default)
vitest run               # single run (CI)
vitest run src/utils     # run tests in specific directory
vitest -t "calculates"   # run tests matching name (v5 joins suite and test with ' > ': -t "math > adds")
vitest --reporter=verbose # detailed output
vitest bench             # run benchmarks (v5: bench is a test-context fixture, not a top-level import)
```

## Performance Tips

- Test files run in parallel in child processes: the default pool is `forks`
- `--pool=threads` is faster on large suites but shares more with the host process; `--pool=forks` (default) isolates better
- `--sequence.concurrent` to run tests within a file concurrently
- `vi.mock` is hoisted automatically, and must sit at the top level of the module
- Avoid `beforeAll` database seeding — use per-test factories instead

## Sources (read 2026-11-14)

- [Vitest migration guide](https://vitest.dev/guide/migration) · [pool](https://vitest.dev/config/pool) · [coverage](https://vitest.dev/guide/coverage) · [component testing](https://vitest.dev/guide/browser/component-testing)
- `npm view vitest version engines peerDependencies`
