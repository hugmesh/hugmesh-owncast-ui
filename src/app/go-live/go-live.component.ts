import { DecimalPipe } from '@angular/common';
import { Component, DestroyRef, ElementRef, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MicOpennessService, MouthDrive } from '../avatar-cam/mic-openness.service';
import { OwncastApiError, OwncastService, OwncastStream } from '../owncast.service';
import { SessionService } from '../session.service';
import { BroadcasterService, NO_GRANT } from './broadcaster.service';
import { LiveSource, LiveSourcesService, PICTURE, SourceError, SourceKind, deviceProblem } from './live-sources';
import { Ticker, startTicker } from './ticker';

const FRAMES_PER_SECOND = 30;

export const BACKDROPS = [
  { colour: '#232136', label: 'Night' },
  { colour: '#2a6f97', label: 'Sea' },
  { colour: '#3b6b4a', label: 'Forest' },
  { colour: '#d9a5b3', label: 'Rose' },
  { colour: '#00b140', label: 'Green screen' },
] as const;

/**
 * Start a stream from the browser: choose the camera, the 2D or the 3D character,
 * see the picture as viewers will, and go live. No other program is needed.
 *
 * Everything is drawn on one canvas; that canvas and the microphone are what the
 * BroadcasterService records and sends.
 */
@Component({
  selector: 'hug-go-live',
  standalone: true,
  imports: [RouterLink, DecimalPipe],
  templateUrl: './go-live.component.html',
  styleUrl: './go-live.component.scss',
})
export class GoLiveComponent implements OnInit {
  private readonly sources = inject(LiveSourcesService);
  private readonly mic = inject(MicOpennessService);
  private readonly owncast = inject(OwncastService);
  private readonly session = inject(SessionService);
  readonly broadcast = inject(BroadcasterService);

  private readonly picture = viewChild.required<ElementRef<HTMLCanvasElement>>('picture');
  private readonly holder = viewChild.required<ElementRef<HTMLElement>>('holder');

  readonly size = PICTURE;
  readonly backdrops = BACKDROPS;
  readonly kinds: readonly { kind: SourceKind; label: string; about: string }[] = [
    { kind: 'camera', label: 'Camera', about: 'Show yourself' },
    { kind: 'avatar2d', label: '2D character', about: 'From Character Studio' },
    { kind: 'avatar3d', label: '3D character', about: 'From Character Forge' },
  ];

  readonly kind = signal<SourceKind | null>(null);
  readonly opening = signal(false);
  readonly sourceProblem = signal<SourceError | null>(null);
  readonly expressions = signal<LiveSource['expressions']>([]);
  readonly expression = signal('');
  readonly backdrop = signal<string>(BACKDROPS[0].colour);
  readonly cameras = signal<MediaDeviceInfo[]>([]);
  readonly cameraId = signal('');

  readonly micOn = signal(false);
  readonly micProblem = signal('');
  private readonly drive = signal<MouthDrive | null>(null);
  readonly loudness = computed(() => (this.micOn() ? this.drive()?.openness() ?? 0 : 0));

  readonly title = signal('');
  readonly available = signal<boolean | null>(null);
  readonly someoneElse = signal(false);
  readonly startProblem = signal('');
  readonly seconds = signal(0);

  readonly state = this.broadcast.state;
  readonly ready = computed(() => this.kind() !== null && !this.opening() && !this.sourceProblem());
  readonly noGrant = computed(() => [this.startProblem(), this.broadcast.problem()].includes(NO_GRANT));
  readonly canGrant = this.session.canManage;

  private source: LiveSource | null = null;
  private ticker: Ticker | null = null;
  private micStream: MediaStream | null = null;
  private sound: { ctx: AudioContext; out: MediaStreamAudioDestinationNode } | null = null;
  private stream: OwncastStream | null = null;
  private opened = 0;
  private left = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.left = true;
      void this.broadcast.stop();
      this.opened++;
      this.source?.close();
      this.ticker?.stop();
      this.stopMic();
      void this.sound?.ctx.close().catch(() => undefined);
    });
  }

  ngOnInit(): void {
    this.ticker = startTicker(1000 / FRAMES_PER_SECOND, () => this.drawFrame());
    void this.lookAround();
  }

  private async lookAround(): Promise<void> {
    try {
      const status = await this.broadcast.status();
      this.available.set(status.available === true);
      this.someoneElse.set(status.live === true && status.mine !== true);
    } catch {
      this.available.set(null);
    }
    try {
      this.stream = await this.owncast.getMyStream();
      this.title.update(typed => typed || (this.stream?.title ?? ''));
    } catch {
      // No stream yet (404), or it can't be read: going live saves the title.
    }
  }

  async choose(kind: SourceKind): Promise<void> {
    const run = ++this.opened;
    this.kind.set(kind);
    this.opening.set(true);
    this.sourceProblem.set(null);
    this.source?.close();
    this.source = null;
    this.expressions.set([]);
    this.expression.set('');
    if (!this.micOn() && !this.micProblem()) {
      void this.startMic();
    }
    try {
      const source = await this.open(kind);
      if (run !== this.opened) {
        source.close();   // another one was chosen meanwhile, or the page was left
        return;
      }
      this.source = source;
      this.expressions.set(source.expressions);
      if (kind === 'camera') {
        // Their names are only told once the camera may be used.
        const devices = await navigator.mediaDevices.enumerateDevices();
        this.cameras.set(devices.filter(d => d.kind === 'videoinput' && d.deviceId));
      }
    } catch (e) {
      if (run === this.opened) {
        this.sourceProblem.set(e instanceof SourceError ? e : new SourceError('This could not be started.'));
      }
    } finally {
      if (run === this.opened) {
        this.opening.set(false);
      }
    }
  }

  private open(kind: SourceKind): Promise<LiveSource> {
    switch (kind) {
      case 'camera': return this.sources.camera(this.cameraId());
      case 'avatar2d': return this.sources.avatar2d(this.backdrop);
      case 'avatar3d': return this.sources.avatar3d(
        this.holder().nativeElement, this.backdrop(), task => { this.ticker?.next(task); });
    }
  }

  useCamera(id: string): void {
    this.cameraId.set(id);
    void this.choose('camera');
  }

  paint(colour: string): void {
    this.backdrop.set(colour);
    if (this.kind() === 'avatar3d') {
      void this.choose('avatar3d');   // the 3D view is told its colour when it opens
    }
  }

  wear(id: string): void {
    this.expression.update(worn => (worn === id ? '' : id));
    void this.source?.wear(this.expression());
  }

  async startMic(): Promise<void> {
    this.micProblem.set('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true }, video: false });
      if (this.left || this.micStream) {
        stream.getTracks().forEach(t => t.stop());   // too late, or asked for twice
        return;
      }
      const { ctx, out } = this.soundOut();
      ctx.createMediaStreamSource(stream).connect(out);
      this.micStream = stream;
      const drive = await this.mic.start({
        stream: async () => stream,
        context: () => new AudioContext(),
        // Animation frames stop in a background tab, and the mouth with them.
        schedule: task => { this.ticker?.next(task); return 0; },
        cancel: () => undefined,
      });
      if (this.left) {
        drive.stop();
        return;
      }
      this.drive.set(drive);
      this.micOn.set(true);
    } catch (e) {
      this.micProblem.set(deviceProblem(e, 'microphone'));
    }
  }

  /** Off means silent for the viewers too. */
  toggleMic(): void {
    if (!this.micStream) {
      void this.startMic();
      return;
    }
    this.micOn.update(on => !on);
    this.micStream.getAudioTracks().forEach(t => { t.enabled = this.micOn(); });
  }

  private stopMic(): void {
    this.drive()?.stop();
    this.micStream?.getTracks().forEach(t => t.stop());
    this.micStream = null;
  }

  /** The stream always has a sound track, silent without a microphone, so one can be added later. */
  private soundOut(): { ctx: AudioContext; out: MediaStreamAudioDestinationNode } {
    if (!this.sound) {
      const ctx = new AudioContext();
      this.sound = { ctx, out: ctx.createMediaStreamDestination() };
    }
    void this.sound.ctx.resume().catch(() => undefined);
    return this.sound;
  }

  async goLive(): Promise<void> {
    this.startProblem.set('');
    try {
      await this.saveTitle();
    } catch (e) {
      this.startProblem.set(e instanceof OwncastApiError && e.isForbidden
        ? 'Your account may not stream on this mesh.' : 'The title could not be saved. Try again.');
      return;
    }
    const picture = this.picture().nativeElement.captureStream(FRAMES_PER_SECOND);
    const recorded = new MediaStream([...picture.getVideoTracks(), ...this.soundOut().out.stream.getAudioTracks()]);
    try {
      await this.broadcast.start(recorded);
    } catch (e) {
      this.startProblem.set((e as Error).message);
    }
  }

  private async saveTitle(): Promise<void> {
    const title = this.title().trim() || 'Live';
    if (this.stream?.title !== title) {
      this.stream = await this.owncast.upsertMyStream({ title, description: this.stream?.description ?? '' });
    }
  }

  clock(): string {
    const s = this.seconds();
    const two = (n: number) => String(n).padStart(2, '0');
    return `${s >= 3600 ? `${Math.floor(s / 3600)}:` : ''}${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
  }

  private drawFrame(): void {
    const since = this.broadcast.since();
    this.seconds.set(since ? Math.floor((Date.now() - since) / 1000) : 0);
    const ctx = this.picture().nativeElement.getContext('2d');
    if (!ctx) {
      return;
    }
    if (this.source) {
      this.source.draw(ctx, performance.now(), this.loudness());
    } else {
      ctx.fillStyle = this.backdrop();
      ctx.fillRect(0, 0, PICTURE.width, PICTURE.height);
    }
  }
}
