import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { MicOpennessService } from '../avatar-cam/mic-openness.service';
import { OwncastApiError, OwncastService } from '../owncast.service';
import { SessionService } from '../session.service';
import { BroadcastState, BroadcasterService, NO_GRANT } from './broadcaster.service';
import { GoLiveComponent } from './go-live.component';
import { LiveSource, LiveSourcesService, SourceError } from './live-sources';

describe('GoLiveComponent', () => {
  let fixture: ComponentFixture<GoLiveComponent>;
  let sources: jasmine.SpyObj<LiveSourcesService>;
  let owncast: jasmine.SpyObj<OwncastService>;
  let source: jasmine.SpyObj<LiveSource>;
  let microphones: MediaStream[];
  const audio = new AudioContext();
  const canManage = signal(false);
  const broadcast = {
    state: signal<BroadcastState>('off'), since: signal<number | null>(null), problem: signal(''),
    status: jasmine.createSpy('status'), start: jasmine.createSpy('start'), stop: jasmine.createSpy('stop'),
  };
  const el = <T extends HTMLElement>(id: string) =>
    (fixture.nativeElement as HTMLElement).querySelector<T>(`[data-testid="go-live-${id}"]`);
  const settle = async () => {
    for (let i = 0; i < 5; i++) {
      await new Promise(done => setTimeout(done, 0));
      fixture.detectChanges();
    }
  };

  beforeEach(async () => {
    canManage.set(false);
    broadcast.state.set('off');
    broadcast.problem.set('');
    broadcast.status.and.resolveTo({ available: true, live: false });
    broadcast.start.calls.reset();
    broadcast.start.and.callFake(async () => broadcast.state.set('live'));
    broadcast.stop.calls.reset();
    source = jasmine.createSpyObj<LiveSource>('LiveSource', ['wear', 'draw', 'close'],
      { expressions: [{ id: 'happy', label: 'Happy' }] });
    source.wear.and.resolveTo();
    sources = jasmine.createSpyObj<LiveSourcesService>('LiveSourcesService', ['camera', 'avatar2d', 'avatar3d']);
    sources.avatar2d.and.resolveTo(source);
    owncast = jasmine.createSpyObj<OwncastService>('OwncastService', ['getMyStream', 'upsertMyStream']);
    owncast.getMyStream.and.rejectWith(new OwncastApiError(404, 'none'));
    owncast.upsertMyStream.and.callFake(async b => ({ ...b }) as never);
    microphones = [];
    spyOn(navigator.mediaDevices, 'getUserMedia').and.callFake(async () => {
      microphones.push(audio.createMediaStreamDestination().stream);
      return microphones.at(-1)!;
    });
    await TestBed.configureTestingModule({
      imports: [GoLiveComponent],
      providers: [
        provideRouter([]),
        { provide: LiveSourcesService, useValue: sources },
        { provide: OwncastService, useValue: owncast },
        { provide: BroadcasterService, useValue: broadcast },
        { provide: SessionService, useValue: { canManage } },
        { provide: MicOpennessService, useValue: { start: async () => ({ openness: signal(0.5), stop: () => undefined }) } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(GoLiveComponent);
    fixture.detectChanges();
    await settle();
  });

  it('offers the camera and both characters, and sends nothing before one is chosen', () => {
    expect(el('camera')).toBeTruthy();
    expect(el('avatar2d')).toBeTruthy();
    expect(el('avatar3d')).toBeTruthy();
    expect(el<HTMLButtonElement>('start')!.disabled).toBeTrue();
  });

  it('goes live with a picture and a sound track, under the title', async () => {
    el('avatar2d')!.click();
    await settle();
    fixture.componentInstance.title.set('  Drawing  ');
    el('start')!.click();
    await settle();
    expect(owncast.upsertMyStream).toHaveBeenCalledOnceWith({ title: 'Drawing', description: '' });
    const sent = broadcast.start.calls.mostRecent().args[0] as MediaStream;
    expect([sent.getVideoTracks().length, sent.getAudioTracks().length]).toEqual([1, 1]);
    expect(el('badge')!.textContent).toContain('LIVE');
    el('stop')!.click();
    expect(broadcast.stop).toHaveBeenCalled();
  });

  it('draws the source, and lets it change its face', async () => {
    el('avatar2d')!.click();
    await settle();
    await new Promise(done => setTimeout(done, 120));
    expect(source.draw).toHaveBeenCalled();
    expect(source.draw.calls.mostRecent().args[2]).toBe(0.5);
    const chip = [...(fixture.nativeElement as HTMLElement).querySelectorAll('button')].find(b => b.textContent === 'Happy')!;
    chip.click();
    chip.click();
    expect(source.wear.calls.allArgs()).toEqual([['happy'], ['']]);
  });

  it('leads to the studio when there is no character yet', async () => {
    sources.avatar3d.and.rejectWith(new SourceError('None yet.', { href: '/character-forge', label: 'Make one' }));
    el('avatar3d')!.click();
    await settle();
    expect(el('source-problem')!.querySelector('a')!.getAttribute('href')).toBe('/character-forge');
    expect(el<HTMLButtonElement>('start')!.disabled).toBeTrue();
  });

  it('forgets a source that opens after another one was chosen', async () => {
    let open!: (s: LiveSource) => void;
    sources.avatar3d.and.returnValue(new Promise(done => { open = done; }));
    el('avatar3d')!.click();
    el('avatar2d')!.click();
    await settle();
    const late = jasmine.createSpyObj<LiveSource>('late', ['close', 'draw', 'wear']);
    open(late);
    await settle();
    expect(late.close).toHaveBeenCalled();
    expect(source.close).not.toHaveBeenCalled();
  });

  it('tells who is missing a grant, and shows an admin where to give one', async () => {
    broadcast.start.and.rejectWith(new Error(NO_GRANT));
    el('avatar2d')!.click();
    await settle();
    el('start')!.click();
    await settle();
    expect(el('problem')!.textContent).toContain('broadcast grant');
    expect(el('problem')!.querySelector('a')).toBeNull();
    canManage.set(true);
    fixture.detectChanges();
    expect(el('problem')!.querySelector('a')!.getAttribute('href')).toBe('/owncast/grants');
  });

  it('ends the stream and closes the source when the page is left', async () => {
    el('avatar2d')!.click();
    await settle();
    fixture.destroy();
    expect(broadcast.stop).toHaveBeenCalled();
    expect(source.close).toHaveBeenCalled();
    expect(microphones[0].getAudioTracks()[0].readyState).toBe('ended');
  });

  it('does not leave the microphone on when the page is left while it was opening', async () => {
    el('avatar2d')!.click();
    fixture.destroy();
    await new Promise(done => setTimeout(done, 20));
    expect(microphones.length).toBe(1);
    expect(microphones[0].getAudioTracks()[0].readyState).toBe('ended');
  });
});
