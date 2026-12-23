import { aiDifficultyLabel, t } from '../i18n';
import {
  type DuoAction, type DuoRequest, type DuoRoom, guestPlayer, HOST_PLAYER, nextSeq, type SetupCat,
} from '../phoneView/duoProtocol';
import type { CatBreed } from '../types';
import { runPhoneBoot } from './phoneBoot';
import { type PadPage, PhoneGame, type Pick, savedBreed } from './phoneGame';

/**
 * The second phone of a two-phone match. The friend's phone runs everything; this one shows the same
 * screens from the room state it sends, and asks it to pause, go on or change cats.
 */
export class GuestGame extends PhoneGame {
  private room: DuoRoom | null = null;
  private seq = 0;
  private pictureOn = false;
  /** The map that is on screen, and the one the friend's phone knows about. */
  private shownMap: string | null = null;
  private readyFor: string | null = null;

  constructor(
    page: PadPage,
    private readonly send: (msg: DuoRequest) => void,
    private readonly coverView: (covered: boolean) => void
  ) {
    super(page);
    const wait = this.textButton('pm-go', () => t('duo.friendStarts'), () => {});
    wait.disabled = true;
    this.selectTools.append(
      this.text('p', 'pm-plan', () => {
        const { room } = this;
        if (!room) return '';
        const own = this.ownTeam();
        const mine = room.cats.filter((c) => c.team === own).length;
        return [
          `${mine}v${room.cats.length - mine}`,
          t(room.cats[HOST_PLAYER].team === own ? 'duo.together' : 'duo.versus'),
          ...(room.cats.some((c) => c.by === 'ai') ? [`AI ${aiDifficultyLabel(room.difficulty)}`] : []),
        ].join(' · ');
      })
    );
    this.selectFoot.append(wait);
    this.pauseActions.append(
      this.textButton('pad-mini-btn', () => t('results.changeCats'), () => this.onLeave())
    );
    this.show('select');
    void runPhoneBoot();
  }

  /** The friend's phone let us in (again): tell it our favourite cat, unless a match is on. */
  public onJoined(): void {
    this.ask({ act: 'pick', breed: savedBreed() });
  }

  public onRoom(room: DuoRoom): void {
    if (this.room && room.seq <= this.room.seq) return;
    this.room = room;
    if (!room.playing) {
      if (this.started || this.screen !== 'select') this.endMatch('select');
      else this.refresh();
      return;
    }
    if (room.waiting) this.readyFor = null; // tell it (again)
    this.setCard(room.card, room.result);
    this.sync();
  }

  public onShown(shown: boolean): void {
    this.pictureOn = shown;
    if (!shown) this.shownMap = this.readyFor = null;
    this.sync();
  }

  public onLoading(progress: number | null, map: string): void {
    this.shownMap = progress === null ? map : null;
    this.sync();
    if (progress !== null) this.showProgress(progress);
  }

  /** The match shows once the round's map is ready on both phones. */
  private sync(): void {
    const { room } = this;
    if (!room?.playing) return;
    const loaded = this.pictureOn && this.shownMap === room.map;
    if (loaded && this.readyFor !== room.map) {
      this.readyFor = room.map;
      this.ask({ act: 'ready', map: room.map! });
    }
    this.setWaiting(!loaded || room.waiting);
    if (loaded && room.waiting) this.showProgress(1, this.started ? t('duo.waitingLoad') : undefined);
    if (this.started) return;
    if (!this.waiting) this.showMatch();
    else if (this.screen !== 'vs') this.show('vs');
  }

  private ask(action: DuoAction): void {
    this.seq = nextSeq(this.seq);
    this.send({ type: 'duo', seq: this.seq, ...action });
  }

  protected ownPick(): Pick {
    const { room } = this;
    const id = room ? guestPlayer(room) : -1;
    return id < 0 ? { id: 1, breed: savedBreed() } : { id, breed: room!.cats[id].breed };
  }

  protected friendPick(): Pick | null {
    return this.room && { id: HOST_PLAYER, breed: this.room.cats[HOST_PLAYER].breed };
  }

  protected cats(): readonly SetupCat[] {
    return this.room?.cats ?? [];
  }

  protected map(): string {
    return this.room?.map ?? '';
  }

  protected coverPicture(covered: boolean): void {
    this.coverView(covered);
  }

  protected onPick(breed: CatBreed): void {
    this.saveBreed(breed);
    this.ask({ act: 'pick', breed });
  }

  protected onPause(): void {
    this.ask({ act: 'pause' });
  }

  protected onResume(): void {
    this.ask({ act: 'resume' });
  }

  protected onRematch(): void {
    this.ask({ act: 'rematch' });
  }

  protected onLeave(): void {
    this.ask({ act: 'leave' });
  }
}
