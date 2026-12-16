import { HOST_CONTRACTS } from './contracts';
import type { ContractElement, ContractMember, HostContract } from './types';

/**
 * Namespaces a template names that are neutral surfaces rather than host members: records, declared
 * operations and the module stores are specified on their own and every host provides them, so a
 * reference to one never ties a template to WE.
 */
export const NEUTRAL_NAMESPACES: ReadonlySet<string> = new Set(['record', 'ops', 'modules']);

/** Every contract by the namespace its members are written under. */
export const CONTRACT_NAMESPACES: ReadonlyMap<string, HostContract> = new Map(
  HOST_CONTRACTS.map((contract) => [contract.namespace, contract]),
);

/** Every contract member by path, with the contract that holds it. */
export const CONTRACT_MEMBERS: ReadonlyMap<string, { contract: HostContract; member: ContractMember }> = new Map(
  HOST_CONTRACTS.flatMap((contract) => contract.members.map((member) => [member.path, { contract, member }])),
);

/** Every element a contract brings, by its node type, with the contract that brings it. */
export const CONTRACT_ELEMENTS: ReadonlyMap<string, { contract: HostContract; element: ContractElement }> = new Map(
  HOST_CONTRACTS.flatMap((contract) =>
    (contract.elements ?? []).map((element) => [element.type, { contract, element }] as const),
  ),
);

/** The contract holding `namespace.member`, if any. Only the first two segments of a deeper path count. */
export function contractOf(path: string): HostContract | undefined {
  const [namespace, member] = path.split('.');
  return CONTRACT_MEMBERS.get(`${namespace}.${member}`)?.contract;
}

/**
 * The contract member called `name`, whichever contract holds it — member names are unique across the
 * contracts. What a validator offers when a template names a store member that is not there because
 * it is a contract's: `routeStore.params` is `navigation.params`.
 */
export function contractMemberNamed(name: string): ContractMember | undefined {
  for (const { member } of CONTRACT_MEMBERS.values())
    if (member.path.slice(member.path.indexOf('.') + 1) === name) return member;
  return undefined;
}
