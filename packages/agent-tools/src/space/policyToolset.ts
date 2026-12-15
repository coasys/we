/**
 * policy_read, policy_update — the space's rules: who may make, change and delete what.
 *
 * The rules are read as sentences beside the permissions they come from, so the model can tell the
 * person what a change will mean in the words the People page uses. A change gives the whole list
 * back; the host keeps the old rules as an earlier version, which is what undoing the change returns
 * to. Checked here with the backend's own rules first — including the one that refuses rules under
 * which nobody could ever change them again.
 */
import { type Permission, type Policy, POLICY_FORMAT, validatePolicy } from '@we/backend-shared';

import type { SessionToolset } from '../core/conversation';

export const POLICY_READ = 'policy_read';
export const POLICY_UPDATE = 'policy_update';

export interface PolicyToolsetOptions {
  /** The space's rules now, and each permission as a sentence, in the same order. */
  read(): Promise<{ policy: Policy; sentences: string[]; roles: { slug: string; name: string }[] }>;
  /**
   * Put new rules in place: a new version, the old one kept. Rejects with the reason it was refused.
   * Undoing it is the host's, which knows the rules it replaced.
   */
  update(policy: Policy): Promise<void>;
}

export function createPolicyToolset(options: PolicyToolsetOptions): SessionToolset {
  return {
    tools: [
      {
        name: POLICY_READ,
        description:
          'The space’s rules: who may make, change and delete what. Each permission comes with the sentence ' +
          `the person reads for it. Read before changing them with ${POLICY_UPDATE}.`,
        parameters: { type: 'object', properties: {} },
        writes: false,
      },
      {
        name: POLICY_UPDATE,
        description:
          'Change the space’s rules. Give the whole list of permissions, as policy_read answers them, changed. ' +
          'A permission is { action, by, except?, when? }: action is "Entity.create", "Entity.edit", ' +
          '"Entity.delete", a workflow\'s "workflow.start", "workflow.state.propose", "workflow.state.vote" or ' +
          '"workflow.complete", "Bundle.install" (setting the space up for an app), or a wildcard ("*.delete", ' +
          '"*.*.propose", "workflow.*"); by and except list actors — "anyone", "member", ' +
          '"author" (whoever made the record) or { role: slug }. For "only I can delete things": "*.delete" by ' +
          '[{ role: "admin" }]. The most specific action governs: "Post.delete" overrides "*.delete" for posts.',
        parameters: {
          type: 'object',
          properties: {
            permissions: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  action: { type: 'string' },
                  by: { type: 'array', items: {} },
                  except: { type: 'array', items: {} },
                  when: { type: 'object' },
                },
                required: ['action', 'by'],
              },
            },
          },
          required: ['permissions'],
        },
        writes: true,
        // Not a building step, so it asks even while the space is being set up: who may do what is
        // never changed without the person agreeing to it.
        confirm: () => 'Change who may do what in this space, for everyone in it?',
      },
    ],
    async call(name, args) {
      if (name === POLICY_READ) {
        const { policy, sentences, roles } = await options.read();
        return {
          text: JSON.stringify({
            rules: policy.permissions.map((permission, i) => ({ says: sentences[i], permission })),
            ...(policy.frozen ? { frozen: true } : {}),
            roles,
          }),
        };
      }
      if (name === POLICY_UPDATE) {
        if (!Array.isArray(args.permissions)) return { text: 'Error: Give `permissions`, the whole list, changed.' };
        const { policy: current } = await options.read();
        if (current.frozen) return { text: 'Error: This space’s rules are frozen: nobody may change them.' };
        const next: Policy = { format: POLICY_FORMAT, permissions: args.permissions as Permission[] };
        const problems = validatePolicy(next);
        if (problems.length) return { text: `Error: ${problems.join(' ')}` };
        try {
          await options.update(next);
          const { sentences } = await options.read();
          return { text: `The rules are now:\n${sentences.map((s) => `- ${s}`).join('\n')}` };
        } catch (error) {
          return {
            text: `Error: The rules were not changed: ${error instanceof Error ? error.message : String(error)}`,
          };
        }
      }
      return { text: `Error: Unknown tool: ${name}` };
    },
  };
}
