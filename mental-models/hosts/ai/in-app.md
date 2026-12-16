# In-app AI

The app shell uses a model in three places: the template editor's chat, the record-type editor and the app's **assistant**. The editor first gives a request to an agent that the backend runs. When the backend has no agent for it, the editor runs its own loop on the backend's language model. Each editor chat is stored as ordinary WE records in the person's root dataset.

**Why:** A backend agent writes the stored record, as the editor's own save does, so the editor hands over only a template that has a stored record and is not read-only (`sendViaAgent` in `createEditorSession.ts`). The editor asks the backend again when the panel opens, because models are added and changed in Settings while the app runs. A chat is a `CollectionBlock` with `TextBlock` children, so who said what is a fact about the record, and every reader understands a chat as a collection (`shared/editorChats.ts`).

**Parent:** [AI](README.md)

<details><summary>How it works</summary>

1. The editor session (`createEditorSession` in `@we/editor`) holds the chat, and `EditorStore` gives it to the app. Its `send(text)` runs `sendViaAgent`, and runs `sendViaNode` if that answers false.
2. `sendViaAgent` calls `backendPorts().agents.run({dataset, turns, about: {entity: 'Template', id}, mayEdit: true})`. `agentTurns(messages, text)` builds the turns: it leaves out the panel's own notes, the request still `sending` and the reply still `streaming`, and puts the request last. An `AgentUnavailableError` sends the request to `sendViaNode`.
3. `sendViaNode` runs `prepareTemplateRequest` and `runEditSession` ([Agent tools](agent-tools.md)) over `languageModel.converse`.
4. The editor's model is available when the language model port has `converse` and answers `available()`. `refreshAssistant` asks only after the [first screen](../boot/first-screen.md) is open, and again each time the panel opens.
5. A chat is a `CollectionBlock` of kind `chat` (`CHAT_KIND`) with the template's id as its `slug`. A model's message is `generatedBy` a `ModelRun` of kind `chat`. Only the editor reads chats.
6. `ShapeStore.generateShapeDraft(description)` calls the language model with one forced tool, `define_model`, that fills a `ShapeDraft`. The draft goes through the same checks as one that a person builds, the errors go back to the model for a limited number of repair turns, and the result goes to the record-type editor for the person to review.
7. `AssistantStore` runs `runAssistant` ([Agent tools](agent-tools.md)) over `languageModel.converse` in the app. The space's [policy](../../data/spaces/policy.md) decides which tools it offers, and a conversation is stored in the space or in the person's own dataset.

</details>

<details><summary>Where in the code</summary>

- [createEditorSession.ts](../../../packages/editor/src/session/createEditorSession.ts): `send`, `sendViaAgent`, `sendViaNode`, `refreshAssistant`, `assistantAvailable`.
- [agentTurns.ts](../../../packages/editor/src/session/agentTurns.ts): `agentTurns`; [editorChats.ts](../../../packages/app-shell/src/shared/editorChats.ts): `CHAT_KIND`.
- [AssistantStore.ts](../../../packages/app-shell/src/shared/stores/AssistantStore.ts): `createAssistantStore`.
- [shapeGeneration.ts](../../../packages/app-shell/src/shared/ai/shapeGeneration.ts): `generateShapeDraft`, `define_model`; [ShapeStore.ts](../../../packages/app-shell/src/shared/stores/ShapeStore.ts).
- [agents.ts](../../../packages/backend-system/shared/src/agents.ts): `AgentTurn`, `AgentRunRequest`, `AgentUnavailableError`.
- The editor as a surface: [Editor](../../interface/templates/editor.md); the record-type editor: [Shapes](../../data/spaces/shapes.md); the block and `ModelRun` entities: [Entities](../../data/entities/README.md).

</details>
