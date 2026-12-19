/** A front door: what this place is, how it works, what people make here, and who to ask. */
import type { Block } from '../part.ts';
import {
  $,
  adding,
  avatar,
  button,
  col,
  date,
  display,
  each,
  grid,
  heading,
  icon,
  invoke,
  list,
  nameOf,
  nothing,
  patch,
  press,
  primary,
  row,
  set,
  small,
  strong,
  t,
  TIME,
  when,
} from '../ui.ts';

const PATCHES = '[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25]';
const SPACE = 'spaceSettings.currentSpace';

export const hero: Block = {
  id: 'hero',
  name: 'Welcome banner',
  description:
    'A front page’s opening: the space’s name, what it is in a line set large, and buttons to the space’s first two other pages, beside a quilt of patches in the theme’s colours. The quilt is the space’s own cover once it has one.',
  icon: 'flag-banner',
  body: [
    col(
      {
        width: '100%',
        bg: 'accent',
        color: 'on-accent',
        r: 'surface',
        overflow: 'hidden',
        mdUpProps: { direction: 'row', minHeight: '480px' },
      },
      col(
        { flex: '1.05', minWidth: '0', p: '550', gap: '600', ay: 'between', mdUpProps: { p: '800' } },
        t({ variant: 'overline', color: 'on-accent', opacity: '850' }, $(`${SPACE}.name`)),
        col(
          { gap: '18px' },
          display(
            'clamp(40px, 5.6vw, 68px)',
            { tag: 'h1', color: 'on-accent', lineHeight: '1.04' },
            $(`${SPACE}.description`),
          ),
        ),
        row(
          { gap: '300', wrap: true },
          // The space's own pages, so the buttons lead somewhere wherever the banner is put.
          each(
            "slice(navigation.viewNav.filter(p, p.segment != (navigation.templateSegments[0] ?? '')), 0, 2)",
            'page',
            button($('page.label'), invoke('navigation.navigate', $('`~/${page.segment}`')), {
              props: {
                bg: $("index == 0 ? 'on-accent' : 'transparent'"),
                color: $("index == 0 ? 'accent' : 'on-accent'"),
                border: $("index == 0 ? '1px solid transparent' : '1px solid currentColor'"),
                hoverProps: { opacity: '900' },
              },
            }),
          ),
        ),
      ),
      col(
        { flex: '1', minWidth: '0' },
        when(
          `${SPACE}.coverImage`,
          {
            type: 'we-image',
            props: { src: $(`${SPACE}.coverImage`), alt: '', fit: 'cover', width: '100%', height: '100%' },
          },
          grid(
            {
              columns: 5,
              gap: '0',
              width: '100%',
              height: '100%',
              aspectRatio: '5 / 4',
              rows: 'repeat(5, 1fr)',
              mdUpProps: { aspectRatio: 'auto' },
            },
            each(PATCHES, 'n', patch('`quilt ${n * n}`', { width: '100%', height: '100%', minHeight: '0' })),
          ),
        ),
      ),
    ),
  ],
};

const numbered = (kind: string) => ({
  entity: 'CollectionBlock',
  where: { kind },
  order: { createdAt: 'asc' as const },
});

export const steps: Block = {
  id: 'how-it-works',
  name: 'How it works',
  description:
    'Three or so numbered steps for somebody new, each under a rule, written as records so anybody can reword them.',
  icon: 'list-numbers',
  queries: { steps: numbered('step') },
  body: [
    heading('How it works'),
    grid(
      { width: '100%', columns: 1, gap: '600', mdUpProps: { columns: 3 } },
      each(
        'local.steps',
        'step',
        col(
          { borderTop: '1px solid border-strong', pt: '400' },
          display(
            '40px',
            { color: 'accent-text', lineHeight: '1', mb: '400', mdUpProps: { mb: '550' } },
            $('index + 1'),
          ),
          display('19px', { tag: 'h3', lineHeight: '1.2', letterSpacing: '-0.015em', mb: '150' }, $('step.title')),
          t({ fontSize: '300', color: 'text-muted' }, $('step.textContent')),
        ),
      ),
    ),
    nothing('steps', 'Say how it works here, a step at a time.'),
  ],
};

export const made: Block = {
  id: 'made-here',
  name: 'Made here',
  description:
    'A photo gallery people add to: what members have made, each with its picture or, without one, a small quilt of its own, what they say about it and who made it.',
  icon: 'images-square',
  queries: { made: { entity: 'Creation', order: { createdAt: 'desc' }, include: { photo: true } } },
  state: { adding: { type: 'boolean', initial: false } },
  body: [
    heading(
      'Made here lately',
      undefined,
      button('Show something you made', set('adding', true), { size: 'sm', icon: 'plus' }),
    ),
    grid(
      { width: '100%', columns: 2, gap: '400', mdUpProps: { columns: 4 } },
      each(
        'local.made',
        'piece',
        col(
          { gap: '250', minWidth: '0' },
          col(
            { width: '100%', aspectRatio: '1 / 1', r: 'surface', overflow: 'hidden' },
            when(
              'piece.photo.src',
              {
                type: 'we-image',
                props: {
                  src: $('piece.photo.src'),
                  alt: $('piece.title'),
                  fit: 'cover',
                  width: '100%',
                  height: '100%',
                },
              },
              grid(
                { columns: 2, rows: '1fr 1fr', gap: '0', width: '100%', height: '100%' },
                each('[1, 2, 3, 4]', 'n', patch('`${piece.title} ${n * n}`', { width: '100%', height: '100%' })),
              ),
            ),
          ),
          col(
            {},
            strong($('piece.title')),
            when('piece.about', small({ lines: 2 }, $('piece.about'))),
            small({}, $(nameOf('piece.author'))),
          ),
        ),
      ),
    ),
    nothing('made', 'Nothing here yet. Put up the first thing you made.'),
    adding('Creation', 'adding', 'Show what you made', ['title', 'about', 'photo']),
  ],
};

export const questions: Block = {
  id: 'questions',
  name: 'Questions people ask',
  description: 'Questions that open to their answers, one at a time, written as records so anybody can add one.',
  icon: 'question',
  queries: { questions: numbered('question') },
  state: { open: { type: 'string', initial: null } },
  body: [
    heading('Questions people ask'),
    list(
      each(
        'local.questions',
        'question',
        col(
          { width: '100%', borderBottom: '1px solid border' },
          press(
            $('question.title'),
            set('open', $("(local.open ?? first(local.questions).id) == question.id ? '' : question.id")),
            { width: '100%' },
            row(
              { width: '100%', ax: 'between', ay: 'center', gap: '400', py: '18px' },
              t({ fontSize: '400', fontWeight: 'semibold', textAlign: 'left' }, $('question.title')),
              icon($("(local.open ?? first(local.questions).id) == question.id ? 'minus' : 'plus'"), {
                size: '18px',
                color: 'text-muted',
              }),
            ),
          ),
          when(
            '(local.open ?? first(local.questions).id) == question.id',
            t(
              { fontSize: '300', color: 'text-muted', pb: '450', pr: '800', maxWidth: '60ch' },
              $('question.textContent'),
            ),
          ),
        ),
      ),
    ),
    nothing('questions', 'No questions yet.'),
  ],
};

export const people: Block = {
  id: 'say-hello',
  name: 'Say hello to',
  description: 'The people in the space with their faces and what they say about themselves.',
  icon: 'users-three',
  body: [
    heading('Say hello to'),
    grid(
      { width: '100%', columns: 1, gap: '400', smUpProps: { columns: 2 }, mdUpProps: { columns: 2 } },
      each(
        'slice(identity.memberDids, 0, 8)',
        'did',
        row(
          { gap: '300', ay: 'center', minWidth: '0' },
          avatar('did', '44px'),
          col(
            { minWidth: '0', flex: '1' },
            strong($(nameOf('did'))),
            small({}, $('find(identity.profiles, { did: did }).bio')),
          ),
        ),
      ),
    ),
  ],
};

const NEXT_EVENT = 'local.events.find(e, e.startDate >= iso(time(today())))';
export const invitation: Block = {
  id: 'invitation',
  name: 'Come along',
  description: 'A closing band that asks for one thing: come to the next event.',
  icon: 'envelope-simple-open',
  queries: {
    events: { entity: 'EventBlock', order: { startDate: 'asc' } },
    going: { entity: 'Involvement', where: { kind: 'going' } },
  },
  body: [
    when(
      NEXT_EVENT,
      col(
        {
          width: '100%',
          bg: 'surface-inverse',
          r: 'surface',
          p: '550',
          gap: '500',
          mdUpProps: { p: '700', direction: 'row', ax: 'between', ay: 'center' },
        },
        col(
          { gap: '150', minWidth: '0' },
          display(
            '28px',
            { tag: 'h2', color: 'on-inverse', mdUpProps: { fontSize: '700' } },
            $(`\`Come to \${${NEXT_EVENT}.title}\``),
          ),
          row(
            { gap: '150', opacity: '850', wrap: true },
            date(`${NEXT_EVENT}.startDate`, {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
              locale: 'en-GB',
              fontSize: '300',
              color: 'on-inverse',
            }),
            t({ fontSize: '300', color: 'on-inverse' }, 'at'),
            date(`${NEXT_EVENT}.startDate`, { ...TIME, fontSize: '300', color: 'on-inverse' }),
          ),
        ),
        when(
          `local.going.exists(g, g.node == ${NEXT_EVENT}.id && g.agent in identity.ownDids)`,
          row(
            { gap: '200', ay: 'center' },
            icon('check-circle', { size: '500', weight: 'fill', color: 'on-inverse' }),
            t({ fontSize: '300', fontWeight: 'semibold', color: 'on-inverse' }, 'See you there'),
          ),
          primary(
            'I’m coming',
            invoke('ops.core.setOwnInvolvement', $(`{ node: ${NEXT_EVENT}.id, kind: 'going', on: true }`)),
          ),
        ),
      ),
    ),
  ],
};

export const noticeBoard: Block = {
  id: 'notice-board',
  name: 'Notice board',
  description: 'Short notices pinned up for everybody, with a box to add one and a friendly empty board to start from.',
  icon: 'push-pin',
  queries: {
    notices: { entity: 'CollectionBlock', where: { kind: 'notice' }, order: { createdAt: 'desc' }, limit: 6 },
  },
  state: { draft: { type: 'string', initial: '' } },
  body: [
    heading('Notice board'),
    row(
      { gap: '200', width: '100%', mb: '400' },
      {
        type: 'we-input',
        props: {
          value: $('local.draft'),
          placeholder: 'Something everybody should know',
          label: 'Notice',
          flex: '1',
          minWidth: '0',
          onInput: set('draft', $('event.detail')),
        },
      },
      {
        ...primary('Pin it up', {
          $invoke: 'record.create',
          args: ['CollectionBlock', $("{ kind: 'notice', mode: 'document', textContent: trim(local.draft) }")],
          onSuccess: [set('draft', '')],
        }),
      },
    ),
    grid(
      { width: '100%', columns: 1, gap: '400', smUpProps: { columns: 2 }, mdUpProps: { columns: 3 } },
      each(
        'local.notices',
        'notice',
        col(
          { bg: 'surface', border: '1px solid border', r: 'surface', p: '450', gap: '350', ay: 'between' },
          t({ fontSize: '350', lineHeight: '1.4' }, $('notice.textContent')),
          row(
            { gap: '200', ay: 'center' },
            avatar('notice.author', '26px'),
            small({ fontSize: '150', lines: 1, flex: '1', minWidth: '0' }, $(nameOf('notice.author'))),
            date('notice.createdAt', {
              flex: '0 0 auto',
              relative: true,
              relativeStyle: 'narrow',
              fontSize: '150',
              color: 'text-faint',
            }),
          ),
        ),
      ),
    ),
    when(
      'answered(local.noticesStatus) && count(local.notices) == 0',
      col(
        {
          width: '100%',
          ax: 'center',
          gap: '200',
          p: '700',
          r: 'surface',
          border: '1.5px dashed border',
          textAlign: 'center',
        },
        row(
          { gap: '0', mb: '250' },
          each("['a', 'quilt 9', 'quilt 64']", 'n', patch('n', { width: '44px', height: '44px' })),
        ),
        display('19px', { tag: 'h3', lineHeight: '1.2' }, 'Nothing on the board yet'),
        t({ fontSize: '300', color: 'text-muted' }, 'Pin the first thing up and it will show here for everyone.'),
      ),
    ),
  ],
};
