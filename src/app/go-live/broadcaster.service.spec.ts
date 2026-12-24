import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { OwncastLiveService } from '../api/services/owncast-live.service';
import { BroadcasterService, NO_GRANT } from './broadcaster.service';

class FakeRecorder {
  state = 'inactive';
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onerror: (() => void) | null = null;
  onstop: (() => void) | null = null;
  start(): void { this.state = 'recording'; }
  piece(text: string): void { this.ondataavailable?.({ data: new Blob([text], { type: 'video/webm' }) }); }
  stop(): void {
    this.state = 'inactive';
    this.piece('last');
    this.onstop?.();
  }
}

describe('BroadcasterService', () => {
  let api: jasmine.SpyObj<OwncastLiveService>;
  let recorder: FakeRecorder;
  let service: BroadcasterService;
  const numbers = () => api.sendLivePiece.calls.allArgs().map(([p]) => p.number);
  const settle = () => new Promise(done => setTimeout(done, 20));
  const refusal = (status: number, error: unknown = null) => new HttpErrorResponse({ status, error });

  beforeEach(() => {
    api = jasmine.createSpyObj<OwncastLiveService>('OwncastLiveService',
      ['getLiveStatus', 'startLive', 'sendLivePiece', 'stopLive']);
    api.startLive.and.resolveTo({ id: 'b1', mine: true, live: true });
    api.sendLivePiece.and.resolveTo(undefined);
    api.stopLive.and.resolveTo(undefined);
    TestBed.configureTestingModule({ providers: [{ provide: OwncastLiveService, useValue: api }] });
    service = TestBed.inject(BroadcasterService);
    recorder = new FakeRecorder();
    service.newRecorder = () => recorder as unknown as MediaRecorder;
    service.pause = () => Promise.resolve();
  });

  it('sends the pieces in order, the last one too, and then goes off air', async () => {
    await service.start(new MediaStream());
    expect(service.state()).toBe('live');
    recorder.piece('a');
    recorder.piece('b');
    await service.stop();
    expect(numbers()).toEqual([0, 1, 2]);
    expect(api.sendLivePiece.calls.mostRecent().args[0].body.type).toBe('application/octet-stream');
    expect(api.stopLive).toHaveBeenCalledOnceWith({ id: 'b1' });
    expect(service.state()).toBe('off');
    expect(service.problem()).toBe('');
  });

  it('sends a piece again when the connection drops for a moment', async () => {
    await service.start(new MediaStream());
    api.sendLivePiece.and.returnValues(Promise.reject(refusal(0)), Promise.resolve());
    recorder.piece('a');
    await settle();
    expect(numbers()).toEqual([0, 0]);
    expect(service.state()).toBe('live');
  });

  it('stops and says why when an admin ends the grant', async () => {
    await service.start(new MediaStream());
    api.sendLivePiece.and.rejectWith(refusal(403));
    recorder.piece('a');
    await settle();
    expect(service.state()).toBe('off');
    expect(service.problem()).toBe(NO_GRANT);
    expect(recorder.state).toBe('inactive');
    expect(numbers()).withContext('nothing more is sent').toEqual([0]);
  });

  it('gives up when the connection cannot carry the stream', async () => {
    await service.start(new MediaStream());
    api.sendLivePiece.and.returnValue(new Promise(() => undefined));
    for (let i = 0; i < 20; i++) {
      recorder.piece('a');
    }
    await settle();
    expect(service.problem()).toContain('too slow');
    expect(service.state()).toBe('off');
  });

  it('passes on what the mesh says when it cannot start, also as text', async () => {
    api.startLive.and.rejectWith(refusal(409, '{"error":"Somebody else is live right now."}'));
    await expectAsync(service.start(new MediaStream())).toBeRejectedWithError('Somebody else is live right now.');
    expect(service.state()).toBe('off');
  });
});
