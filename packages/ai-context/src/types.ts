/**
 * Re-export registry types from @we/schema-shared (the canonical owner).
 * ai-context consumes these types; schema-shared defines the contract.
 */
export type {
  PrimitiveEntry,
  PropEntry,
  EntityEntry,
  EntityFieldEntry,
  EntityRelationEntry,
  StateMemberMeta,
  StoreEntry,
  TokenCategory,
  ContextData,
  PluginCatalog,
  PluginEntry,
  ModuleCatalogEntry,
  ForeignElementEntry,
  OperationEntry,
} from '@we/schema-shared';

import type { ComponentEntry as ContractComponentEntry, ContextData } from '@we/schema-shared';

/** A component as the reference prints it: the validator's entry, and what only a reader needs. */
export interface ComponentEntry extends ContractComponentEntry {
  /** The package that exports it, which is the heading it is listed under. */
  package?: string;
  /** The fields of each named type its props take, by the name the prop's type uses. */
  shapes?: Record<string, string>;
}

/** The full assembled context (extends ContextData with text fragments for AI prompts) */
export interface AssembledContext extends ContextData {
  components: ComponentEntry[];
  fragments: {
    schemaOperators: string;
    designSystemProps: string;
    routing: string;
    panels: string;
    stores: string;
    storePatterns: string;
    /** Ready-made JSON shapes to copy — the recipes behind `@we/template-kit`. */
    recipes: string;
    patterns: string;
    rules: string;
  };
}
