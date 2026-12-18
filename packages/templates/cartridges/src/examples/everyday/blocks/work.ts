/** Work: projects with how far along they are, and the week's jobs as a board. */
import type { Block } from '../part.ts';
import {
  $,
  adding,
  avatar,
  button,
  card,
  choice,
  col,
  date,
  DAY_MONTH,
  each,
  faces,
  grid,
  heading,
  invoke,
  line,
  list,
  meter,
  patch,
  primary,
  row,
  set,
  small,
  strong,
  t,
  tag,
  when,
} from '../ui.ts';
import { dueTag } from './today.ts';

const isLate = (p: string) => `(${p}.status == 'active' && ${p}.dueDate && ${p}.dueDate < today())`;
/** The word a project is filed under: late is worked out, the rest is its own status. */
const standing = (p: string) =>
  `(${isLate(p)} ? 'Late' : ${p}.status == 'active' ? 'Under way' : ${p}.status == 'done' ? 'Done' : 'Planned')`;
const STANDING_TONE = "{ Late: 'danger', 'Under way': 'blue', Done: 'success', Planned: '' }";
/** The soonest due first, and what is finished after everything that is not. */
const IN_ORDER = `concat(local.projects.filter(p, p.status != 'done'), local.projects.filter(p, p.status == 'done'))`;
const SHOWN = `${IN_ORDER}.filter(p, (local.show == 'All' || ${standing('p')} == local.show) && (!local.search || contains(p.title, local.search) || contains(p.area, local.search)))`;
const doneOf = (p: string) => `count(${p}.tasks.filter(j, j.status == 'done'))`;

export const projects: Block = {
  id: 'projects',
  name: 'Project tracker',
  description:
    'Every project in a list: who is on it, how many of its jobs are done, when it is due and whether it is late. Filter by standing, with counts, or search.',
  icon: 'kanban',
  queries: {
    projects: { entity: 'Project', include: { tasks: true }, order: { dueDate: 'asc' } },
    people: { entity: 'Involvement', where: { kind: 'on-it' } },
  },
  state: {
    show: { type: 'string', initial: 'All' },
    search: { type: 'string', initial: '' },
    adding: { type: 'boolean', initial: false },
  },
  body: [
    heading(
      'Projects',
      'What we are doing, who is on it and how far along it is',
      primary('New project', set('adding', true), 'plus'),
    ),
    col(
      { width: '100%', gap: '12px', mb: '16px', mdUpProps: { direction: 'row', ax: 'between', ay: 'center' } },
      row(
        { gap: '6px', overflowX: 'auto', scrollbarWidth: 'none', minWidth: '0' },
        each(
          "['All', 'Under way', 'Late', 'Planned', 'Done']",
          'word',
          choice(
            'local.show == word',
            set('show', $('word')),
            $('word'),
            t({ fontSize: '14px', color: 'inherit' }, $('word')),
            t(
              { fontSize: '14px', fontWeight: 'regular', color: 'inherit', opacity: 0.7 },
              $(`count(local.projects.filter(p, word == 'All' || ${standing('p')} == word))`),
            ),
          ),
        ),
      ),
      {
        type: 'we-input',
        props: {
          type: 'search',
          value: $('local.search'),
          placeholder: 'Search projects',
          label: 'Search projects',
          width: '100%',
          onInput: set('search', $('event.detail')),
          mdUpProps: { width: '240px' },
        },
      },
    ),
    list(
      each(
        SHOWN,
        'project',
        line(
          { gap: '12px', py: '14px', mdUpProps: { gap: '20px' } },
          patch('project.id', {
            width: '44px',
            height: '44px',
            r: 'min(var(--we-theme-control-radius, var(--we-radius-400)), 10px)',
          }),
          col(
            { flex: '2.2', minWidth: '0' },
            strong($('project.title')),
            small({}, $('project.area')),
            // On a phone, who is on it goes under its name.
            row(
              { pt: '8px', mdUpProps: { display: 'none' } },
              faces('local.people.filter(i, i.node == project.id).map(i, i.agent)', 'xs', 'page'),
            ),
          ),
          col(
            { display: 'none', flex: '1', minWidth: '0', ax: 'start', mdUpProps: { display: 'flex' } },
            faces('local.people.filter(i, i.node == project.id).map(i, i.agent)', 'xs', 'page'),
          ),
          col(
            { display: 'none', flex: '1.2', minWidth: '0', gap: '5px', mdUpProps: { display: 'flex' } },
            meter(doneOf('project'), 'count(project.tasks)', $('`How far along ${project.title} is`')),
            small({ fontSize: '13px' }, $(`\`\${${doneOf('project')}} of \${count(project.tasks)} jobs\``)),
          ),
          col(
            { display: 'none', width: '70px', flex: '0 0 auto', mdUpProps: { display: 'flex' } },
            when('project.dueDate', date('project.dueDate', { ...DAY_MONTH, fontSize: '14px', color: 'text-muted' })),
          ),
          row(
            { flex: '0 0 auto', ax: 'end', mdUpProps: { width: '92px' } },
            tag(`${STANDING_TONE}[${standing('project')}]`, $(standing('project'))),
          ),
        ),
      ),
    ),
    when(
      `answered(local.projectsStatus) && count(${SHOWN}) == 0`,
      small({ py: '16px' }, $("count(local.projects) ? 'Nothing matches that.' : 'No projects yet.'")),
    ),
    adding('Project', 'adding', 'New project', ['title', 'area', 'dueDate', 'summary']),
  ],
};

const NEXT = "{ todo: 'doing', doing: 'done', done: 'todo' }[job.status]";
export const board: Block = {
  id: 'job-board',
  name: 'Job board',
  description:
    'This week’s jobs in three lanes, to do, doing and done, each with who has it and when it is due. One press moves a job along.',
  icon: 'columns',
  queries: { jobs: { entity: 'TaskBlock', order: { dueDate: 'asc' } } },
  state: { adding: { type: 'boolean', initial: false } },
  body: [
    heading(
      'This week’s jobs',
      'Move a job along as it goes',
      button('Add a job', set('adding', true), { size: 'sm', icon: 'plus' }),
    ),
    grid(
      { width: '100%', columns: 1, gap: '20px', mdUpProps: { columns: 3 } },
      each(
        "[{ id: 'todo', name: 'To do' }, { id: 'doing', name: 'Doing' }, { id: 'done', name: 'Done' }]",
        'lane',
        col(
          { gap: '10px', minWidth: '0' },
          row(
            { ax: 'between', pb: '6px', borderBottom: '1px solid border-strong' },
            strong($('lane.name')),
            t({ fontSize: '16px', color: 'text-muted' }, $(`count(${weekOf('lane.id')})`)),
          ),
          each(
            weekOf('lane.id'),
            'job',
            card(
              { p: '16px', gap: '12px' },
              strong($('job.title')),
              row(
                { ax: 'between', ay: 'center', gap: '8px' },
                when('job.assignee', avatar('job.assignee', '26px'), small({}, 'Nobody yet')),
                row(
                  { gap: '8px', ay: 'center' },
                  when("job.status != 'done'", dueTag('job.dueDate')),
                  button('', invoke('record.update', 'TaskBlock', $('job.id'), $(`{ status: ${NEXT} }`)), {
                    variant: 'ghost',
                    size: 'xs',
                    icon: $("job.status == 'done' ? 'arrow-u-up-left' : 'arrow-right'"),
                    props: {
                      square: true,
                      label: $(
                        "{ todo: 'Start this job', doing: 'Mark as done', done: 'Not done after all' }[job.status]",
                      ),
                    },
                  }),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
    adding('TaskBlock', 'adding', 'Add a job', ['title', 'dueDate', 'assignee', 'description']),
  ],
};

/** The jobs of one lane that fall this week or are already late, done ones only while they are fresh. */
function weekOf(lane: string): string {
  return `slice(local.jobs.filter(j, j.status == ${lane} && j.dueDate && j.dueDate <= today({ days: 7 }) && (${lane} != 'done' || j.dueDate >= today({ days: -7 }))), 0, 6)`;
}
