import { Injectable } from '@angular/core';

export type SourceKind = 'camera' | 'avatar2d' | 'avatar3d';

export const PICTURE = { width: 1280, height: 720 } as const;

/** What is drawn into the stream. */
export interface LiveSource {
  readonly expressions: readonly { id: string; label: string }[];
  wear(expression: string): Promise<void>;
  /** Draw this moment; `openness` (0..1) is how loudly the streamer talks. */
  draw(ctx: CanvasRenderingContext2D, now: number, openness: number): void;
  close(): void;
}

/** A reason to show to the streamer, and where they can do something about it. */
export class SourceError extends Error {
  constructor(message: string, readonly link: { href: string; label: string } | null = null) {
    super(message);
  }
}

/** The faces that a 3D character can make (the character forge's own ten). */
const FACES_3D = ['neutral', 'happy', 'sad', 'angry', 'surprised', 'embarrassed', 'thinking', 'wink', 'sleepy', 'smug'];
const ROOM = '/_remotes/wasm-fragment/shadows-of-the-net/index.html';
const ROOM_LOAD_MS = 60_000;
const ME = 'me';

interface TalkingFigure {
  expressions: readonly { id: string; label: string }[];
  wear(expression: string): Promise<void>;
  draw(ctx: CanvasRenderingContext2D, now: number, openness: number, x: number, y: number, side: number): void;
}

/** Opens the three things that can be streamed. */
@Injectable({ providedIn: 'root' })
export class LiveSourcesService {
  async camera(deviceId: string): Promise<LiveSource> {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        width: { ideal: PICTURE.width }, height: { ideal: PICTURE.height }, frameRate: { ideal: 30 },
        ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
      },
    }).catch(e => { throw new SourceError(deviceProblem(e, 'camera')); });
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    await video.play().catch(() => undefined);
    return {
      expressions: [],
      wear: async () => undefined,
      draw: ctx => {
        if (video.videoWidth) {
          cover(ctx, video, video.videoWidth, video.videoHeight);
        }
      },
      close: () => {
        stream.getTracks().forEach(t => t.stop());
        video.srcObject = null;
      },
    };
  }

  async avatar2d(backdrop: () => string): Promise<LiveSource> {
    let figure: TalkingFigure | null;
    try {
      const url = new URL('/character-studio/talking-figure.js', location.origin).href;
      const studio = await this.load(url);
      figure = await studio.loadTalkingFigure({ size: PICTURE.height });
    } catch {
      throw new SourceError('Your 2D character could not be loaded. Try again in a moment.');
    }
    if (!figure) {
      throw new SourceError('You have not made a 2D character yet.',
        { href: '/character-studio', label: 'Make one in Character Studio' });
    }
    const drawn = figure;
    return {
      expressions: drawn.expressions,
      wear: id => drawn.wear(id),
      draw: (ctx, now, openness) => {
        ctx.fillStyle = backdrop();
        ctx.fillRect(0, 0, PICTURE.width, PICTURE.height);
        const side = PICTURE.height * 0.96;
        drawn.draw(ctx, now, openness, (PICTURE.width - side) / 2, PICTURE.height - side, side);
      },
      close: () => undefined,
    };
  }

  /** The studio's figure is a script of its own (see that repo's src/talking-figure). */
  load(url: string): Promise<{ loadTalkingFigure(o: { size: number }): Promise<TalkingFigure | null> }> {
    return import(/* @vite-ignore */ url);
  }

  /**
   * The 3D character is shown by the 3D room in its portrait view, in a frame that
   * `holder` keeps out of sight; every picture it draws is copied into the stream.
   */
  async avatar3d(holder: HTMLElement, backdrop: string, later: (task: () => void) => void): Promise<LiveSource> {
    const definition = await this.my3dCharacter();
    const frame = document.createElement('iframe');
    frame.title = 'Your 3D character';
    frame.tabIndex = -1;
    frame.width = String(PICTURE.width);
    frame.height = String(PICTURE.height);
    frame.referrerPolicy = 'no-referrer';
    const query = new URLSearchParams({
      mode: 'matrix', view: 'portrait', bg: backdrop.replace('#', ''), origin: location.origin });
    frame.src = `${ROOM}?${query}`;
    const say = (t: string, ...args: unknown[]) =>
      frame.contentWindow?.postMessage({ v: 1, t, args }, location.origin);

    const picture = document.createElement('canvas');
    picture.width = PICTURE.width;
    picture.height = PICTURE.height;
    try {
      await this.roomReady(frame, holder, later, picture);
    } catch (e) {
      frame.remove();
      throw e;
    }
    say('avatar', ME, JSON.stringify(definition));
    let told = 0;
    return {
      expressions: FACES_3D.map(id => ({ id, label: id[0].toUpperCase() + id.slice(1) })),
      wear: async id => say('expression', ME, id || 'neutral'),
      draw: (ctx, _now, openness) => {
        if (Math.abs(openness - told) > 0.02 || (openness === 0 && told !== 0)) {
          told = openness;
          say('openness', ME, openness);
        }
        ctx.drawImage(picture, 0, 0, PICTURE.width, PICTURE.height);
      },
      close: () => frame.remove(),
    };
  }

  private async my3dCharacter(): Promise<unknown> {
    const res = await fetch('/bff/character-forge/characters/active', { credentials: 'include' }).catch(() => null);
    if (res?.status === 404) {
      throw new SourceError('You have not made a 3D character yet, or none is chosen.',
        { href: '/character-forge', label: 'Make one in Character Forge' });
    }
    const body = res?.ok ? await res.json() as { definition?: unknown } : null;
    if (!body?.definition) {
      throw new SourceError('Your 3D character could not be loaded. Try again in a moment.');
    }
    return typeof body.definition === 'string' ? JSON.parse(body.definition) : body.definition;
  }

  private roomReady(
    frame: HTMLIFrameElement, holder: HTMLElement, later: (task: () => void) => void, picture: HTMLCanvasElement,
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const done = (error?: Error) => {
        clearTimeout(timer);
        removeEventListener('message', heard);
        if (error) { reject(error); } else { resolve(); }
      };
      const heard = (e: MessageEvent) => {
        if (e.source === frame.contentWindow && e.origin === location.origin && e.data?.t === 'ready') {
          done();
        }
      };
      const timer = setTimeout(() => done(new SourceError(
        'The 3D view did not start. The games service may be off on this mesh.')), ROOM_LOAD_MS);
      addEventListener('message', heard);
      frame.addEventListener('load', () => {
        if (!frame.contentWindow || !copyEachPicture(frame.contentWindow, later, picture)) {
          done(new SourceError('The 3D view could not be opened on this mesh.'));
        }
      });
      holder.append(frame);
    });
  }
}

/**
 * Copy every picture the frame draws into `picture`, right after it is drawn (a
 * WebGL canvas is empty a moment later), and keep it drawing in a background
 * tab, where animation frames stop. False when the frame cannot be reached.
 */
export function copyEachPicture(
  win: Window, later: (task: () => void) => void, picture: HTMLCanvasElement,
): boolean {
  let native: typeof win.requestAnimationFrame;
  try {
    native = win.requestAnimationFrame.bind(win);
  } catch {
    return false;
  }
  const ctx = picture.getContext('2d')!;
  const asked = new Map<number, FrameRequestCallback>();
  let last = 0;
  const run = (id: number) => {
    const task = asked.get(id);
    if (!task) {
      return;
    }
    asked.delete(id);
    task(win.performance.now());
    const drawn = win.document.querySelector('canvas');
    if (drawn?.width) {
      cover(ctx, drawn, drawn.width, drawn.height);
    }
  };
  win.requestAnimationFrame = task => {
    const id = ++last;
    asked.set(id, task);
    if (!win.document.hidden) {
      native(() => run(id));
    }
    // In the background only this one comes; otherwise the first one wins.
    const wait = () => later(() => win.document.hidden ? run(id) : asked.has(id) && wait());
    wait();
    return id;
  };
  win.cancelAnimationFrame = id => { asked.delete(id); };
  return true;
}

/** Fill the whole picture, cutting off what does not fit. */
function cover(ctx: CanvasRenderingContext2D, from: CanvasImageSource, w: number, h: number): void {
  const k = Math.max(ctx.canvas.width / w, ctx.canvas.height / h);
  ctx.drawImage(from, (ctx.canvas.width - w * k) / 2, (ctx.canvas.height - h * k) / 2, w * k, h * k);
}

export function deviceProblem(e: unknown, device: 'camera' | 'microphone'): string {
  switch ((e as { name?: string } | null)?.name) {
    case 'NotAllowedError': return `The browser did not get permission to use your ${device}. Allow it next to the address bar and try again.`;
    case 'NotFoundError':
    case 'OverconstrainedError': return `No ${device} was found.`;
    case 'NotReadableError': return `Your ${device} is in use by another program.`;
    default: return `Your ${device} could not be started.`;
  }
}
