/*
  Laid out by where a tool can run, which is what decides whether it can move to a backend that
  runs the agent:

  - core/     the shapes every tool takes, and the loop WE runs a conversation in.
  - assistant/ the space's one agent: its instructions and the tools it is given, assembled from
              the folders below, for the app's panel and the persona eval alike.
  - records/  record toolsets: each call is handed the record as stored and answers the properties
              to write, needing nothing from the app. They run anywhere, which is why they are what
              the bundle exports (`bundle.ts`).
  - space/    tools over a space's records, through the app's own write path, which the app passes
              in. They run only where WE runs the conversation; a backend that runs the agent has
              its own data tools.
  - session/  tools only the person's screen can carry out ("Show me"). Declared here, done by the
              client holding the conversation.
*/
export * from './assistant/assistant';
export * from './core/conversation';
export * from './core/toolset';
export * from './records/template/aiInfra';
export * from './records/template/chatSystemPrompt';
export * from './records/template/contextStrategies';
export * from './records/template/editSession';
export * from './records/template/nodeAliases';
export * from './records/template/parts';
export * from './records/template/schemaPatches';
export * from './records/template/templateContext';
export * from './records/template/templateRequest';
export * from './records/template/templateSession';
export * from './records/template/templateToolset';
export * from './records/theme/themeToolset';
export * from './session/choices';
export * from './session/look';
export * from './session/point';
export * from './session/show';
export * from './session/ui';
export * from './session/undo';
export * from './session/library';
export { themeLook } from './session/themeLook';
export * from './space/dataToolset';
export * from './space/themeCreate';
export * from './space/flowToolset';
export * from './space/policyToolset';
export * from './space/shareToolset';
export * from './toolsets';
