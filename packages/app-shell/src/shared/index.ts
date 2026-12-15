// Platform abstraction
export * from './platform';

// Data-layer connection contract
export * from './backend';
export { lendScopeCan, scopeCanNow, type LentScopeCan } from './scopeCan';

// Registries
export * from './registries/templateRegistry';
export * from './registries/viewRegistry';
export * from './registries/themeRegistry';

// Schemas
export * from './schemas';

// Integration system
export * from './integrationComposer';
export * from './initializeIntegrations';

// Utils
export * from './utils';

// Guest invite links — what one is, in both directions
export * from './guestLink';

// Prompts
// schemaContext is now provided by @we/ai-context
