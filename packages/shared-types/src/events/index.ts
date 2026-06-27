/** Domain event schema base types. */
export type { DomainEventEnvelope, EventMetadata } from "./domain-event-envelope";
export {
  ActorType,
  DOMAIN_EVENT_NAME_PATTERN,
  isValidEventName,
  makeEventName,
} from "./domain-event-envelope";
