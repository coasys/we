// Platform abstraction
export * from './platform';

// Data-layer connection contract
export * from './backend';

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

// Connecting to a host by its address: the hosting index's list, the sign-in, the kept session
export * from './connect';

// Guest invite links — what one is, in both directions
export * from './guestLink';

// Messages — what a letter between two people's copies says, for a host seeding some
export { directKey, MESSAGE_LETTERS } from './stores/MessagesStore';

// Prompts
// schemaContext is now provided by @we/ai-context
