# Features — Frontend Clean Architecture

Each feature is a self-contained slice organized into three layers. Dependencies
point **inward**: `ui → application ← api`. The `application` layer is the stable
core and never imports React-DOM transport details or `lib/api` directly.

```
features/<feature>/
├── ui/            # Presentation: React components, accessible markup (WCAG 2.1 AA)
├── application/   # Use-case hooks, port interfaces, domain-shaped types (pure-ish)
│                  #   - declares the ports it needs (e.g. HealthGateway)
│                  #   - no transport/HTTP knowledge
└── api/           # Adapters that implement application ports using lib/api (ApiClient)
                   #   - the only layer that knows about endpoints + the wire envelope
```

## Dependency rule

| Layer         | May import                                   | Must NOT import                     |
| ------------- | -------------------------------------------- | ----------------------------------- |
| `ui`          | `application`, `components/ui`, `lib/i18n`   | `api` adapters directly (use hooks) |
| `application` | own `application` types, `lib/api` (`ApiError` type only) | React-DOM, endpoints, fetch |
| `api`         | `lib/api` (`ApiClient`), own `application` ports | `ui`                            |

The UI calls a use-case hook from `application`. The hook depends on a **port**
(interface) that defaults to the concrete `api` adapter, but can be swapped for a
fake in tests — keeping presentation and orchestration decoupled from transport.

## Example: `health/`

- `application/health.types.ts` — `HealthStatus` + `HealthGateway` port
- `application/use-health-status.ts` — `useHealthStatus()` use-case hook
- `api/health.adapter.ts` — implements `HealthGateway` via `apiClient.get("/health")`
- `ui/health-status-card.tsx` — accessible status card (`role="status"`, `aria-live`)

```tsx
import { HealthStatusCard } from "@/features/health";

export default function Page() {
  return <HealthStatusCard />;
}
```

## Adding a feature

1. Create `application/` types + a port interface for the data you need.
2. Implement the port in `api/` using `@/lib/api` (`ApiClient`) — unwraps
   `{ data, meta }` and throws a typed `ApiError`.
3. Write a use-case hook in `application/` depending on the port.
4. Build accessible `ui/` components that consume the hook.
5. Re-export the public surface from `index.ts`.
