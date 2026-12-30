import { RECORD_ROUTE_PATH } from '@we/template-views';
import { describe, expect, it } from 'vitest';

import { sectionLanding } from '../src/shared/sectionLanding';

const views = {
  routableViews: [
    { id: 'about', segment: 'about' },
    { id: 'chat', segment: 'chat' },
    { id: 'wiki', segment: 'wiki' },
  ],
  enabledViewIds: ['about', 'chat'],
  nav: [{ segment: 'about' }, { segment: 'chat' }],
};

describe('sectionLanding', () => {
  it('sends a bare space address to the first section in the nav', () => {
    expect(sectionLanding('', views)).toBe('about');
  });

  it('sends a section the community turned off to the first section', () => {
    expect(sectionLanding('wiki', views)).toBe('about');
    expect(sectionLanding('wiki/deeper', views)).toBe('about');
  });

  it('leaves an enabled section alone', () => {
    expect(sectionLanding('chat', views)).toBeNull();
    expect(sectionLanding('chat/room', views)).toBeNull();
  });

  it('leaves a host route and a segment that is no section alone', () => {
    expect(sectionLanding(`${RECORD_ROUTE_PATH.split('/')[1]}/Thing`, views)).toBeNull();
    expect(sectionLanding('canvas', views)).toBeNull();
  });

  it('has nowhere to send an address when the nav is empty', () => {
    expect(sectionLanding('', { ...views, nav: [] })).toBeNull();
  });
});
