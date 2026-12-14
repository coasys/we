import { HOST_CONTRACTS } from './contracts';
import type { ContractMember, HostContract } from './types';

/**
 * The contracts' language-neutral listing, printed from their definitions: the JSON another host's
 * tooling reads, and the same as tables a person reads. Both are generated so the listing cannot
 * say something the definitions do not — the build writes them, and a contract edited without
 * regenerating shows up as a changed tracked file.
 */
export function renderContractSpec(contracts: readonly HostContract[] = HOST_CONTRACTS): {
  json: string;
  markdown: string;
} {
  return { json: `${JSON.stringify({ contracts }, null, 2)}\n`, markdown: renderMarkdown(contracts) };
}

/** A table cell: code spans for names and types, with the pipes a union type holds escaped. */
const code = (text: string) => `\`${text.replace(/\|/g, '\\|')}\``;
const cell = (text: string) => text.replace(/\|/g, '\\|').replace(/\n/g, ' ');

function table(head: string[], rows: string[][]): string[] {
  return [
    `| ${head.join(' | ')} |`,
    `| ${head.map(() => '---').join(' | ')} |`,
    ...rows.map((r) => `| ${r.join(' | ')} |`),
  ];
}

function args(member: ContractMember): string {
  if (!member.args?.length) return 'none';
  return member.args.map((arg) => code(`${arg.name}${arg.optional ? '?' : ''}: ${arg.type}`)).join(', ');
}

const events = (member: ContractMember) => (member.events.length ? member.events.map(code).join(', ') : '—');

/** A link to a spec section, from this listing in `docs/spec/host-contracts/`. */
const specLink = (definedBy: string) => `[${definedBy}](../${definedBy})`;
const definedBy = (member: ContractMember) => (member.definedBy ? specLink(member.definedBy) : '—');

function renderMarkdown(contracts: readonly HostContract[]): string {
  const lines: string[] = [
    '# Host contracts: members',
    '',
    'Every member of every contract, with its shape, its arguments, its capability group and the change',
    'events it is part of, and for state how fresh it is: `Own` for the person’s own change and `Peers`',
    'for somebody else’s ([Freshness](README.md#freshness)), `—` where the contract promises no timing;',
    'and whether it `Loads`: answers later than a template first draws, so its status reads `loading` until',
    'it has ([Read status](README.md#read-status)).',
    'The normative rules for reading this listing are in [the README](README.md); the same data, for',
    'tooling, is [`contracts.json`](contracts.json).',
    '',
    '| Contract | Namespace | Version | Members |',
    '| --- | --- | --- | --- |',
    ...contracts.map((p) => `| [${p.title}](#${p.id}) | ${code(p.namespace)} | ${p.version} | ${p.members.length} |`),
  ];

  for (const contract of contracts) {
    const state = contract.members.filter((m) => m.kind === 'state');
    const actions = contract.members.filter((m) => m.kind === 'action');
    lines.push(
      '',
      `## ${contract.id}`,
      '',
      `**${contract.title}, version ${contract.version}, written under ${code(contract.namespace)}.** ${contract.description}`,
    );
    if (contract.definedBy)
      lines.push('', `Defined by ${specLink(contract.definedBy)}: each member names its section.`);
    // A column for where each member is defined, only where some member says.
    const specColumn = contract.members.some((m) => m.definedBy);
    if (state.length) {
      lines.push('', '### State', '');
      lines.push(
        ...table(
          [
            'Member',
            'Shape',
            'Group',
            'Events',
            'Own',
            'Peers',
            'Loads',
            ...(specColumn ? ['Defined by'] : []),
            'Holds',
          ],
          state.map((m) => [
            code(m.path),
            code(m.shape ?? ''),
            code(m.group),
            events(m),
            m.freshness ? code(m.freshness.own) : '—',
            m.freshness ? code(m.freshness.peers) : '—',
            m.loads ? 'yes' : '—',
            ...(specColumn ? [definedBy(m)] : []),
            cell(m.description),
          ]),
        ),
      );
    }
    if (actions.length) {
      lines.push('', '### Actions', '');
      lines.push(
        ...table(
          ['Member', 'Arguments', 'Group', 'Ambient', 'Events', ...(specColumn ? ['Defined by'] : []), 'Does'],
          actions.map((m) => [
            code(m.path),
            args(m),
            code(m.group),
            m.ambient ? 'yes' : 'no',
            events(m),
            ...(specColumn ? [definedBy(m)] : []),
            cell(m.description),
          ]),
        ),
      );
    }
    lines.push('', '### Events', '');
    lines.push(
      ...table(
        ['Event', 'Changes', 'When'],
        contract.events.map((e) => [code(e.name), e.changes.map(code).join(', '), cell(e.description)]),
      ),
    );
    if (contract.elements?.length) {
      lines.push('', '### Elements', '');
      lines.push(
        ...table(
          ['Element', 'Props', 'Is'],
          contract.elements.map((e) => [
            code(e.type),
            e.props.map((p) => `${code(p.name)}: ${cell(p.description)}`).join(' '),
            cell(e.description),
          ]),
        ),
      );
    }
  }

  lines.push(
    '',
    '---',
    '',
    'Generated from [`contracts.ts`](../../../packages/schema-system/shared/src/contracts/contracts.ts) by',
    '`pnpm --filter @we/schema-shared generate:contracts`, which the package build runs. Do not edit it by hand.',
    '',
  );
  return lines.join('\n');
}
