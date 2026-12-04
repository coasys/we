/**
 * A call's transcript, written to a file on the person's own device: one line per thing said — a
 * name, a time, and the words — read from the shared record, so everybody's lines are in it, not only
 * this agent's.
 *
 * The module's own, because a transcript is what this module makes: it reads the call's lines through
 * its records kernel, puts a name to each speaker through the host's identities, and hands the host
 * the file to save (`deps.saveFile`), which is the host's to do — a save dialog, or a download.
 * Which records are lines, and their order, is `turnsOf` in `@we/backend-shared`: the same answer
 * interpretation is given, so the file never disagrees with what a model was shown.
 */
import { ANONYMOUS_AGENT_NAME, transcriptLine, turnsOf } from '@we/backend-shared';
import type { ModuleStoreDeps } from '@we/module-shared';

/**
 * The file's name: the call's title, stamped with the export time so successive exports of one call
 * do not overwrite each other. Punctuation is dropped rather than escaped: a title is somebody's
 * words, and a slash in one is a directory on the way to the disk. The same rule as the host's
 * interpretation log, so the two files of one call sort together.
 */
export function transcriptFileName(title: string | undefined, at: Date): string {
  const slug =
    (title ?? '')
      .trim()
      .replace(/[^\p{L}\p{N}\-_ ]/gu, '')
      .trim()
      .replace(/\s+/g, '-') || 'call-transcript';
  return `${slug}-${at.toISOString().replace(/[:.]/g, '-')}.txt`;
}

type ExportDeps = Pick<ModuleStoreDeps, 'kernels' | 'identities' | 'notify' | 'saveFile'>;

/** `exportTranscript(callId)`, over what the host lends. */
export function createTranscriptExport(deps: ExportDeps): (callId: string) => Promise<void> {
  const records = deps.kernels.records;

  /**
   * A label for each speaker, fetched first: the profile cache fills as people are drawn, so relying
   * on it alone names whoever happens to be on screen and leaves everybody else a raw DID.
   *
   * The DID rather than the placeholder name for somebody with none: on screen a face tells one
   * unnamed peer from another, and in a file the label is all there is, so three unnamed speakers
   * would be three identical lines.
   */
  async function labelsFor(dids: string[]): Promise<(did: string) => string> {
    const identities = deps.identities;
    await Promise.all([...new Set(dids)].map((did) => Promise.resolve(identities?.fetch(did)).catch(() => undefined)));
    return (did) => {
      const name = identities?.get(did)?.name;
      return name && name !== ANONYMOUS_AGENT_NAME ? name : did;
    };
  }

  /*
    The file is named before anything else is read and its content gathered inside the save. The
    order is the point: a browser opens a save dialog only while the click that asked for it is still
    being handled, and gathering a transcript can outlast that. The title is one small read.
  */
  return async function exportTranscript(callId: string): Promise<void> {
    if (!callId || !records || !deps.saveFile) return;
    try {
      const [call] = await records.find('CollectionBlock', { where: { id: callId }, select: ['title'], limit: 1 });
      const title = typeof call?.title === 'string' ? call.title : undefined;
      const outcome = await deps.saveFile({
        name: transcriptFileName(title, new Date(Date.now())),
        type: 'text/plain;charset=utf-8',
        content: async () => {
          const turns = turnsOf(await records.find('TextBlock', { within: callId, include: { thread: true } }));
          if (!turns.length) return null;
          const nameFor = await labelsFor(turns.map((turn) => turn.speaker));
          return `${turns.map((turn) => transcriptLine(turn, nameFor)).join('\n')}\n`;
        },
      });
      // Only a file actually written earns a word: a cancelled dialog says nothing, and a download is
      // confirmed by the browser's own.
      if (outcome === 'saved') deps.notify?.('success', 'Transcript exported.');
      else if (outcome === 'empty') deps.notify?.('warning', 'This call has no transcript to export.');
    } catch (error) {
      console.error('transcribe: exportTranscript failed', error);
      deps.notify?.('error', 'Could not export the transcript.');
    }
  };
}
