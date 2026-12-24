import { copyEachPicture, deviceProblem } from './live-sources';

describe('copyEachPicture', () => {
  /** A window whose animation frames only run when told to. */
  function fakeWindow() {
    const drawn = document.createElement('canvas');
    drawn.width = 64;
    drawn.height = 36;
    const frames: FrameRequestCallback[] = [];
    const doc = { hidden: false, querySelector: () => drawn };
    const win = {
      document: doc, performance, frames,
      requestAnimationFrame: (f: FrameRequestCallback) => frames.push(f),
      cancelAnimationFrame: () => undefined,
    };
    return { win: win as unknown as Window, doc, frames, ctx: drawn.getContext('2d')! };
  }
  const beats: (() => void)[] = [];
  const later = (task: () => void) => { beats.push(task); };
  const beat = () => beats.splice(0).forEach(task => task());
  const picture = document.createElement('canvas');
  picture.width = 128;
  picture.height = 72;
  const seen = () => [...picture.getContext('2d', { willReadFrequently: true })!.getImageData(64, 36, 1, 1).data];

  beforeEach(() => { beats.length = 0; });

  it('copies what was drawn, right after it was drawn', () => {
    const { win, frames, ctx } = fakeWindow();
    expect(copyEachPicture(win, later, picture)).toBeTrue();
    win.requestAnimationFrame(() => { ctx.fillStyle = '#ff0000'; ctx.fillRect(0, 0, 64, 36); });
    frames.shift()!(0);
    expect(seen()).toEqual([255, 0, 0, 255]);
  });

  it('keeps the picture moving when the tab goes to the background, each frame once', () => {
    const { win, doc, frames } = fakeWindow();
    copyEachPicture(win, later, picture);
    let ran = 0;
    win.requestAnimationFrame(() => ran++);
    beat();
    expect(ran).withContext('in front, the browser decides when').toBe(0);
    doc.hidden = true;
    beat();
    expect(ran).toBe(1);
    frames.shift()!(0);
    beat();
    expect(ran).withContext('the browser\'s own frame comes late').toBe(1);
  });

  it('says so when the frame is not ours to look into', () => {
    const closed = { get requestAnimationFrame(): never { throw new DOMException('cross-origin', 'SecurityError'); } };
    expect(copyEachPicture(closed as unknown as Window, later, picture)).toBeFalse();
  });
});

describe('deviceProblem', () => {
  it('names the device and what to do', () => {
    expect(deviceProblem({ name: 'NotAllowedError' }, 'camera')).toContain('Allow it next to the address bar');
    expect(deviceProblem({ name: 'NotFoundError' }, 'microphone')).toBe('No microphone was found.');
    expect(deviceProblem(null, 'camera')).toBe('Your camera could not be started.');
  });
});
