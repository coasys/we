/**
 * The app's one instance of each piece of host state the shared modules describe but cannot hold: a
 * module of their own is neutral only if it makes no signal at import, so each is a factory over the
 * reactivity port, and this is where the app makes its copy, over Solid's.
 *
 * Read by the components and stores that draw from them. A store that moves to the port takes the one
 * it needs as an argument at `BootController` instead of importing it from here.
 */
import { solidReactivity } from '@we/reactivity-solid';

import { createPretendPeople } from '../../../shared/pretendPeople';
import { createSignalOrder } from '../../../shared/signalOrder';
import { chromeCovered } from '../windowCover';

/** The order each record's reactions were held in on a press, until the address changes. See `shared/signalOrder.ts`. */
export const signalOrder = createSignalOrder(solidReactivity);

export const { pretendPeople, pretendSettings, actingAs, setPretendCount, actAs, answerAs, forgetPretendAnswers } =
  createPretendPeople(solidReactivity);

/** What the layout store reads of the page — see `LayoutHostState`. */
export const layoutHost = { chromeCovered };

/** What the space store writes of the host state above — see `SpaceHostState`. */
export const spaceHost = { signalOrder };
