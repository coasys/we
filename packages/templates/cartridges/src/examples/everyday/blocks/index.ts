/** Every block of the kit, by the page it is on. */
import type { Block } from '../part.ts';
import { bringing, ideas, recommended } from './choose.ts';
import { decided, decision } from './decide.ts';
import { findADate, whatsOn } from './events.ts';
import { lessons, progress, timetable } from './programme.ts';
import { rota, shifts, turns } from './rota.ts';
import { lending, rooms } from './share.ts';
import { comingUp, greeting, nextUp, stats, target, thanks, yourJobs } from './today.ts';
import { hero, invitation, made, noticeBoard, people, questions, steps } from './welcome.ts';
import { board, projects } from './work.ts';

export const blocks: Block[] = [
  greeting,
  nextUp,
  stats,
  yourJobs,
  comingUp,
  whatsOn,
  findADate,
  bringing,
  thanks,
  target,
  noticeBoard,
  projects,
  board,
  rota,
  shifts,
  turns,
  decision,
  decided,
  ideas,
  lending,
  rooms,
  recommended,
  timetable,
  lessons,
  progress,
  hero,
  steps,
  made,
  questions,
  people,
  invitation,
];
