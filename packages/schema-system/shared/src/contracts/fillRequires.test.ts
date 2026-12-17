import { describe, expect, it } from 'vitest';

import { keptRequirements, withRequirements } from './fillRequires';

const template = (requires: unknown, children: unknown[]) => ({
  schemaVersion: 2,
  meta: { name: 'T', description: '', icon: '', ...(requires === undefined ? {} : { requires }) },
  type: 'Column',
  children,
});
const body = [
  { type: '$part', props: { id: 'polls.pollComposer' } },
  { type: 'we-button', props: { text: 'Home', onClick: { $invoke: 'navigation.navigate', args: ['~/'] } } },
  { type: 'we-text', children: [{ $: 'monthLabel({ offset: 1 })' }] },
];

describe('withRequirements', () => {
  it('lists the modules, contracts, functions and core catalog the body names', () => {
    const { requires } = withRequirements(template({ contracts: {} }, body)).meta as { requires: object };
    expect(requires).toEqual({
      contracts: { navigation: expect.stringMatching(/^\^/) as string },
      modules: { polls: '*' },
      functions: { calendar: expect.stringMatching(/^\^/) as string },
      catalogs: { core: '^1' },
    });
  });

  it('keeps what is written, an optional entry included, and answers the same object when nothing is missing', () => {
    const written = template(
      {
        contracts: {},
        optionalContracts: { navigation: '^0.1' },
        optionalModules: { polls: '*' },
        functions: { calendar: '*' },
        catalogs: { core: '^1' },
      },
      body,
    );
    expect(withRequirements(written)).toBe(written);
  });

  it('leaves a template written for one host alone', () => {
    const plain = template(undefined, body);
    expect(withRequirements(plain)).toBe(plain);
  });
});

describe('keptRequirements', () => {
  const before = template({ contracts: {}, catalogs: { core: '^1' }, recordTypes: { Old: 'we://mine/Old' } }, []);

  it('puts back the keys a patch to requires took away', () => {
    const after = template({ recordTypes: { Book: 'we://guess/Book' } }, []);
    expect(keptRequirements(before, after).meta).toMatchObject({
      requires: { contracts: {}, catalogs: { core: '^1' }, recordTypes: { Book: 'we://guess/Book' } },
    });
  });

  it('corrects a name listed for the first time to what it means here, and leaves one already listed', () => {
    const after = template({ recordTypes: { Old: 'we://mine/Old', Book: 'we://guess/Book' } }, []);
    const names = { recordTypes: { Book: 'we://shape/1/Book', Old: 'we://other/Old' } };
    expect(keptRequirements(before, after, names).meta).toMatchObject({
      requires: { recordTypes: { Old: 'we://mine/Old', Book: 'we://shape/1/Book' } },
    });
  });
});
