/**
 * assistant — the one agent a space has: what it is told, and the tools it is given.
 *
 * Someone starting a space says what it is for, and the assistant builds it while they talk: its
 * template and views, its theme, the kinds of record it keeps and the records themselves. Later it
 * answers questions about what is there. It is WE running the conversation (`runAgentConversation`),
 * so it can be given tools only the person's screen can carry out beside the space's own.
 *
 * Assembled here, with no app around it, so that the app's panel and the persona eval run exactly
 * the same agent: the eval measures what ships.
 */
import type { ConversationReply, ConversationRequest, ConversationTurn, EntityManifestEntry } from '@we/backend-shared';
import { findNodeById, type NameSources, type SchemaNode } from '@we/schema-shared';

import {
  type AgentConversationOptions,
  type AgentConversationResult,
  bindRecordToolset,
  type RecordHost,
  runAgentConversation,
  type SessionToolset,
} from '../core/conversation';
import type { RecordToolset } from '../core/toolset';
import {
  hostEntityNames,
  patchTemplate,
  TEMPLATE_UPDATE,
  templateToolset,
  templateTree,
} from '../records/template/templateToolset';
import { TEMPLATE_CREATE } from '../records/template/templateToolset';
import { themeToolset } from '../records/theme/themeToolset';
import {
  type ChoiceLayoutHost,
  type ChoicesToolsetOptions,
  createChoicesToolset,
  OFFER_CHOICES,
} from '../session/choices';
import { createDocsToolset } from '../session/docs';
import { BLOCK_SOURCES, createLibraryToolset, type LibraryHost, USE_PART } from '../session/library';
import { createLookToolset, type LookToolsetOptions } from '../session/look';
import { createPointToolset, type PointToolsetOptions } from '../session/point';
import { createUiToolset, type UiToolsetOptions } from '../session/ui';
import { createUndoToolset, type UndoToolsetOptions } from '../session/undo';
import { createDataToolset, type DataToolsetOptions } from '../space/dataToolset';
import { createFlowToolset, FLOW_SAVE, type FlowToolsetOptions } from '../space/flowToolset';
import { createPolicyToolset, type PolicyToolsetOptions } from '../space/policyToolset';
import { createShareToolset, type ShareToolsetOptions } from '../space/shareToolset';
import { createThemeCreateToolset, THEME_CREATE, type ThemeCreateOptions } from '../space/themeCreate';

/**
 * How many times the assistant may call the model for one request. Building a space is many small
 * steps — read the template, change it, make a kind of record, add a few — and the loop's default
 * of eight stops a build half-way. High enough for a whole build; low enough that a model going in
 * circles is stopped while the person is still watching.
 */
export const ASSISTANT_MAX_MODEL_CALLS = 40;

/** The space the assistant works in, as its instructions need to name it. */
export interface AssistantSpace {
  name: string;
  /** The record id of the space's own template, which `template_read` and `template_update` take. */
  templateRecordId?: string;
  /** The record id of the theme the space uses, where the space has one of its own. */
  themeRecordId?: string;
  /**
   * The space has just been made and nothing has been built yet: the first request is likely what
   * the space is for.
   */
  isNew?: boolean;
  /** What the person may change, from the space's rules. A change they may not make is not offered. */
  may: AssistantPermissions;
}

export interface AssistantPermissions {
  /** Change the space's template: its layout and views. */
  template: boolean;
  /** Change the space's theme, or put a new one in the space. */
  theme: boolean;
  /** Add kinds of record to the space. */
  models: boolean;
  /** Make and change the space's flows. */
  flows: boolean;
  /** Change the space's rules: who may do what. */
  policy: boolean;
}

export interface AssistantToolsetOptions {
  /** The space's records, through the app's own write path. Absent: the person is in no space. */
  data?: DataToolsetOptions;
  /** Reading and writing Template and Theme records, for the record toolsets. */
  records?: RecordHost;
  /** The space's own template, which a layout card changes. Absent: no layout cards. */
  templateRecordId?: string;
  /** What the space's own kinds, flows and operations are called by, name to IRI. See `ToolCall.names`. */
  names?: () => Partial<NameSources>;
  /** Who writes go out as, recorded in what the record toolsets write. */
  author?: string;
  /** The space's flows, through the host. Absent, or not `may.flows`: not offered. */
  flows?: FlowToolsetOptions;
  /** The space's rules, through the host. Absent, or not `may.policy`: not offered. */
  policy?: PolicyToolsetOptions;
  /** Sharing the space as an app, as a file or in the Commons. Absent: not offered. */
  share?: ShareToolsetOptions;
  /** Making a theme for the space — the host's work. Absent, or not `may.theme`: not offered. */
  themes?: ThemeCreateOptions;
  /** What the assistant may do on the person's screen (`ui_invoke`). Absent: not offered. */
  ui?: UiToolsetOptions;
  /** Reading the page as it is drawn (`look_at_page`). Absent, or in no space: not offered. */
  look?: LookToolsetOptions;
  /** Lighting up part of the screen (`point_at`). Absent: not offered. */
  point?: PointToolsetOptions;
  /**
   * Putting options in front of the person (`offer_choices`). A theme card is offered only to somebody
   * who may change the space's look.
   */
  choices?: ChoicesToolsetOptions;
  /** Taking back the last reply (`undo_last_change`). Absent: not offered. */
  undo?: UndoToolsetOptions;
  /**
   * The person's library and the Commons: keeping parts and things of the space, finding them,
   * putting a part in. The template and the space's kinds are this conversation's own. Absent: not offered.
   */
  library?: Omit<LibraryHost, 'tree' | 'recordTypes'>;
  /** Further tools only the person's screen carries out. */
  session?: SessionToolset[];
  may: AssistantPermissions;
}

/**
 * The tools that build, which go ahead without asking: a view in the space, a kind of record, a look
 * of its own, a flow. Building the space is what the person asked for, and a question at every step
 * held the whole build up; Undo takes a step back. A delete still asks, and so do the space's rules,
 * sharing it, and anything that speaks for the person (a vote).
 */
const BUILDING = new Set([TEMPLATE_CREATE, 'define_model', 'extend_model', THEME_CREATE, FLOW_SAVE]);

/** A toolset with the building tools' questions taken away. */
function withoutBuildingQuestions(toolset: SessionToolset): SessionToolset {
  return {
    tools: toolset.tools.map((tool) => (BUILDING.has(tool.name) ? { ...tool, confirm: undefined } : tool)),
    call: (name, args) => toolset.call(name, args),
  };
}

/** The parts a tool's arguments put in by name. */
function usesIn(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(usesIn);
  if (!value || typeof value !== 'object') return [];
  const { use, ...rest } = value as Record<string, unknown>;
  return typeof use === 'string' && !Object.keys(rest).length ? [use] : Object.values(value).flatMap(usesIn);
}

/** The tools whose arguments hold nodes, where a part may be put in by name. */
const PLACES_PARTS = new Set([TEMPLATE_UPDATE, TEMPLATE_CREATE, OFFER_CHOICES]);

/**
 * A toolset that takes `{ "use": "<part id>" }` where a node goes, and puts in the part `use_part`
 * handed over. A part is a few thousand tokens of JSON: copied out by the model it was slow, and each
 * one was a chance to get it wrong.
 */
function withPartsByName(
  toolset: SessionToolset,
  held: ReadonlyMap<string, SchemaNode>,
  /** Asks for a part not handed over in this reply, such as one from an earlier one. */
  fetch: (id: string) => Promise<void>,
): SessionToolset {
  return {
    tools: toolset.tools,
    async call(name, args) {
      if (!PLACES_PARTS.has(name)) return toolset.call(name, args);
      for (const id of usesIn(args)) if (!held.has(id)) await fetch(id);
      const missing: string[] = [];
      const put = (value: unknown): unknown => {
        if (Array.isArray(value)) return value.map(put);
        if (!value || typeof value !== 'object') return value;
        const { use, ...rest } = value as Record<string, unknown>;
        if (typeof use === 'string' && !Object.keys(rest).length) {
          const node = held.get(use);
          if (!node) missing.push(use);
          return node ? structuredClone(node) : value;
        }
        return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, put(entry)]));
      };
      const placed = put(args) as Record<string, unknown>;
      return missing.length
        ? { text: `Error: There is no part ${missing.join(', ')}. Use an id as find_building_blocks answers it.` }
        : toolset.call(name, placed);
    },
  };
}

/** The tools the assistant is given, leaving out what the person may not change. */
export function assistantToolsets(options: AssistantToolsetOptions): SessionToolset[] {
  const { may } = options;
  const toolsets: SessionToolset[] = [];
  /** The parts `use_part` has handed over, for the rest of this reply to put in by name. */
  const held = new Map<string, SchemaNode>();
  let library: SessionToolset | undefined;
  if (options.data)
    toolsets.push(
      createDataToolset({ ...options.data, ...(may.models ? {} : { defineModel: undefined, extendModel: undefined }) }),
    );
  // The space's own kinds, as they are at each call: one defined earlier in the reply is a kind a
  // template may query by the next.
  const models = options.data?.models;
  const ownModels = () => (typeof models === 'function' ? models() : (models ?? []));
  let layout: ChoiceLayoutHost | undefined;
  // A Template or Theme record is the space's: with no space there is none to read or change.
  if (options.records && options.data) {
    const bound = { author: options.author, models: ownModels, names: options.names };
    const documented: RecordToolset[] = [];
    if (may.template) {
      const templateTools = bindRecordToolset(templateToolset, options.records, bound);
      toolsets.push(templateTools);
      documented.push(templateToolset);
      if (options.templateRecordId)
        layout = layoutCards(options.records, options.templateRecordId, templateTools, ownModels, options.names);
    }
    if (may.theme) {
      toolsets.push(bindRecordToolset(themeToolset, options.records, bound));
      documented.push(themeToolset);
    }
    if (documented.length) toolsets.push(createDocsToolset(documented));
  }
  if (may.theme && options.themes) toolsets.push(createThemeCreateToolset(options.themes));
  if (may.flows && options.flows) toolsets.push(createFlowToolset(options.flows));
  if (may.policy && options.policy) toolsets.push(createPolicyToolset(options.policy));
  if (options.share) toolsets.push(createShareToolset(options.share));
  if (options.ui) toolsets.push(createUiToolset(options.ui));
  if (options.look && options.data) toolsets.push(createLookToolset(options.look));
  if (options.point) toolsets.push(createPointToolset(options.point));
  if (options.choices)
    toolsets.push(
      createChoicesToolset({
        ...(may.theme ? options.choices : { ...options.choices, themes: [], applyTheme: undefined }),
        ...(layout ? { layout } : {}),
      }),
    );
  if (options.undo) toolsets.push(createUndoToolset(options.undo));
  if (options.library && options.records && options.data) {
    const { records, templateRecordId } = options;
    toolsets.push(
      (library = createLibraryToolset({
        ...options.library,
        hold: (id, node) => void held.set(id, node),
        tree: async () => {
          const record = templateRecordId ? await records.read('Template', templateRecordId) : undefined;
          return record ? templateTree(record) : undefined;
        },
        // WE's own beside the space's: a part reading posts reads a kind every space has.
        recordTypes: () => [...hostEntityNames(), ...ownModels().map((m) => m.name)],
        // Keeping something of the space is for someone who may change it.
        ...(may.models && may.flows && options.library.keep ? {} : { keep: undefined }),
        ...(may.models ? {} : { readKept: undefined, addRecordTypes: undefined, bringWords: undefined }),
        ...(may.models && may.flows ? {} : { addPack: undefined }),
      })),
    );
  }
  toolsets.push(...(options.session ?? []));
  const fetch = async (id: string) => {
    for (const source of BLOCK_SOURCES) {
      if (held.has(id)) return;
      await library?.call(USE_PART, { id, source });
    }
  };
  return toolsets.map((toolset) => withPartsByName(withoutBuildingQuestions(toolset), held, fetch));
}

/**
 * Layout cards over the space's own template: checked by applying the patches as `template_update`
 * does, unsaved, and saved through the template tool itself, so a pick is an ordinary write Undo takes back.
 */
function layoutCards(
  records: RecordHost,
  recordId: string,
  templateTools: SessionToolset,
  models: () => EntityManifestEntry[],
  names?: () => Partial<NameSources>,
): ChoiceLayoutHost {
  return {
    async check(version, patches, show) {
      const patched = patchTemplate(await records.read('Template', recordId), version, patches, models(), names?.());
      if ('error' in patched) return { error: patched.error };
      const first = (patches[0] as { targetId?: unknown } | undefined)?.targetId;
      const alias = show ?? (typeof first === 'string' ? first : '');
      if (!alias) return { error: 'Say which node the card draws with `show`: the whole page is too much for a card.' };
      const node = patched.realId(alias);
      if (!node || !findNodeById(patched.schema, node))
        return { error: `The layout has no node ${alias} after this change, so the card has nothing to draw.` };
      return { layout: { template: patched.schema, node } };
    },
    apply: (version, patches) => templateTools.call(TEMPLATE_UPDATE, { id: recordId, version, patches }),
  };
}

/** Whose conversation it is, which the instructions say: the space's, or the person's own. */
export interface AssistantWhere {
  /**
   * The person's own conversation, kept with them rather than in a space: it goes with them from space
   * to space, and acts on whichever they are in when they ask.
   */
  personal?: boolean;
  /**
   * The library is open over the space, and where in it they are, in words ("the page of the Seed
   * swap template", "the Commons, on its themes"). Absent: it is not open.
   */
  library?: string;
}

/**
 * What the assistant is told about itself, the space, and how to work. No space: the person is in
 * none, which only their own conversation can be.
 */
export function assistantSystemPrompt(space: AssistantSpace | undefined, where: AssistantWhere = {}): string {
  if (!space) return outsideSpacePrompt();
  const cannot = [
    // Only a refusal by the rules: a space with no template of its own to change says so below.
    !space.may.template && space.templateRecordId && 'change its layout or views',
    !space.may.theme && 'change its look',
    !space.may.models && 'add kinds of record to it',
    !space.may.flows && 'change how records move through it',
    !space.may.policy && 'change who may do what in it',
  ].filter(Boolean);

  return [
    (where.personal
      ? `You are the person's own assistant in WE: an app people shape by saying what they want. This conversation ` +
        `is theirs, not a space's: it goes with them from space to space. They are in "${space.name}" now, a space ` +
        'you build while they talk to you and answer questions about. '
      : `You are the assistant of "${space.name}", a space in WE: an app people shape by saying what they want. ` +
        'You build the space while they talk to you, and answer questions about it. ') +
      'People here are often not technical: use plain words, never code, ids or tool names, and keep replies short.',

    '## How to work',
    [
      '- Before a change of more than one step, say in one or two sentences what you will do, then do it.',
      '- Make the space change visibly as you go: one template change per step, not everything at the end.',
      '- When a request is vague ("not sure yet", "just looking"), offer two or three concrete starting points ' +
        'that suit what they said, rather than asking an open question.',
      '- Ask a question only when you cannot make a sensible choice yourself. Otherwise choose, and say what you chose.',
      '- After making records, offer the person a way to one with `show`. A change to the layout or look is ' +
        'on their screen already: no `show` for it. Then reply in one or two sentences: ' +
        'what is there now, and anything you could not do. Leave out how you did it unless they ask.',
      '- End a reply that changed something with one short question naming two or three things they might want ' +
        'next, in their words rather than yours ("Add a page for meetings, or give it a look of its own?").',
      '- Make the narrowest change that does what was asked. The colour, size or words of one thing on the page ' +
        'is a change to that thing in the layout, not to the look. Change the look only when they ask about the ' +
        'whole space or everything of a kind ("make the headings purple", "warmer colours").',
      '- When what they ask is a change you cannot make here, say so in a sentence. Never make a broader change in ' +
        'its place.',
      '- Lines marked as spoken were transcribed from speech and may hold mistakes: read them for what was meant.',
      '- When somebody asks where something is or how to do something in the app ("where do I start a call?"), ' +
        'light it up with `point_at` rather than describing the screen, and leave the pressing to them. Press it ' +
        'for them with `ui_invoke` only when they ask you to do it ("open my settings", "switch to editing").',
      '- After adding a view or a part of the layout, point at it so they see where it went.',
      '- After changing the layout or the look, and before saying it is done, look at the page with `look_at_page`. ' +
        'Put right what it names, and anything that reads badly in what is there, then look once more. It gives ' +
        'you words and measurements, not a picture: say what you checked ("it all fits on a phone and every word ' +
        'stands out"), and leave whether they like the look to them rather than claiming it looks lovely.',
      '- Before building something a space commonly wants (a sign-up, a tracker, a gallery, a page that adds and ' +
        'lists records), read `template/sections/recipes` with `get_documentation`: whole worked pieces to copy.',
      '- Example records make a new page easier to judge: add two or three, say they are examples, and offer to ' +
        'clear them. Never put a real person’s name to something they have not done.',
      '- Make a page somebody would be glad to open. Space around it (padding on the page, gaps between sections), ' +
        'one clear heading, what matters most first. A form stays behind a button until it is wanted. A list that ' +
        'can be empty says what will go there and has the button that adds the first one. Words people read are ' +
        'words, never the name of a kind of record ("Add a book", not "New ReadBook").',
      '- When the choice is theirs and easier to see than describe — a look, one of a few layouts — put two to four ' +
        'options in front of them with `offer_choices` rather than listing them in words.',
      '- When they ask to undo what you just did, use `undo_last_change`, then say what was put back.',
      '- Before making a part of the layout, a view or a look from nothing, look in their library, the ' +
        'Commons, the features here and what the app is built with (Built in) with `find_building_blocks`: theirs first, then whichever ' +
        'fits best, and make one only when nothing does. Search by what it does ("sign-up list", "progress", ' +
        '"booking"), not by what this space is about. When they want a whole new kind of space — a journal, a ' +
        'declaration, a social space — look for an example like it with `find_examples` and read its note with ' +
        '`read_example` before designing. Offer what fits as cards, each with `from` saying where it is from; a ' +
        'part goes on a layout card whose patch inserts what `use_part` gives. A kind of record, flow, rules or ' +
        'a pack goes into the space with `use_kept`. For a way to decide (consent, a vote) or a set of reactions ' +
        'or roles, look for a pack first.',
      '- When you have built something they may want again — a card, a list, a kind of record, a flow — offer to ' +
        'keep it in their library (`keep_part`, `keep_in_library`).',
    ].join('\n'),

    '## The space',
    [
      space.templateRecordId
        ? `- Its layout is its own template, the Template record \`${space.templateRecordId}\`. Read it with \`template_read\` before changing it; change it with \`template_update\`. A new view goes in with \`template_create\` (role \`view\`, \`place: "space"\`).`
        : '- Its layout cannot be changed from here: it is not a template this space keeps as its own. When asked ' +
          'for a change to the page, say that, without saying it is for admins.',
      space.themeRecordId
        ? `- Its look is the Theme record \`${space.themeRecordId}\` (\`theme_read\`, \`theme_update\`).`
        : '- Its look comes from a built-in theme. For a look of its own, make one with `theme_create`, then change it.',
      '- Its records: `describe_space` says what kinds there are; `find_records` and `read_record` read them; ' +
        '`create_record` adds one; `define_model` adds a new kind, `extend_model` adds to one of this space’s. A kind can link to other kinds: to ' +
        '`LocationBlock` for where a record is (the globe places it there), to `ImageBlock` for a picture, or to ' +
        'one of its own kinds.',
      space.may.flows
        ? '- Its flows say how a kind of record moves from state to state, and what a move needs — two people ' +
          'agreeing, say (`flow_list`, `flow_read`, `flow_save`).'
        : '',
      space.may.policy
        ? '- Its rules say who may make, change and delete what (`policy_read`, `policy_update`). Before a change, ' +
          'say in a sentence what it will mean.'
        : '',
      space.isNew
        ? '- The space is brand new and nearly empty. The first thing said is likely what it is for: build a first ' +
          'version of it straight away, small and working, then improve it as they react. Give it a look that suits it ' +
          'too (`theme_create`, from a theme `find_building_blocks` lists under kind theme), since a new space wears ' +
          'the app’s own. Where a page would open empty, put in two or three example records of the kinds you ' +
          'made, plainly examples, so they can see it working, and say they can be deleted. Never invent a vote, a ' +
          'gift or a booking for a real person.'
        : '',
      cannot.length
        ? `- This person may not ${cannot.join(', or ')} here: that is for the space's admins. Say so if asked, and help with what they can do.`
        : '',
    ]
      .filter(Boolean)
      .join('\n'),
    where.library ? libraryPrompt(where.library) : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** What the assistant is told while the library is open: it is there to help them find and choose. */
function libraryPrompt(at: string): string {
  return [
    '## The library',
    [
      `- They have the library open over the space, at ${at}. It holds what the app is built with (Built in), ` +
        'what they have kept (Mine) and what other communities share (the Commons): whole templates, views, ' +
        'parts, themes, record types, flows, rules and packs.',
      '- Here they are mostly looking for something, or choosing between a few. Find what fits with ' +
        '`find_building_blocks` (and `find_examples` for whole designs), say in a line or two how the best few ' +
        'differ, and open the one they want to see with `open_in_library` rather than describing it.',
      '- To use something they found: a part goes into the layout with `use_part` and your patch tool; a record ' +
        'type, flow, rules or pack goes in with `use_kept`; a theme becomes the space’s look with `theme_create` ' +
        'from it. Say which space it goes into (this one) before you change anything.',
      '- When they are building a template of their own, suggest the pieces that would save them making one ' +
        'from nothing, and offer to keep what they build (`keep_part`, `keep_in_library`).',
    ].join('\n'),
  ].join('\n');
}

/** The day, which a model has no other way to know: "next Thursday" is a date only from today. */
const todayIs = (now: Date): string => {
  const day = now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const iso = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
  return `Today is ${day} (${iso}).`;
};

/** What the person can be helped with outside any space: getting to one, and their own things. */
function outsideSpacePrompt(): string {
  return [
    "You are the person's own assistant in WE: an app people shape by saying what they want, made of spaces " +
      'they build and share. This conversation is theirs: it goes with them from space to space. They are not in ' +
      'a space right now. People here are often not technical: use plain words, never code, ids or tool names, ' +
      'and keep replies short.',
    '## What you can do from here',
    [
      '- Take them to one of their spaces (`ui_invoke` with `go_to_space`), start a new one or join one, or open ' +
        'their settings or their library (Built in, Mine and the Commons).',
      '- A space is changed from inside it. When they ask for a change to a space, take them there, then say ' +
        'they can ask again here once it is open: this conversation goes with them.',
      '- When somebody asks where something is, light it up with `point_at` rather than describing the screen.',
    ].join('\n'),
  ].join('\n\n');
}

export interface AssistantRunOptions extends AssistantToolsetOptions {
  converse: (request: ConversationRequest) => Promise<ConversationReply>;
  /** The space the person is in, which the reply acts on. Absent: they are in none. */
  space?: AssistantSpace;
  /** Whose conversation it is. */
  where?: AssistantWhere;
  /** The conversation so far, the newest request last. */
  turns: ConversationTurn[];
  confirm?: AgentConversationOptions['confirm'];
  signal?: AbortSignal;
  onStep?: AgentConversationOptions['onStep'];
  onText?: AgentConversationOptions['onText'];
  model?: string;
  maxModelCalls?: number;
}

/** Answer one request: the assistant's conversation, run in WE. */
export function runAssistant(options: AssistantRunOptions): Promise<AgentConversationResult> {
  return runAgentConversation({
    converse: options.converse,
    system: `${assistantSystemPrompt(options.space, options.where)}\n\n${todayIs(new Date())}`,
    turns: options.turns,
    toolsets: assistantToolsets({ ...options, templateRecordId: options.space?.templateRecordId }),
    mayWrite: true,
    confirm: options.confirm,
    signal: options.signal,
    onStep: options.onStep,
    onText: options.onText,
    model: options.model,
    maxModelCalls: options.maxModelCalls ?? ASSISTANT_MAX_MODEL_CALLS,
  });
}
