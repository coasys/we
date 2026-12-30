/**
 * The media controller's state machine.
 *
 * Worth testing on its own because screen share is the one place where two pieces of state disagree
 * on purpose: while sharing, `videoEnabled` is false even though video is being sent. Getting that
 * wrong produces the bug where stopping a share leaves the camera off with the button saying it is on.
 */
import { describe, expect, it, vi } from 'vitest';

import { createMediaController, type MediaDeviceAccess, type MediaState } from './media';

function fakeTrack(kind: 'audio' | 'video') {
  const listeners: Record<string, (() => void)[]> = {};
  return {
    kind,
    enabled: true,
    contentHint: '',
    stopped: false,
    stop() {
      this.stopped = true;
    },
    addEventListener(event: string, cb: () => void) {
      (listeners[event] ??= []).push(cb);
    },
    /** Test helper: the browser's own "Stop sharing" bar ends the track this way. */
    end() {
      for (const cb of listeners.ended ?? []) cb();
    },
  };
}

/**
 * A `MediaStream` double with a *mutable* track list.
 *
 * Mutable because the real one is: turning the camera on mid-call merges the newly acquired track
 * into the stream already being sent, so the microphone from join keeps running. A fixed array
 * would have let that path pass a test it does not survive in a browser.
 */
function fakeStream(initial: ReturnType<typeof fakeTrack>[]) {
  const tracks = [...initial];
  return {
    getTracks: () => [...tracks],
    getAudioTracks: () => tracks.filter((t) => t.kind === 'audio'),
    getVideoTracks: () => tracks.filter((t) => t.kind === 'video'),
    addTrack: (track: ReturnType<typeof fakeTrack>) => {
      if (!tracks.includes(track)) tracks.push(track);
    },
    removeTrack: (track: ReturnType<typeof fakeTrack>) => {
      const at = tracks.indexOf(track);
      if (at >= 0) tracks.splice(at, 1);
    },
  } as unknown as MediaStream;
}

function setup(overrides: Partial<MediaDeviceAccess> = {}) {
  const mic = fakeTrack('audio');
  const camera = fakeTrack('video');
  const screen = fakeTrack('video');

  const devices: MediaDeviceAccess = {
    getUserMedia: vi.fn(async () => fakeStream([mic, camera])),
    getDisplayMedia: vi.fn(async () => fakeStream([screen])),
    ...overrides,
  };

  const tracks: [string, unknown][] = [];
  const states: MediaState[] = [];
  const errors: string[] = [];

  const lost: string[] = [];
  const fellBack: string[] = [];

  const controller = createMediaController({
    devices,
    onTrackChanged: (kind, track) => tracks.push([kind, track]),
    onStateChanged: (state) => states.push(state),
    onDeviceLost: (kind) => lost.push(kind),
    onDeviceFallback: (kind) => fellBack.push(kind),
    onError: (context) => errors.push(context),
  });

  return { controller, devices, mic, camera, screen, tracks, states, errors, lost, fellBack };
}

/** The track the mesh would currently be sending for a kind. */
const sent = (tracks: [string, unknown][], kind: string) =>
  [...tracks].reverse().find(([k]) => k === kind)?.[1] ?? null;

describe('media controller', () => {
  it('publishes mic and camera once started', async () => {
    const { controller, mic, camera, tracks } = setup();
    await controller.start();

    expect(sent(tracks, 'audio')).toBe(mic);
    expect(sent(tracks, 'video')).toBe(camera);
    expect(controller.state()).toEqual({ audioEnabled: true, videoEnabled: true, screenShareEnabled: false });
  });

  /*
    Muting is published as "send nothing", not left to `track.enabled` alone.

    The AD4M mesh sends each peer connection its own *clone* of the track, and a clone's `enabled` is
    its own: flipping the source's is heard by nobody, so the other side kept hearing a muted
    microphone and seeing a camera that was off. `replaceTrack(kind, null)` is the one thing a
    session is guaranteed to honour, and it never renegotiates — the sections exist from the start.
  */
  it('mutes by publishing no microphone, and unmuting publishes it again', async () => {
    const { controller, mic, tracks } = setup();
    await controller.start();

    await controller.setAudioEnabled(false);

    expect(mic.enabled).toBe(false);
    expect(sent(tracks, 'audio')).toBeNull();
    expect(controller.state().audioEnabled).toBe(false);

    await controller.setAudioEnabled(true);

    expect(mic.enabled).toBe(true);
    expect(sent(tracks, 'audio')).toBe(mic);
  });

  it('turns the camera off by publishing no video, and on by publishing it again', async () => {
    const { controller, camera, tracks } = setup();
    await controller.start();

    await controller.setVideoEnabled(false);

    expect(camera.enabled).toBe(false);
    expect(sent(tracks, 'video')).toBeNull();

    await controller.setVideoEnabled(true);

    expect(camera.enabled).toBe(true);
    expect(sent(tracks, 'video')).toBe(camera);
  });

  it('does not publish the camera while a screen is being shared, whatever the camera button says', async () => {
    const { controller, screen, tracks } = setup();
    await controller.start();
    await controller.startScreenShare();

    await controller.setVideoEnabled(true);

    expect(sent(tracks, 'video')).toBe(screen);
  });

  it('does not send a microphone it started without', async () => {
    const { controller, tracks } = setup();
    await controller.setAudioEnabled(false);
    await controller.start();

    expect(sent(tracks, 'audio')).toBeNull();
  });

  it('falls back to audio-only when the camera is refused', async () => {
    const mic = fakeTrack('audio');
    let call = 0;
    const { controller, errors, tracks } = setup({
      getUserMedia: vi.fn(async (constraints: MediaStreamConstraints) => {
        // The camera refused, alone or with the microphone; the microphone granted alone.
        if (call++ === 0 || constraints.video) throw new Error('NotAllowedError');
        return fakeStream([mic]);
      }),
    });

    await controller.start();

    // A refused camera must not stop the call — audio-only is a valid way to be in one.
    expect(errors).toContain('acquiring camera and microphone');
    expect(sent(tracks, 'audio')).toBe(mic);
    expect(controller.state().videoEnabled).toBe(false);
  });

  it('reports nothing usable when even the microphone is refused', async () => {
    const { controller, errors } = setup({
      getUserMedia: vi.fn(async () => {
        throw new Error('NotAllowedError');
      }),
    });

    await controller.start();

    expect(errors).toEqual(['acquiring camera and microphone', 'acquiring microphone', 'acquiring camera']);
    expect(controller.localStream()).toBeNull();
  });

  /*
    The other half of the fallback, which did not exist: a refused or missing *microphone* lost the
    camera too, because only audio was ever retried alone. Seen on a phone whose app had no
    microphone permission — it joined with neither, though the camera was there to be had.
  */
  it('keeps the camera when only the microphone is refused', async () => {
    const camera = fakeTrack('video');
    const { controller, errors, tracks, states } = setup({
      getUserMedia: vi.fn(async (constraints: MediaStreamConstraints) => {
        if (constraints.audio) throw new Error('NotAllowedError');
        return fakeStream([camera]);
      }),
    });

    await controller.start();

    expect(errors).toEqual(['acquiring camera and microphone', 'acquiring microphone']);
    expect(sent(tracks, 'video')).toBe(camera);
    expect(sent(tracks, 'audio')).toBeNull();
    expect(controller.localStream()?.getVideoTracks()).toEqual([camera]);
    // Muted, because nothing is being sent — not unmuted with silence behind it.
    expect(controller.state()).toEqual({ audioEnabled: false, videoEnabled: true, screenShareEnabled: false });
    expect(states.at(-1)).toEqual(controller.state());
  });

  it('keeps both when each is granted alone though not together', async () => {
    // Some devices refuse the combined request (one capture at a time) and grant each kind alone.
    const mic = fakeTrack('audio');
    const camera = fakeTrack('video');
    const { controller, tracks } = setup({
      getUserMedia: vi.fn(async (constraints: MediaStreamConstraints) => {
        if (constraints.audio && constraints.video) throw new Error('NotReadableError');
        return fakeStream(constraints.audio ? [mic] : [camera]);
      }),
    });

    await controller.start();

    expect(sent(tracks, 'audio')).toBe(mic);
    expect(sent(tracks, 'video')).toBe(camera);
    expect(controller.localStream()?.getTracks()).toEqual([mic, camera]);
    expect(controller.state()).toEqual({ audioEnabled: true, videoEnabled: true, screenShareEnabled: false });
  });

  it('stops what a fallback acquired once the call has been left', async () => {
    const mic = fakeTrack('audio');
    let release: ((stream: MediaStream) => void) | undefined;
    const { controller, tracks } = setup({
      getUserMedia: vi.fn((constraints: MediaStreamConstraints) => {
        if (constraints.audio && constraints.video) return Promise.reject(new Error('NotAllowedError'));
        return new Promise<MediaStream>((resolve) => (release = resolve));
      }),
    });

    const starting = controller.start();
    // Left while the microphone-alone prompt is open.
    await vi.waitFor(() => expect(release).toBeDefined());
    controller.stop();
    release!(fakeStream([mic]));
    await starting;

    expect(mic.stopped).toBe(true);
    expect(controller.localStream()).toBeNull();
    expect(sent(tracks, 'audio')).toBeNull();
  });

  /*
    Leaving while the *camera* fallback is still on its prompt. The microphone was already granted
    and held only in a local variable — `stop()` could not reach it, so it stayed live until the
    camera prompt was answered, which can be never.
  */
  it('stops a granted microphone at once when the call is left during the camera prompt', async () => {
    const mic = fakeTrack('audio');
    const camera = fakeTrack('video');
    const releases: Array<(stream: MediaStream) => void> = [];
    const { controller, tracks } = setup({
      getUserMedia: vi.fn((constraints: MediaStreamConstraints) => {
        if (constraints.audio && constraints.video) return Promise.reject(new Error('NotAllowedError'));
        return new Promise<MediaStream>((resolve) => releases.push(resolve));
      }),
    });

    const starting = controller.start();
    // The microphone alone was granted; the camera prompt is still open.
    await vi.waitFor(() => expect(releases).toHaveLength(1));
    releases[0](fakeStream([mic]));
    await vi.waitFor(() => expect(releases).toHaveLength(2));

    controller.stop();
    expect(mic.stopped, 'the granted microphone stayed live after the leave').toBe(true);

    releases[1](fakeStream([camera]));
    await starting;

    expect(camera.stopped).toBe(true);
    expect(controller.localStream()).toBeNull();
    expect(sent(tracks, 'audio')).toBeNull();
    expect(sent(tracks, 'video')).toBeNull();
  });

  describe('screen share', () => {
    it('replaces the outbound video track and flags the state', async () => {
      const { controller, screen, tracks } = setup();
      await controller.start();

      await controller.startScreenShare();

      expect(sent(tracks, 'video')).toBe(screen);
      // videoEnabled false while screenShareEnabled true is the deliberate disagreement: the camera
      // is genuinely not what is being sent, and the roster is what tells peers to render `contain`.
      expect(controller.state()).toEqual({ audioEnabled: true, videoEnabled: false, screenShareEnabled: true });
    });

    it('restores the camera to what it was before the share', async () => {
      const { controller, camera, tracks } = setup();
      await controller.start();

      await controller.startScreenShare();
      controller.stopScreenShare();

      expect(sent(tracks, 'video')).toBe(camera);
      expect(camera.enabled).toBe(true);
      expect(controller.state().videoEnabled).toBe(true);
    });

    it('leaves the camera off if it was off before the share', async () => {
      const { controller, camera } = setup();
      await controller.start();
      controller.setVideoEnabled(false);

      await controller.startScreenShare();
      controller.stopScreenShare();

      // Turning the camera on because a share ended would put someone on screen who chose not to be.
      expect(camera.enabled).toBe(false);
      expect(controller.state().videoEnabled).toBe(false);
    });

    it("notices the browser's own Stop sharing button", async () => {
      const { controller, screen, camera, tracks } = setup();
      await controller.start();
      await controller.startScreenShare();

      // Ended out-of-band — the controller is never told directly.
      screen.end();

      expect(controller.state().screenShareEnabled).toBe(false);
      expect(sent(tracks, 'video')).toBe(camera);
    });

    it('remembers a camera toggle made while sharing', async () => {
      const { controller, camera, screen, tracks } = setup();
      await controller.start();
      await controller.startScreenShare();

      // The camera button still works while sharing; it just does not take effect yet.
      controller.setVideoEnabled(true);
      expect(sent(tracks, 'video')).toBe(screen);

      controller.stopScreenShare();
      expect(camera.enabled).toBe(true);
    });

    it('caps the capture and hints that the screen is detail', async () => {
      const { controller, devices, screen } = setup();
      await controller.start();

      await controller.startScreenShare();

      expect(devices.getDisplayMedia).toHaveBeenCalledWith({
        video: { width: { max: 1920 }, height: { max: 1080 }, frameRate: { max: 15 } },
      });
      expect(screen.contentHint).toBe('detail');
    });

    it('survives a cancelled picker without changing state', async () => {
      const { controller, errors, camera, tracks } = setup({
        getDisplayMedia: vi.fn(async () => {
          throw new Error('NotAllowedError');
        }),
      });
      await controller.start();

      await controller.startScreenShare();

      expect(errors).toContain('starting screen share');
      expect(controller.state().screenShareEnabled).toBe(false);
      expect(sent(tracks, 'video')).toBe(camera);
    });
  });

  it('releases every device on stop, so the camera light goes out', async () => {
    const { controller, mic, camera, screen, tracks } = setup();
    await controller.start();
    await controller.startScreenShare();

    controller.stop();

    expect(mic.stopped).toBe(true);
    expect(camera.stopped).toBe(true);
    expect(screen.stopped).toBe(true);
    expect(sent(tracks, 'audio')).toBeNull();
    expect(sent(tracks, 'video')).toBeNull();
  });
});

describe('starting a screen share', () => {
  /*
    Two very different outcomes used to arrive down one path and be treated alike, so a machine that
    *cannot* share a screen behaved exactly like a user who changed their mind: nothing happened and
    nothing was said. Found on Linux, where a desktop with no `org.freedesktop.portal.ScreenCast`
    interface makes WebKitGTK report `OverconstrainedError` — a strange name for "there is nothing
    here to capture", and unambiguously not the user declining.
  */
  const failing = (name: string) =>
    setup({
      getDisplayMedia: vi.fn(async () => {
        const error = new Error('no');
        error.name = name;
        throw error;
      }),
    });

  it('reports a machine that cannot capture a screen', async () => {
    const { controller } = failing('OverconstrainedError');
    expect(await controller.startScreenShare()).toBe('failed');
  });

  it('reports the user closing the picker as their decision, not a fault', async () => {
    const { controller } = failing('NotAllowedError');
    expect(await controller.startScreenShare()).toBe('cancelled');
  });

  it('reports a share that started', async () => {
    const { controller } = setup();
    expect(await controller.startScreenShare()).toBe('started');
  });

  it('leaves the state alone when it could not start', async () => {
    const { controller } = failing('OverconstrainedError');
    await controller.startScreenShare();
    expect(controller.state().screenShareEnabled).toBe(false);
  });
});

describe('when no device can be acquired at all', () => {
  /*
    Denying the prompt denies the *request*, so the audio-only retry is refused too without
    prompting again — this is the ordinary outcome of clicking Block, not an exotic one.

    It used to return without emitting, which left two things stuck and neither recoverable: the
    self tile had already been built as "wants a picture, has none" and sat on **Connecting…** for
    the rest of the call, and presence had already published `videoEnabled: true`, so every peer's
    tile for this agent sat on it too. Both were reported from real testing.
  */
  const denied = () =>
    setup({
      getUserMedia: vi.fn(async () => {
        throw new Error('NotAllowedError');
      }),
    });

  it('says that nothing is being sent, rather than saying nothing', async () => {
    const { controller, states } = denied();
    await controller.start();

    expect(controller.localStream()).toBeNull();
    expect(states.at(-1)).toEqual({ audioEnabled: false, videoEnabled: false, screenShareEnabled: false });
  });

  it('reports both failures, so the reason is in the log', async () => {
    const { controller, errors } = denied();
    await controller.start();

    expect(errors).toEqual(['acquiring camera and microphone', 'acquiring microphone', 'acquiring camera']);
  });

  it('publishes no track, since there is none', async () => {
    const { controller, tracks } = denied();
    await controller.start();

    expect(tracks).toEqual([]);
  });

  it('does not overwrite the state of whatever cancelled it', async () => {
    // `stop()` emits once itself; what must not follow is the failure state, which would report a
    // muted microphone for a controller that has already been torn down and may be starting again.
    const { controller, states } = denied();
    const starting = controller.start();
    controller.stop();
    await starting;

    expect(states).toHaveLength(1);
    expect(states[0].audioEnabled).toBe(true);
  });
});

describe('turning the camera on when there is no camera', () => {
  /*
    Join with video blocked and audio allowed and there is no camera track — correctly, the fallback
    acquired audio alone. Pressing the camera button then used to set `videoEnabled: true` and stop
    there, which is the worst of both: the self tile went to "wants a picture, has none" and stayed
    on **Connecting…**, presence told every peer the same, and nothing was ever going to ask for a
    camera again. Reported from real testing, on both sides of the call.
  */
  const videoBlocked = () => {
    const mic = fakeTrack('audio');
    const camera = fakeTrack('video');
    let allowVideo = false;
    const getUserMedia = vi.fn(async (constraints: MediaStreamConstraints) => {
      if (constraints.video && !allowVideo) throw new Error('NotAllowedError');
      return fakeStream(constraints.video ? [camera] : [mic]);
    });
    return { ...setup({ getUserMedia }), camera, grant: () => (allowVideo = true) };
  };

  it('asks for one, and reports having it when the permission has since been granted', async () => {
    const { controller, camera, grant, tracks } = videoBlocked();
    await controller.start();
    expect(controller.state().videoEnabled).toBe(false);

    grant();
    await controller.setVideoEnabled(true);

    expect(controller.state().videoEnabled).toBe(true);
    expect(sent(tracks, 'video')).toBe(camera);
    // Merged into the stream already being sent, so the microphone acquired at join keeps running.
    expect(controller.localStream()?.getAudioTracks()).toHaveLength(1);
    expect(controller.localStream()?.getVideoTracks()).toHaveLength(1);
  });

  it('leaves the flag off when it is refused again, rather than true with nothing behind it', async () => {
    const { controller, errors, states } = videoBlocked();
    await controller.start();
    await controller.setVideoEnabled(true);

    // The whole point: `videoEnabled` must never be true with no track, because that is the state
    // the tiles — this agent's and every peer's — cannot recover from.
    expect(controller.state().videoEnabled).toBe(false);
    expect(states.at(-1)?.videoEnabled).toBe(false);
    expect(errors).toContain('turning the camera on');
  });

  it('does not go looking for a camera while a screen is being shared', async () => {
    const { controller, devices } = videoBlocked();
    await controller.start();
    await controller.startScreenShare();
    const before = (devices.getUserMedia as ReturnType<typeof vi.fn>).mock.calls.length;

    await controller.setVideoEnabled(true);

    expect((devices.getUserMedia as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(before);
  });

  it('does not restore a camera that never existed when the share stops', async () => {
    // `videoBeforeShare` remembers the preference; without also checking that a camera exists,
    // stopping the share put `videoEnabled: true` back with no track — the stuck state again.
    const { controller } = videoBlocked();
    await controller.start();
    await controller.setVideoEnabled(true);
    await controller.startScreenShare();
    controller.stopScreenShare();

    expect(controller.state().videoEnabled).toBe(false);
  });
});

describe('turning the microphone on when there is no microphone', () => {
  /*
    The camera's counterpart, which did not exist. Join with the microphone refused and unmuting
    only flipped a flag on a track that was not there: the button said unmuted, presence told every
    peer the same, and nothing was ever going to ask for a microphone again — so audio never came
    back, while the camera, which did ask, did.
  */
  const micBlocked = () => {
    const mic = fakeTrack('audio');
    const camera = fakeTrack('video');
    let allowAudio = false;
    const getUserMedia = vi.fn(async (constraints: MediaStreamConstraints) => {
      if (constraints.audio && !allowAudio) throw new Error('NotAllowedError');
      return fakeStream(constraints.audio ? [mic] : [camera]);
    });
    return { ...setup({ getUserMedia }), mic, camera, grant: () => (allowAudio = true) };
  };

  it('asks for one, and sends it when the permission has since been granted', async () => {
    const { controller, mic, camera, grant, tracks } = micBlocked();
    await controller.start();
    expect(controller.state().audioEnabled).toBe(false);
    const before = controller.localStream();

    grant();
    await controller.setAudioEnabled(true);

    expect(controller.state().audioEnabled).toBe(true);
    expect(sent(tracks, 'audio')).toBe(mic);
    expect(mic.enabled).toBe(true);
    // The camera keeps running beside it.
    expect(controller.localStream()?.getTracks()).toEqual([camera, mic]);
    // A new stream, as a device switch makes: the transcriber listens to the stream it was handed and
    // dedupes on identity, so adding a microphone in place would leave it listening to none.
    expect(controller.localStream()).not.toBe(before);
  });

  it('asks for one when nothing at all was acquired at join', async () => {
    const mic = fakeTrack('audio');
    let allow = false;
    const { controller, tracks } = setup({
      getUserMedia: vi.fn(async () => {
        if (!allow) throw new Error('NotAllowedError');
        return fakeStream([mic]);
      }),
    });
    await controller.start();
    expect(controller.localStream()).toBeNull();

    allow = true;
    await controller.setAudioEnabled(true);

    expect(sent(tracks, 'audio')).toBe(mic);
    expect(controller.localStream()?.getAudioTracks()).toEqual([mic]);
    expect(controller.state().audioEnabled).toBe(true);
  });

  it('leaves the flag off when it is refused again, rather than true with nothing behind it', async () => {
    const { controller, errors, states } = micBlocked();
    await controller.start();

    await controller.setAudioEnabled(true);

    expect(controller.state().audioEnabled).toBe(false);
    expect(states.at(-1)?.audioEnabled).toBe(false);
    expect(errors).toContain('turning the microphone on');
  });

  it('watches the acquired microphone for being unplugged, like the one from join', async () => {
    const { controller, mic, grant, lost } = micBlocked();
    await controller.start();
    grant();
    await controller.setAudioEnabled(true);

    mic.end();

    expect(lost).toEqual(['audio']);
    expect(controller.state().audioEnabled).toBe(false);
  });

  it('does not ask again to unmute a microphone it already has', async () => {
    const { controller, devices, mic } = setup();
    await controller.start();
    await controller.setAudioEnabled(false);
    const asked = (devices.getUserMedia as ReturnType<typeof vi.fn>).mock.calls.length;

    await controller.setAudioEnabled(true);

    expect((devices.getUserMedia as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(asked);
    expect(mic.enabled).toBe(true);
  });

  it('stops a microphone that arrives after the call was left', async () => {
    const mic = fakeTrack('audio');
    let release: ((stream: MediaStream) => void) | undefined;
    let joined = false;
    const { controller, tracks } = setup({
      getUserMedia: vi.fn((constraints: MediaStreamConstraints) => {
        if (!joined) return Promise.reject(new Error('NotAllowedError'));
        void constraints;
        return new Promise<MediaStream>((resolve) => (release = resolve));
      }),
    });
    await controller.start();
    joined = true;

    const unmuting = controller.setAudioEnabled(true);
    controller.stop();
    release!(fakeStream([mic]));
    await unmuting;

    expect(mic.stopped).toBe(true);
    expect(sent(tracks, 'audio')).toBeNull();
  });

  /*
    Two unmute presses while the prompt is still open used to acquire a microphone each: whichever
    resolved last was adopted on top of the first, leaving a second live track nothing pointed at —
    and a mute pressed in between was overwritten by the stale resolution, which set
    `audioEnabled` back to true unconditionally.
  */
  it('joins a second unmute to the one already waiting, and lets a mute between them win', async () => {
    const mic = fakeTrack('audio');
    const camera = fakeTrack('video');
    let allowAudio = false;
    const releases: Array<(stream: MediaStream) => void> = [];
    const { controller, tracks } = setup({
      getUserMedia: vi.fn((constraints: MediaStreamConstraints) => {
        if (constraints.audio && !allowAudio) return Promise.reject(new Error('NotAllowedError'));
        if (constraints.audio) return new Promise<MediaStream>((resolve) => releases.push(resolve));
        return Promise.resolve(fakeStream([camera]));
      }),
    });
    await controller.start();
    expect(controller.state().audioEnabled).toBe(false);
    allowAudio = true;

    const first = controller.setAudioEnabled(true);
    const second = controller.setAudioEnabled(true);
    // One prompt, not two — a second acquisition is a second live microphone.
    expect(releases).toHaveLength(1);
    await controller.setAudioEnabled(false);
    releases[0](fakeStream([mic]));
    await Promise.all([first, second]);

    expect(controller.localStream()?.getAudioTracks()).toEqual([mic]);
    // The mute won: muted in state, and the microphone it raced is silent.
    expect(controller.state().audioEnabled).toBe(false);
    expect(mic.enabled).toBe(false);
    // Held silent, and not sent: the mute won.
    expect(sent(tracks, 'audio')).toBeNull();
  });

  /*
    Two unmute presses while the first request is still open: the second queues behind it, and if
    the first is then refused, the queued one retries and succeeds. The first's refusal must not
    write `audioEnabled = false` over the second's ask — that left the recovered microphone
    disabled and the state claiming muted while the button said unmuted.
  */
  it('does not let an earlier refused request mute a later unmute', async () => {
    const mic = fakeTrack('audio');
    const camera = fakeTrack('video');
    let joined = false;
    const requests: Array<{ resolve: (stream: MediaStream) => void; reject: (error: Error) => void }> = [];
    const { controller } = setup({
      getUserMedia: vi.fn((constraints: MediaStreamConstraints) => {
        if (!constraints.audio) return Promise.resolve(fakeStream([camera]));
        if (!joined) return Promise.reject(new Error('NotAllowedError'));
        return new Promise<MediaStream>((resolve, reject) => requests.push({ resolve, reject }));
      }),
    });
    await controller.start();
    joined = true;

    const first = controller.setAudioEnabled(true);
    const second = controller.setAudioEnabled(true);
    await vi.waitFor(() => expect(requests).toHaveLength(1));

    // The first request is refused after the second was already queued; the second retries.
    requests[0].reject(new Error('NotAllowedError'));
    await vi.waitFor(() => expect(requests).toHaveLength(2));
    requests[1].resolve(fakeStream([mic]));
    await Promise.all([first, second]);

    expect(controller.state().audioEnabled).toBe(true);
    expect(mic.enabled, 'the recovered microphone was left disabled by a request that was not its own').toBe(true);
  });

  it('still lets a later mute win over a queued unmute', async () => {
    // The same shape, but the press between the refusal and the retry is a mute: the microphone
    // the retry lands is adopted silent, as muting a live track would have left it.
    const mic = fakeTrack('audio');
    const camera = fakeTrack('video');
    let joined = false;
    const requests: Array<{ resolve: (stream: MediaStream) => void; reject: (error: Error) => void }> = [];
    const { controller } = setup({
      getUserMedia: vi.fn((constraints: MediaStreamConstraints) => {
        if (!constraints.audio) return Promise.resolve(fakeStream([camera]));
        if (!joined) return Promise.reject(new Error('NotAllowedError'));
        return new Promise<MediaStream>((resolve, reject) => requests.push({ resolve, reject }));
      }),
    });
    await controller.start();
    joined = true;

    const first = controller.setAudioEnabled(true);
    const second = controller.setAudioEnabled(true);
    await vi.waitFor(() => expect(requests).toHaveLength(1));

    requests[0].reject(new Error('NotAllowedError'));
    await controller.setAudioEnabled(false);
    await vi.waitFor(() => expect(requests).toHaveLength(2));
    requests[1].resolve(fakeStream([mic]));
    await Promise.all([first, second]);

    expect(controller.state().audioEnabled).toBe(false);
    expect(mic.enabled).toBe(false);
  });

  /*
    An unmute pressed while `start`'s own request is still on the prompt. That request asks for a
    microphone too but never took the device turn, so the unmute opened a second request beside it —
    and whichever resolved last overwrote `stream`, leaving the other's microphone live and held
    by nothing `stop()` could reach.
  */
  it("waits for start's open request rather than opening a second microphone beside it", async () => {
    const mic = fakeTrack('audio');
    const camera = fakeTrack('video');
    const releases: Array<(stream: MediaStream) => void> = [];
    const { controller, tracks } = setup({
      getUserMedia: vi.fn(() => new Promise<MediaStream>((resolve) => releases.push(resolve))),
    });

    const starting = controller.start();
    await vi.waitFor(() => expect(releases).toHaveLength(1));

    await controller.setAudioEnabled(false);
    const unmuting = controller.setAudioEnabled(true);
    // The unmute must queue behind start's request, not ask beside it.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(releases, "the unmute opened a second request while start's was open").toHaveLength(1);

    releases[0](fakeStream([mic, camera]));
    await Promise.all([starting, unmuting]);

    expect(releases).toHaveLength(1);
    expect(controller.localStream()?.getAudioTracks()).toEqual([mic]);
    expect(mic.enabled).toBe(true);
    expect(controller.state().audioEnabled).toBe(true);
    expect(sent(tracks, 'audio')).toBe(mic);
  });

  /*
    An unmute queued behind `start`, whose microphone was refused. `start` marked the call muted
    over the newer unmute, so when the unmute's own request was granted its microphone was
    switched off at once and the call stayed muted.
  */
  it("keeps an unmute queued behind start when start's microphone is refused", async () => {
    const mic = fakeTrack('audio');
    const camera = fakeTrack('video');
    const requests: Array<{ resolve: (s: MediaStream) => void; reject: (e: unknown) => void }> = [];
    const { controller, tracks } = setup({
      getUserMedia: vi.fn(() => new Promise<MediaStream>((resolve, reject) => requests.push({ resolve, reject }))),
    });

    const starting = controller.start();
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    const unmuting = controller.setAudioEnabled(true);

    requests[0].reject(new DOMException('denied', 'NotAllowedError'));
    await vi.waitFor(() => expect(requests).toHaveLength(2));
    requests[1].reject(new DOMException('denied', 'NotAllowedError'));
    await vi.waitFor(() => expect(requests).toHaveLength(3));
    requests[2].resolve(fakeStream([camera]));
    await vi.waitFor(() => expect(requests).toHaveLength(4));
    requests[3].resolve(fakeStream([mic]));
    await Promise.all([starting, unmuting]);

    expect(controller.state().audioEnabled).toBe(true);
    expect(mic.enabled).toBe(true);
    expect(sent(tracks, 'audio')).toBe(mic);
  });

  it('keeps an unmute queued behind start when start gets nothing at all', async () => {
    const mic = fakeTrack('audio');
    const requests: Array<{ resolve: (s: MediaStream) => void; reject: (e: unknown) => void }> = [];
    const { controller, tracks } = setup({
      getUserMedia: vi.fn(() => new Promise<MediaStream>((resolve, reject) => requests.push({ resolve, reject }))),
    });

    const starting = controller.start();
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    const unmuting = controller.setAudioEnabled(true);

    for (let i = 0; i < 3; i++) {
      await vi.waitFor(() => expect(requests).toHaveLength(i + 1));
      requests[i].reject(new DOMException('denied', 'NotAllowedError'));
    }
    await vi.waitFor(() => expect(requests).toHaveLength(4));
    requests[3].resolve(fakeStream([mic]));
    await Promise.all([starting, unmuting]);

    expect(controller.state()).toMatchObject({ audioEnabled: true, videoEnabled: false });
    expect(mic.enabled).toBe(true);
    expect(sent(tracks, 'audio')).toBe(mic);
  });

  /*
    Camera on, then off, while a microphone switch is on the prompt. The "on" waited for the switch
    and wrote its state only afterwards, so it undid the "off" that came after it.
  */
  it('lets a later camera-off win over a camera-on queued behind a microphone switch', async () => {
    const mic = fakeTrack('audio');
    const camera = fakeTrack('video');
    const requests: Array<{ resolve: (s: MediaStream) => void; reject: (e: unknown) => void }> = [];
    const { controller, tracks } = setup({
      getUserMedia: vi.fn(() => new Promise<MediaStream>((resolve, reject) => requests.push({ resolve, reject }))),
    });
    const starting = controller.start();
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    requests[0].resolve(fakeStream([mic, camera]));
    await starting;

    const switching = controller.setDevice('audio', 'other-mic');
    await vi.waitFor(() => expect(requests).toHaveLength(2));
    const on = controller.setVideoEnabled(true);
    await controller.setVideoEnabled(false);
    requests[1].resolve(fakeStream([fakeTrack('audio')]));
    await Promise.all([switching, on]);

    expect(controller.state().videoEnabled).toBe(false);
    expect(camera.enabled).toBe(false);
    // Held silent, and not sent: the camera-off won.
    expect(sent(tracks, 'video')).toBeNull();
  });

  it("lets a later camera-off win over a camera-on queued behind start's request", async () => {
    const mic = fakeTrack('audio');
    const camera = fakeTrack('video');
    const requests: Array<{ resolve: (s: MediaStream) => void; reject: (e: unknown) => void }> = [];
    const { controller, tracks } = setup({
      getUserMedia: vi.fn(() => new Promise<MediaStream>((resolve, reject) => requests.push({ resolve, reject }))),
    });

    const starting = controller.start();
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    const on = controller.setVideoEnabled(true);
    await controller.setVideoEnabled(false);
    requests[0].resolve(fakeStream([mic, camera]));
    await Promise.all([starting, on]);

    expect(requests).toHaveLength(1);
    expect(controller.state().videoEnabled).toBe(false);
    expect(camera.enabled).toBe(false);
    // Held silent, and not sent: the camera-off won.
    expect(sent(tracks, 'video')).toBeNull();
  });

  /*
    The same race for the camera: turning it off and on while `start`'s request is on the prompt
    opened a second camera request, and whichever resolved last overwrote `stream`, leaving the
    other camera live and held by nothing `stop()` could reach.
  */
  it("waits for start's open request rather than opening a second camera beside it", async () => {
    const mic = fakeTrack('audio');
    const camera = fakeTrack('video');
    const releases: Array<(stream: MediaStream) => void> = [];
    const { controller, tracks } = setup({
      getUserMedia: vi.fn(() => new Promise<MediaStream>((resolve) => releases.push(resolve))),
    });

    const starting = controller.start();
    await vi.waitFor(() => expect(releases).toHaveLength(1));

    await controller.setVideoEnabled(false);
    const turningOn = controller.setVideoEnabled(true);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(releases, "the camera opened a second request while start's was open").toHaveLength(1);

    releases[0](fakeStream([mic, camera]));
    await Promise.all([starting, turningOn]);

    expect(releases).toHaveLength(1);
    expect(controller.localStream()?.getVideoTracks()).toEqual([camera]);
    expect(camera.enabled).toBe(true);
    expect(controller.state().videoEnabled).toBe(true);
    expect(sent(tracks, 'video')).toBe(camera);
  });
});

describe('acquisition cancelled mid-prompt', () => {
  /**
   * `getUserMedia` sits behind a permission prompt, so it can be outstanding for as long as the user
   * takes to answer. Leaving the call in that window used to run `stop()` against a null stream —
   * nothing to close — and then the promise resolved into a live camera and microphone that nothing
   * held a reference to. They stayed on for the life of the document.
   */
  function deferredSetup() {
    const mic = fakeTrack('audio');
    const camera = fakeTrack('video');
    let release!: (stream: MediaStream) => void;
    const pending = new Promise<MediaStream>((resolve) => (release = resolve));

    const { controller, tracks, states, errors } = setup({ getUserMedia: vi.fn(() => pending) });
    return { controller, mic, camera, tracks, states, errors, arrive: () => release(fakeStream([mic, camera])) };
  }

  it('stops a stream that arrives after stop()', async () => {
    const { controller, mic, camera, arrive } = deferredSetup();

    const starting = controller.start();
    controller.stop();
    arrive();
    await starting;

    expect(mic.stopped).toBe(true);
    expect(camera.stopped).toBe(true);
    expect(controller.localStream()).toBeNull();
  });

  it('does not publish tracks the call no longer wants', async () => {
    const { controller, tracks, arrive } = deferredSetup();

    const starting = controller.start();
    controller.stop();
    arrive();
    await starting;

    // `stop()` publishes nulls; a late arrival must not put a live track back on the mesh after it.
    expect(sent(tracks, 'audio')).toBeNull();
    expect(sent(tracks, 'video')).toBeNull();
  });

  it('keeps a stream that arrives while the attempt is still current', async () => {
    const { controller, mic, arrive } = deferredSetup();

    const starting = controller.start();
    arrive();
    await starting;

    expect(mic.stopped).toBe(false);
    expect(controller.localStream()).not.toBeNull();
  });

  it('discards a superseded attempt when start is called twice', async () => {
    const first = fakeTrack('audio');
    const second = fakeTrack('audio');
    const streams = [fakeStream([first]), fakeStream([second])];
    let call = 0;
    const releases: Array<(s: MediaStream) => void> = [];
    const { controller } = setup({
      getUserMedia: vi.fn(() => new Promise<MediaStream>((resolve) => releases.push(resolve))),
    });

    const a = controller.start();
    controller.stop();
    const b = controller.start();
    releases[0](streams[call++]);
    // The second attempt takes the mic turn only once the abandoned one has settled.
    await vi.waitFor(() => expect(releases).toHaveLength(2));
    releases[1](streams[call]);
    await Promise.all([a, b]);

    // The abandoned attempt's device is closed; the current one's is kept.
    expect(first.stopped).toBe(true);
    expect(second.stopped).toBe(false);
  });

  /*
    The queued half of the race: two unmutes — one request dispatched, one waiting on the turn —
    and the leave cancels only the first. When it settled, the second woke and asked for a
    microphone with the post-stop generation, whose `current()` check passes trivially, and
    adopted it into a stream the call no longer owned.
  */
  it('does not dispatch a queued unmute after the call was left', async () => {
    const mic = fakeTrack('audio');
    let joined = false;
    const releases: Array<(stream: MediaStream) => void> = [];
    const { controller } = setup({
      getUserMedia: vi.fn(() => {
        if (!joined) return Promise.reject(new Error('NotAllowedError'));
        return new Promise<MediaStream>((resolve) => releases.push(resolve));
      }),
    });
    await controller.start();
    joined = true;

    const first = controller.setAudioEnabled(true);
    const second = controller.setAudioEnabled(true);
    await vi.waitFor(() => expect(releases).toHaveLength(1));

    controller.stop();
    releases[0](fakeStream([mic]));
    await first;
    // Give the queued unmute its turn: the leave must have cancelled it, not let it ask.
    await new Promise((resolve) => setTimeout(resolve, 0));
    const asked = releases.length;
    for (const release of releases.slice(1)) release(fakeStream([fakeTrack('audio')]));
    await second;

    expect(asked, 'a queued unmute asked for a microphone after the call was left').toBe(1);
    expect(controller.localStream()).toBeNull();
  });

  /*
    And a dispatched request the leave overtook must not publish either: `acquireMic` stops the
    late track, but the caller then went on to write track flags and emit state — which lands on
    top of whatever the controller, or the next call, has said since.
  */
  it('does not publish state for an unmute the leave overtook', async () => {
    const mic = fakeTrack('audio');
    let joined = false;
    let release: ((stream: MediaStream) => void) | undefined;
    const { controller, states } = setup({
      getUserMedia: vi.fn(() => {
        if (!joined) return Promise.reject(new Error('NotAllowedError'));
        return new Promise<MediaStream>((resolve) => (release = resolve));
      }),
    });
    await controller.start();
    joined = true;

    const unmuting = controller.setAudioEnabled(true);
    await vi.waitFor(() => expect(release).toBeDefined());
    const emitted = states.length;
    controller.stop();
    release!(fakeStream([mic]));
    await unmuting;

    expect(mic.stopped).toBe(true);
    // `stop()` emitted once; the unmute it overtook adds nothing.
    expect(states).toHaveLength(emitted + 1);
  });
});

/**
 * A device that goes away while it is being used.
 *
 * Nothing watched the tracks this agent was *sending*. Only remote ones were watched, and the screen
 * track for the browser's own "Stop sharing" bar — so unplugging a USB headset mid-call ended the
 * track and changed nothing else: the flag stayed true, presence went on publishing `audioEnabled:
 * true`, and every peer's roster showed this agent unmuted while they sent silence. No error,
 * nothing on screen, and no way to find out except by being told.
 */
describe('a device that is unplugged mid-call', () => {
  it('reports the microphone going, and stops claiming to be sending it', async () => {
    const { controller, mic, tracks, lost } = setup();
    await controller.start();

    mic.end();

    expect(lost, 'nobody was told the microphone went').toEqual(['audio']);
    expect(sent(tracks, 'audio'), 'the mesh was still being handed a dead track').toBe(null);
    expect(controller.state().audioEnabled, 'presence would have gone on saying unmuted').toBe(false);
  });

  it('reports the camera going, on its own terms', async () => {
    const { controller, camera, tracks, lost } = setup();
    await controller.start();

    camera.end();

    expect(lost).toEqual(['video']);
    expect(sent(tracks, 'video')).toBe(null);
    expect(controller.state().videoEnabled).toBe(false);
  });

  it('leaves the other device alone', async () => {
    // The two are independent: losing a camera is not a reason to stop sending audio, and the bug
    // this fixes would be replaced by a worse one if it were.
    const { controller, mic, camera, tracks } = setup();
    await controller.start();

    camera.end();

    expect(sent(tracks, 'audio')).toBe(mic);
    expect(controller.state().audioEnabled).toBe(true);
  });

  it('says nothing when the call ends, which is not a device going away', async () => {
    /*
      `track.stop()` does not fire `ended` — the spec fires it for the source ending, not for the
      consumer letting go — so hanging up is silent here by construction. Asserted because the whole
      design rests on it: if it were not true, every leave would report two lost devices.
    */
    const { controller, lost } = setup();
    await controller.start();

    controller.stop();

    expect(lost).toEqual([]);
  });
});

/**
 * Sending a different microphone or camera, mid-call.
 *
 * The swap itself was always free — `replaceTrack` does not renegotiate, which is the path screen
 * share has used since it was written. What had to be built was everything around it: the constraint
 * that pins a device, a way to publish a *replaced* audio track (it was published exactly once, at
 * start, and never again), and a new stream identity so the modules downstream learn about it.
 */
describe('choosing a device', () => {
  it('asks for the chosen one exactly, so it cannot silently open something else', async () => {
    /*
      `exact` rather than `ideal`. A soft hint is advisory and a browser may ignore it, which would
      give a picker that appears to work and does not — the one outcome with no way back, since
      nothing on screen would say the choice had not been taken.
    */
    const { controller, devices } = setup();
    await controller.start();

    await controller.setDevice('audio', 'mic-2');

    const asked = (devices.getUserMedia as unknown as { mock: { calls: [MediaStreamConstraints][] } }).mock.calls;
    expect(asked.at(-1)?.[0].audio).toMatchObject({ deviceId: { exact: 'mic-2' } });
  });

  it('publishes the replacement, which the audio side had no way to do', async () => {
    // A second microphone, so the swap is observable: the shared fake hands back the same track
    // objects every time, which is right for every other test here and useless for this one.
    const second = fakeTrack('audio');
    let opened = 0;
    const { controller, tracks } = setup({
      getUserMedia: async () => (++opened === 1 ? fakeStream([fakeTrack('audio')]) : fakeStream([second])),
    });
    await controller.start();
    const before = sent(tracks, 'audio');

    await controller.setDevice('audio', 'mic-2');

    expect(sent(tracks, 'audio'), 'the mesh was never told the microphone changed').not.toBe(before);
    expect(sent(tracks, 'audio')).toBe(second);
  });

  it('hands out a new stream, because identity is how the change is announced', async () => {
    /*
      The stream is shared: the store publishes it through `media.publish` and the transcriber reads
      it with `media.input()`. That store's setter dedupes on identity — deliberately, so a mute does
      not re-announce the same capture — so mutating the tracks in place would change what is being
      sent and tell nobody. The transcriber would go on listening to a microphone that had been
      unplugged from the graph, transcribing silence, with nothing saying why.
    */
    const { controller } = setup();
    await controller.start();
    const before = controller.localStream();

    await controller.setDevice('audio', 'mic-2');

    expect(controller.localStream()).not.toBe(before);
  });

  it('keeps the old device running when the new one cannot be opened', async () => {
    /*
      Acquire, then let go. A device unplugged between listing and choosing, or held exclusively by
      another application, must leave the call exactly as it was rather than silent — which is only
      true if the old track is stopped *after* the new one is open, never before.
    */
    const working = fakeTrack('audio');
    let opened = 0;
    const { controller, tracks } = setup({
      getUserMedia: async () => {
        // The join succeeds; the switch after it is refused.
        if (++opened === 1) return fakeStream([working]);
        throw new Error('device in use');
      },
    });
    await controller.start();

    const switched = await controller.setDevice('audio', 'mic-2');

    expect(switched, 'a refusal was reported as a success').toBe(false);
    expect(sent(tracks, 'audio'), 'the working device was dropped on a failed switch').toBe(working);
    expect(working.stopped, 'the old track was stopped before the new one was open').toBe(false);
  });

  it('remembers a choice made before anything is open', async () => {
    // Choosing before joining is the case the settings screen exists for, so this must not require a
    // live call — the id is kept and `start` asks for it.
    const { controller, devices } = setup();

    expect(await controller.setDevice('video', 'cam-9')).toBe(true);
    await controller.start();

    const asked = (devices.getUserMedia as unknown as { mock: { calls: [MediaStreamConstraints][] } }).mock.calls;
    expect(asked[0][0].video).toMatchObject({ deviceId: { exact: 'cam-9' } });
  });

  it('keeps asking for the chosen camera when video is toggled off and on', async () => {
    /*
      The re-acquire in `setVideoEnabled` rebuilt its constraints from `DEFAULT_CONSTRAINTS`,
      discarding whatever `start` was given. Harmless while nothing passed anything, and silently
      wrong the moment a chosen camera exists: the first toggle reverted to the system default while
      the picker went on claiming the choice.
    */
    const { controller, devices, camera } = setup();
    await controller.setDevice('video', 'cam-9');
    await controller.start();

    camera.end();
    await controller.setVideoEnabled(true);

    const asked = (devices.getUserMedia as unknown as { mock: { calls: [MediaStreamConstraints][] } }).mock.calls;
    expect(asked.at(-1)?.[0].video).toMatchObject({ deviceId: { exact: 'cam-9' } });
  });

  /*
    A switch while an unmute is still waiting on the prompt used to acquire in parallel with it, and
    whichever resolved second decided the stream: the retry landing last appended its microphone
    beside the chosen one — two live tracks, one published and one held by nothing. The switch waits
    for the retry to land and then replaces it, so exactly one microphone survives: the chosen one.
  */
  it('settles a microphone already being asked for before switching to another', async () => {
    const camera = fakeTrack('video');
    const retried = fakeTrack('audio');
    const chosenTrack = fakeTrack('audio');
    let allowAudio = false;
    const releases: Array<() => void> = [];
    const { controller, tracks } = setup({
      getUserMedia: vi.fn((constraints: MediaStreamConstraints) => {
        if (constraints.audio && !allowAudio) return Promise.reject(new Error('NotAllowedError'));
        if (constraints.audio) {
          // The switch pins a device exactly; the retry asks for whatever the system offers.
          const exact = typeof constraints.audio === 'object' && !!constraints.audio.deviceId;
          return new Promise<MediaStream>((resolve) => {
            releases.push(() => resolve(fakeStream([exact ? chosenTrack : retried])));
          });
        }
        return Promise.resolve(fakeStream([camera]));
      }),
    });
    await controller.start();
    allowAudio = true;

    const unmuting = controller.setAudioEnabled(true);
    await vi.waitFor(() => expect(releases).toHaveLength(1));
    const switching = controller.setDevice('audio', 'mic-2');

    // Answer them newest-first — the order that used to leave the retry's microphone running beside
    // the chosen one. Fixed, the switch only asks once the retry has landed, so its release appears
    // here only once the first has been answered.
    while (releases.length) {
      releases.pop()!();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    await Promise.all([unmuting, switching]);

    expect(controller.localStream()?.getAudioTracks()).toEqual([chosenTrack]);
    expect(retried.stopped).toBe(true);
    expect(chosenTrack.stopped).toBe(false);
    expect(sent(tracks, 'audio')).toBe(chosenTrack);
  });

  it('remembers a microphone chosen while none is open, and opens that one on unmute', async () => {
    // Choosing a device that is off must not open it: the light would come on for nothing.
    const chosenTrack = fakeTrack('audio');
    const getUserMedia = vi.fn(async () => fakeStream([chosenTrack]));
    const { controller, tracks } = setup({ getUserMedia });
    await controller.setAudioEnabled(false);
    await controller.setVideoEnabled(false);
    await controller.start();

    expect(await controller.setDevice('audio', 'mic-2')).toBe(true);
    expect(getUserMedia).not.toHaveBeenCalled();

    await controller.setAudioEnabled(true);
    expect(getUserMedia).toHaveBeenCalledWith({
      audio: expect.objectContaining({ deviceId: { exact: 'mic-2' } }),
    });
    expect(controller.localStream()?.getAudioTracks()).toEqual([chosenTrack]);
    expect(sent(tracks, 'audio')).toBe(chosenTrack);
  });
});

describe('starting with the microphone and camera off', () => {
  it('opens nothing, and holds one empty stream for devices turned on later', async () => {
    const { controller, devices } = setup();
    await controller.setAudioEnabled(false);
    await controller.setVideoEnabled(false);
    await controller.start();

    expect(devices.getUserMedia).not.toHaveBeenCalled();
    const stream = controller.localStream();
    expect(stream?.getTracks()).toEqual([]);
    expect(controller.state()).toMatchObject({ audioEnabled: false, videoEnabled: false });

    // The camera joins that same stream when it is turned on.
    await controller.setVideoEnabled(true);
    expect(controller.localStream()).toBe(stream);
    expect(stream?.getVideoTracks()).toHaveLength(1);
  });
});

/**
 * Turning a device on when the one the person chose is not there.
 *
 * Seen in a real call: the microphone ended mid-call, the chosen device did not come back under the
 * same id, and every unmute failed on `exact` — muted, with no way out but the settings page. A
 * turn-on falls back to the system default and says so; a deliberate switch still fails.
 */
describe('a chosen device that is not connected', () => {
  const missing = (name: string) => {
    const error = new Error('gone');
    error.name = name;
    return error;
  };
  const pinned = (constraint: MediaStreamConstraints['audio']) =>
    typeof constraint === 'object' && !!(constraint.deviceId as { exact?: string } | undefined)?.exact;

  function withGoneMic(errorName = 'OverconstrainedError') {
    const replacement = fakeTrack('audio');
    const world = setup({
      getUserMedia: vi.fn(async (constraints: MediaStreamConstraints) => {
        if (pinned(constraints.audio)) throw missing(errorName);
        return fakeStream([constraints.audio ? replacement : fakeTrack('video')]);
      }),
    });
    return { ...world, replacement };
  }

  it.each(['OverconstrainedError', 'NotFoundError'])(
    'unmutes on the system default after the microphone was lost (%s), and says so',
    async (name) => {
      const { controller, replacement, tracks, fellBack, devices } = withGoneMic(name);
      // The call has no microphone (it was lost, or never opened) and the chosen one is not connected.
      await controller.setDevice('audio', 'mic-gone');
      await controller.setAudioEnabled(false);
      await controller.setAudioEnabled(true);

      expect(fellBack).toEqual(['audio']);
      expect(sent(tracks, 'audio')).toBe(replacement);
      expect(controller.state().audioEnabled).toBe(true);
      const calls = (devices.getUserMedia as ReturnType<typeof vi.fn>).mock.calls;
      expect(pinned(calls[0][0].audio), 'first tried the chosen device').toBe(true);
      expect(pinned(calls[1][0].audio), 'then the default').toBe(false);
    },
  );

  it('fails as itself when nothing is pinned, rather than retrying', async () => {
    const { controller, fellBack, errors } = setup({
      getUserMedia: vi.fn(async () => {
        throw missing('NotFoundError');
      }),
    });
    await controller.setAudioEnabled(true);
    expect(fellBack).toEqual([]);
    expect(errors).toContain('turning the microphone on');
    expect(controller.state().audioEnabled).toBe(false);
  });

  it('does not retry on the default after a leave overtook the turn-on', async () => {
    let reject: (error: Error) => void = () => {};
    const getUserMedia = vi.fn(() => new Promise<MediaStream>((_, fail) => (reject = fail)));
    const { controller, fellBack } = setup({ getUserMedia });
    await controller.setDevice('audio', 'mic-gone');
    const unmute = controller.setAudioEnabled(true);
    await Promise.resolve();
    controller.stop();
    reject(missing('OverconstrainedError'));
    await unmute;

    expect(getUserMedia, 'no second capture request after the leave').toHaveBeenCalledTimes(1);
    expect(fellBack).toEqual([]);
  });

  it('does not retry a refused permission', async () => {
    const { controller, fellBack } = setup({
      getUserMedia: vi.fn(async () => {
        throw missing('NotAllowedError');
      }),
    });
    await controller.setDevice('audio', 'mic-gone');
    await controller.setAudioEnabled(true);
    expect(fellBack).toEqual([]);
    expect(controller.state().audioEnabled).toBe(false);
  });

  it('keeps the choice, so the device is used again when it returns', async () => {
    const { controller, devices } = withGoneMic();
    await controller.setDevice('audio', 'mic-gone');
    await controller.setAudioEnabled(true);
    await controller.setAudioEnabled(false);
    await controller.setAudioEnabled(true);
    // Still pinned on the next attempt: the choice was not cleared by the fallback.
    const first = (devices.getUserMedia as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(pinned(first.audio)).toBe(true);
  });

  it('turns the camera on with the default when the chosen camera is gone', async () => {
    const replacement = fakeTrack('video');
    const { controller, fellBack, tracks } = setup({
      getUserMedia: vi.fn(async (constraints: MediaStreamConstraints) => {
        if (typeof constraints.video === 'object' && constraints.video.deviceId) throw missing('OverconstrainedError');
        return fakeStream([replacement]);
      }),
    });
    await controller.setDevice('video', 'cam-gone');
    await controller.setVideoEnabled(true);
    expect(fellBack).toEqual(['video']);
    expect(sent(tracks, 'video')).toBe(replacement);
  });

  it('still fails a deliberate switch to a missing device, and keeps the working one', async () => {
    const { controller, tracks, fellBack, errors } = setup({
      getUserMedia: vi.fn(async (constraints: MediaStreamConstraints) => {
        if (pinned(constraints.audio)) throw missing('OverconstrainedError');
        return fakeStream([fakeTrack('audio'), fakeTrack('video')]);
      }),
    });
    await controller.start();
    const before = sent(tracks, 'audio');

    expect(await controller.setDevice('audio', 'mic-gone')).toBe(false);

    expect(errors).toContain('switching microphone');
    expect(fellBack, 'a switch must not quietly pick something else').toEqual([]);
    expect(sent(tracks, 'audio')).toBe(before);
  });
});
