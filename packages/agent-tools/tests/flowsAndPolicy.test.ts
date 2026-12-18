/**
 * The assistant's flow and rules tools: what reaches the host, what is refused before it does, and
 * who is offered them at all.
 */
import type { Policy, WorkflowDefinition } from '@we/backend-shared';
import { describe, expect, it } from 'vitest';

import { createFlowToolset, createPolicyToolset, FLOW_SAVE, type FlowSummary, POLICY_UPDATE } from '../src';

const flowHost = () => {
  const saved: { definition: WorkflowDefinition; isNew: boolean }[] = [];
  const flows: FlowSummary[] = [{ name: 'TaskStates', editable: false, records: 3 }];
  return {
    saved,
    toolset: createFlowToolset({
      list: () => Promise.resolve(flows),
      read: (name) => Promise.resolve(saved.find((s) => s.definition.name === name)?.definition ?? null),
      save: (definition, isNew) => {
        saved.push({ definition, isNew });
        if (isNew) flows.push({ name: definition.name, editable: true, records: 0 });
        return Promise.resolve();
      },
    }),
  };
};

const review = {
  name: 'TaskReview',
  entities: ['TaskBlock'],
  states: [{ name: 'Todo' }, { name: 'Doing' }, { name: 'Done', requires: [{ kind: 'approvals', count: 2 }] }],
  transitions: [
    { from: 'Todo', to: 'Doing' },
    { from: 'Doing', to: 'Done' },
  ],
};

describe('flows', () => {
  it('saves a flow where moving to Done needs two people, and then changes it', async () => {
    const { saved, toolset } = flowHost();
    expect((await toolset.call(FLOW_SAVE, review)).text).toBe('Made the flow TaskReview: Todo → Doing → Done.');
    expect(saved[0]).toMatchObject({ isNew: true, definition: { states: [{}, {}, { requires: [{ count: 2 }] }] } });
    expect((await toolset.call(FLOW_SAVE, review)).text).toMatch(/^Changed the flow/);
    expect(saved[1].isNew).toBe(false);
    expect(JSON.parse((await toolset.call('flow_read', { name: 'TaskReview' })).text)).toMatchObject({
      name: 'TaskReview',
    });
  });

  it('says back what entering each state takes, so a rule read another way shows at once', async () => {
    const asked: WorkflowDefinition[] = [];
    const toolset = createFlowToolset({
      list: () => Promise.resolve([]),
      read: () => Promise.resolve(null),
      save: () => Promise.resolve(),
      needs: (definition) => {
        asked.push(definition);
        return [
          { state: 'Proposed', needs: [] },
          { state: 'Agreed', needs: ['3 approvals from members', 'no objection from members'] },
        ];
      },
    });
    const rule = { allOf: [{ atLeast: 3 }, { noVeto: true }] };
    const consent = {
      name: 'Consent',
      states: [{ name: 'Proposed' }, { name: 'Agreed', requires: [{ kind: 'approvals', rule }] }],
      transitions: [{ from: 'Proposed', to: 'Agreed' }],
    };
    expect((await toolset.call(FLOW_SAVE, consent)).text).toBe(
      'Made the flow Consent: Proposed → Agreed. Entering Agreed takes 3 approvals from members, and no objection from members.',
    );
    // The rule reaches the host as it was written.
    expect(asked[0].states[1].requires).toEqual([{ kind: 'approvals', rule }]);
  });

  it('refuses a flow the backend would refuse, saying why', async () => {
    const { saved, toolset } = flowHost();
    const twice = { ...review, states: [{ name: 'Todo' }, { name: 'Todo' }] };
    expect((await toolset.call(FLOW_SAVE, twice)).text).toMatch(/Two states are called "Todo"/);
    expect((await toolset.call(FLOW_SAVE, { name: 'X' })).text).toMatch(/^Error: `states`/);
    expect((await toolset.call(FLOW_SAVE, { ...review, name: 'TaskStates' })).text).toMatch(/kept by the app/);
    expect(saved).toHaveLength(0);
  });
});

describe('the space’s rules', () => {
  const host = (start: Policy) => {
    let policy = start;
    const versions: Policy[] = [];
    return {
      versions,
      toolset: createPolicyToolset({
        read: () =>
          Promise.resolve({
            policy,
            sentences: policy.permissions.map((p) => `${JSON.stringify(p.by)} may ${p.action}.`),
            roles: [{ slug: 'admin', name: 'Admins' }],
          }),
        update: (next) => {
          versions.push(next);
          policy = next;
          return Promise.resolve();
        },
      }),
    };
  };
  const open: Policy = {
    format: 1,
    permissions: [
      { action: '*.create', by: ['member'] },
      { action: '*.delete', by: ['member'] },
      { action: 'Policy.edit', by: [{ role: 'admin' }] },
    ],
  };

  it('reads each rule beside its sentence, and changes them as a new version', async () => {
    const { versions, toolset } = host(open);
    const read = JSON.parse((await toolset.call('policy_read', {})).text);
    expect(read.rules[1]).toEqual({ says: '["member"] may *.delete.', permission: open.permissions[1] });

    const onlyAdmins = open.permissions.map((p) => (p.action === '*.delete' ? { ...p, by: [{ role: 'admin' }] } : p));
    const answer = await toolset.call(POLICY_UPDATE, { permissions: onlyAdmins });
    expect(answer.text).toMatch(/\[\{"role":"admin"\}\] may \*\.delete/);
    expect(versions).toHaveLength(1);
  });

  it('refuses rules nobody could ever change again, and rules that are frozen', async () => {
    const { versions, toolset } = host(open);
    const locked = open.permissions.filter((p) => p.action !== 'Policy.edit');
    expect((await toolset.call(POLICY_UPDATE, { permissions: locked })).text).toMatch(/^Error:/);
    const frozen = host({ ...open, frozen: true });
    expect((await frozen.toolset.call(POLICY_UPDATE, { permissions: open.permissions })).text).toMatch(/frozen/);
    expect(versions).toHaveLength(0);
  });
});
