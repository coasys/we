import { WE_VOCABULARY } from '@we/template-kit';

/**
 * WE's vocabulary classes as Social DNA shows them — labels, glyphs, the store list two of them are
 * read from — are the kit's (`WE_VOCABULARY`), which the space settings' Advanced tab reads as well.
 */
export { WE_VOCABULARY, type WeVocabularyClass } from '@we/template-kit';

/** Their names, as an expression's list literal. */
export const VOCABULARY_NAMES = `[${WE_VOCABULARY.map((cls) => `'${cls.name}'`).join(', ')}]`;
