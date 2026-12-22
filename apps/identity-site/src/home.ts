import '@coasys/identity-portal/style';
import './page.css';

import { runsHere } from './gate';
import { paragraph, row, show } from './screens/form';
import { node } from './ui';

const root = document.getElementById('app');
if (!root) throw new Error('the page has no #app');
// On a phone: the two things to do here. On a computer: `runsHere` shows the guidance.
if (runsHere(root)) {
  const create = node('a', 'Create an identity', 'action primary');
  create.href = '/create';
  const restore = node('a', 'Restore an identity', 'action');
  restore.href = '/restore';
  show(
    root,
    'Coasys',
    paragraph('Make a new identity on this phone, or put one you already have back on it.'),
    row(create, restore),
  );
}
