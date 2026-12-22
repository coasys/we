import '@coasys/identity-portal/style';
import './page.css';

import { runsHere } from './gate';
import { indexedDbMasterVault } from './masterVault';
import { paragraph, row, show } from './screens/form';
import { linkTo } from './ui';

const root = document.getElementById('app');
if (!root) throw new Error('the page has no #app');
// On a phone: what there is to do here, with or without an identity. On a computer: `runsHere` shows the guidance.
if (runsHere(root)) {
  if (await indexedDbMasterVault.load().catch(() => undefined)) {
    show(
      root,
      'Coasys',
      paragraph('This phone holds your identity. Use it to sign in on a computer.'),
      row(linkTo('Link a computer', '/d', true), linkTo('Linked browsers', '/browsers')),
    );
  } else {
    show(
      root,
      'Coasys',
      paragraph('Make a new identity on this phone, or put one you already have back on it.'),
      row(linkTo('Create an identity', '/create', true), linkTo('Restore an identity', '/restore')),
    );
  }
}
