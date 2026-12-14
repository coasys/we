/**
 * The graph library as placeable parts: each fragment in `./library` drawn over the sample workspace
 * in `./samples`, so a part shows what it is the moment it is placed. Binding one to a space's own
 * records is a matter of replacing its `seeds` with a query.
 */
import type { SchemaNode } from '@we/schema-shared';

import {
  conversationTree,
  crossSpaceReferences,
  knowledgeMapCard,
  mindMap,
  peopleNetwork,
  rolesChart,
  taskDependencies,
  timeBands,
  topicMap,
} from './library';
import {
  CONVERSATIONS,
  FIVE_WEEKS,
  GARDEN_PLAN,
  KNOWLEDGE_MAP,
  PEOPLE,
  ROLES,
  type SampleGraph,
  SPACES,
  TASKS,
  TOPICS,
} from './samples';

export interface GraphLibraryPart {
  label: string;
  description: string;
  node: SchemaNode;
}

const literal = (graph: SampleGraph) => ({ literal: true as const, ...graph });

export const GRAPH_LIBRARY_PARTS: Record<string, GraphLibraryPart> = {
  knowledgeMap: {
    label: 'Knowledge map',
    description: 'Every kind of record in a space and the links between them, by area.',
    node: knowledgeMapCard({
      seeds: literal(KNOWLEDGE_MAP),
      title: 'Riverside Commons · knowledge map',
      subtitle: '23 records · 33 links',
      types: {
        topic: { label: 'Topic', color: 'teal', solid: true },
        post: { label: 'Post', color: 'blue' },
        person: { label: 'Person', color: 'pink', person: true },
        task: { label: 'Task', color: 'orange' },
        collection: { label: 'Collection', color: 'purple' },
        event: { label: 'Event', color: 'green' },
      },
      clusterBy: 'data.cluster',
      clusters: {
        garden: { at: [210, 310] },
        repair: { at: [560, 340] },
        tools: { at: [540, 150] },
        meta: { at: [220, 130] },
        guides: { at: [390, 250] },
      },
    }),
  },
  conversationTree: {
    label: 'Conversation tree',
    description: 'Threads of replies, each reply beside the one it answers.',
    node: conversationTree({
      seeds: literal(CONVERSATIONS),
      title: 'Garden chat · reply trees',
      subtitle: '4 threads · 17 replies',
    }),
  },
  peopleNetwork: {
    label: 'People network',
    description: 'Who replies to whom, sized by how much each person wrote.',
    node: peopleNetwork({
      seeds: literal(PEOPLE),
      title: 'Who replies to whom',
      subtitle: 'Last 90 days · size = messages, line = replies exchanged',
      groups: {
        garden: { label: 'Garden', color: 'green' },
        repair: { label: 'Repair café', color: 'teal' },
        tools: { label: 'Tool library', color: 'orange' },
        events: { label: 'Events', color: 'purple' },
      },
    }),
  },
  mindMap: {
    label: 'Mind map',
    description: 'One idea in the middle and its branches out to both sides.',
    node: mindMap({ seeds: literal(GARDEN_PLAN), title: 'Garden plan · mind map', subtitle: '6 branches · 20 ideas' }),
  },
  rolesChart: {
    label: 'Roles chart',
    description: "A space's circles and the roles in them, with who holds each.",
    node: rolesChart({
      seeds: literal(ROLES),
      title: 'Roles · Riverside Commons',
      subtitle: '2 circles · 18 roles · 1 open seat',
      key: [
        { label: 'Stewards', color: 'purple', kind: 'square' },
        { label: 'Garden WG', color: 'green', kind: 'square' },
        { label: 'open seat', kind: 'outline' },
      ],
    }),
  },
  taskDependencies: {
    label: 'Task dependencies',
    description: 'Tasks in the order they can be done, each after what it waits on.',
    node: taskDependencies({
      seeds: literal(TASKS),
      title: 'Repair café · task dependencies',
      subtitle: '14 tasks · arrows point from prerequisite to dependant',
      statuses: {
        done: { label: 'Done', color: 'green', mark: 'check' },
        doing: { label: 'In progress', color: 'blue', mark: 'half' },
        todo: { label: 'To do', color: 'text-muted', mark: 'dashed' },
        blocked: { label: 'Blocked', color: 'red', mark: 'cross' },
      },
    }),
  },
  timeBands: {
    label: 'Time bands',
    description: 'Things on the day they happened, a band per week, each pointing at what it followed.',
    node: timeBands({
      seeds: literal(FIVE_WEEKS),
      title: 'Five weeks at Riverside',
      subtitle: 'Bands are weeks · lines point to what an item refers back to',
      kinds: {
        post: { label: 'Post', color: 'blue' },
        event: { label: 'Event', color: 'green' },
        decision: { label: 'Decision', color: 'purple' },
        task: { label: 'Task done', color: 'orange' },
      },
      rows: ['Nov 16', 'Nov 23', 'Nov 30', 'Dec 7', 'Dec 14'],
    }),
  },
  topicMap: {
    label: 'Topic map',
    description: 'Posts gathered by topic, each topic a region of its colour.',
    node: topicMap({
      seeds: literal(TOPICS),
      title: 'Topics in Riverside Commons',
      subtitle: '25 posts in 5 topics',
      topics: {
        garden: { label: 'Garden', color: 'green', at: [190, 165] },
        repair: { label: 'Repair café', color: 'teal', at: [560, 165] },
        tools: { label: 'Tool library', color: 'orange', at: [585, 360] },
        events: { label: 'Events', color: 'purple', at: [160, 380] },
        gov: { label: 'Governance', color: 'blue', at: [370, 280] },
      },
    }),
  },
  crossSpace: {
    label: 'Cross-space references',
    description: 'Records in neighbouring spaces and the references between them.',
    node: crossSpaceReferences({
      seeds: literal(SPACES),
      title: 'References across spaces',
      subtitle: '4 spaces · 8 cross-space references',
      spaces: {
        river: { label: 'Riverside Commons', color: 'blue', at: [190, 168] },
        coop: { label: 'Northside Food Co-op', color: 'green', at: [540, 168] },
        makers: { label: 'Makers Guild', color: 'orange', at: [190, 360] },
        council: { label: 'Town Council Watch', color: 'purple', at: [540, 360] },
      },
    }),
  },
};
