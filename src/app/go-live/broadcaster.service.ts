import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { ApiConfiguration } from '../api/api-configuration';
import { Status } from '../api/models/status';
import { OwncastLiveService } from '../api/services/owncast-live.service';
import { OWNCAST_BASE_URL } from '../owncast.service';

export type BroadcastState = 'off' | 'starting' | 'live' | 'stopping';

/** The answer to somebody whom no admin has allowed to broadcast (or who was banned). */
export const NO_GRANT = 'You may not broadcast: an admin has to give you a broadcast grant first.';

const PIECE_MS = 1000;
/** Pieces waiting to be sent; more means that the connection cannot carry the stream. */
const MAX_WAITING = 15;
const TRIES = 3;
/** What Firefox, Chrome and Safari can record, best first. */
const FORMATS = ['video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];

/**
 * Sends what the page records to the mesh, a second at a time. It belongs to the
 * app, not to the page, but the page ends it when it is left: its picture ends too.
 */
@Injectable({ providedIn: 'root' })
export class BroadcasterService {
  private readonly api = inject(OwncastLiveService);

  readonly state = signal<BroadcastState>('off');
  readonly since = signal<number | null>(null);
  /** Why the last broadcast ended by itself; '' when it did not. */
  readonly problem = signal('');

  private recorder: MediaRecorder | null = null;
  private id = '';
  private waiting: Blob[] = [];
  private sent = 0;
  private sending: Promise<void> | null = null;

  newRecorder = (stream: MediaStream): MediaRecorder => new MediaRecorder(stream, {
    mimeType: FORMATS.find(f => MediaRecorder.isTypeSupported(f)),
    videoBitsPerSecond: 2_500_000, audioBitsPerSecond: 128_000,
  });
  pause = (ms: number): Promise<void> => new Promise(done => setTimeout(done, ms));

  constructor() {
    const base = inject(OWNCAST_BASE_URL);
    if (base) {
      inject(ApiConfiguration).rootUrl = base;
    }
  }

  status(): Promise<Status> {
    return this.api.getLiveStatus();
  }

  /** Resolves once on air; rejects with a sentence for the streamer. */
  async start(stream: MediaStream): Promise<void> {
    this.problem.set('');
    this.state.set('starting');
    try {
      const recorder = this.newRecorder(stream);
      this.id = (await this.api.startLive()).id ?? '';
      this.waiting = [];
      this.sent = 0;
      this.recorder = recorder;
      recorder.ondataavailable = e => this.take(e.data);
      recorder.onerror = () => void this.fail('Your browser stopped recording.');
      recorder.start(PIECE_MS);
      this.since.set(Date.now());
      this.state.set('live');
    } catch (e) {
      this.state.set('off');
      throw new Error(reason(e));
    }
  }

  /** Send what is left, then go off air. */
  async stop(): Promise<void> {
    if (this.state() !== 'live') {
      return;
    }
    this.state.set('stopping');
    await this.endRecording();
    await this.sending;
    await this.goOff();
  }

  private take(piece: Blob): void {
    if (!piece.size || !this.recorder) {
      return;
    }
    // A piece goes out under its own type, and the mesh takes plain bytes only.
    this.waiting.push(piece.slice(0, piece.size, 'application/octet-stream'));
    if (this.waiting.length > MAX_WAITING) {
      void this.fail('Your connection is too slow for this stream.');
      return;
    }
    this.sending ??= this.sendAll().finally(() => { this.sending = null; });
  }

  private async sendAll(): Promise<void> {
    while (this.waiting.length) {
      const piece = this.waiting[0];
      try {
        await this.send(piece);
      } catch (e) {
        if (this.recorder) {
          void this.fail(reason(e));
        }
        return;
      }
      this.waiting.shift();
      this.sent++;
    }
  }

  private async send(piece: Blob): Promise<void> {
    for (let again = 1; ; again++) {
      try {
        return await this.api.sendLivePiece({ id: this.id, number: this.sent, body: piece });
      } catch (e) {
        // Only a lost connection or a gateway in trouble is worth another try.
        const status = e instanceof HttpErrorResponse ? e.status : 0;
        if (again >= TRIES || (status !== 0 && status !== 503 && status !== 504)) {
          throw e;
        }
        await this.pause(400 * again);
      }
    }
  }

  private async fail(why: string): Promise<void> {
    if (this.state() === 'off') {
      return;
    }
    this.problem.set(why);
    this.waiting = [];
    if (this.recorder) {
      this.recorder.ondataavailable = null;   // its last piece has nowhere to go
    }
    await this.endRecording();
    await this.goOff();
  }

  private endRecording(): Promise<void> {
    const recorder = this.recorder;
    if (!recorder || recorder.state === 'inactive') {
      this.recorder = null;
      return Promise.resolve();
    }
    return new Promise(done => {
      recorder.onstop = () => {
        this.recorder = null;
        done();
      };
      recorder.stop();
    });
  }

  private async goOff(): Promise<void> {
    this.since.set(null);
    this.state.set('off');
    // If this gets lost, the mesh ends the broadcast by itself after a few seconds.
    await this.api.stopLive({ id: this.id }).catch(() => undefined);
  }
}

function reason(e: unknown): string {
  if (e instanceof HttpErrorResponse) {
    const said = typeof e.error === 'string' ? parse(e.error) : e.error;
    if (e.status === 403) {
      return NO_GRANT;
    }
    if (e.status === 0) {
      return 'The mesh could not be reached.';
    }
    const message = said?.message ?? said?.error;
    return typeof message === 'string' && message ? message : `The mesh answered with an error (${e.status}).`;
  }
  return 'Your browser cannot record this picture.';
}

function parse(text: string): { message?: unknown; error?: unknown } | null {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
