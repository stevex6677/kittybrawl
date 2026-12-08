import { GameEngine } from '../../engine';
import { PlayerControlFrame, PlayerId } from '../../types';

export type PracticeBotMode = 'off' | 'dummy' | 'sparring';
export type DebugLabTab = 'tune' | 'diagnostics';

export interface PracticeSandboxState {
  botMode: PracticeBotMode;
  infiniteHp: boolean;
  fastCooldowns: boolean;
}

export interface PersistedDebugLabState extends PracticeSandboxState {
  dockOpen: boolean;
  debugEnabled: boolean;
  activeTab: DebugLabTab;
  cameraWasEnabled: boolean;
  preferredDeviceId?: string;
  inspectedPlayer: PlayerId;
  openGroups: Record<string, boolean>;
}

const DEBUG_LAB_STORAGE_KEY = 'body_brawl_debug_lab_state_v1';
const LEGACY_DEBUG_LAB_STORAGE_KEY = 'dart_fu_debug_lab_state_v1';

export const DEFAULT_DEBUG_LAB_STATE: PersistedDebugLabState = {
  dockOpen: false,
  debugEnabled: false,
  activeTab: 'tune',
  cameraWasEnabled: false,
  preferredDeviceId: undefined,
  inspectedPlayer: 0,
  botMode: 'off',
  infiniteHp: false,
  fastCooldowns: false,
  openGroups: {
    walking: true,
    steering: true,
    actions: true,
    tracking: true,
  },
};

export function loadDebugLabState(): PersistedDebugLabState {
  try {
    const raw =
      localStorage.getItem(DEBUG_LAB_STORAGE_KEY) ??
      localStorage.getItem(LEGACY_DEBUG_LAB_STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_DEBUG_LAB_STATE);
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_DEBUG_LAB_STATE,
      ...parsed,
      activeTab: parsed?.activeTab === 'diagnostics' ? 'diagnostics' : 'tune',
      openGroups: {
        ...DEFAULT_DEBUG_LAB_STATE.openGroups,
        ...(parsed?.openGroups ?? {}),
      },
    };
  } catch {
    return structuredClone(DEFAULT_DEBUG_LAB_STATE);
  }
}

export function saveDebugLabState(state: PersistedDebugLabState): void {
  try {
    localStorage.setItem(DEBUG_LAB_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage errors
  }
}

/**
 * Optional solo-playtesting sandbox helpers for Debug Mode:
 * - P2 Moving Target Dummy or Sparring Bot (produces standard PlayerControlFrame for P2)
 * - Infinite HP (prevents round KO interruptions while testing gestures)
 * - Fast Cooldowns (allows rapid-fire testing of Dash, Melee, and Dart gestures)
 */
export class PracticeSandbox {
  public state: PracticeSandboxState = {
    botMode: 'off',
    infiniteHp: false,
    fastCooldowns: false,
  };

  private botPhase = 0;
  private sparringDartTimer = 1.8;
  private sparringDashTimer = 3.2;

  public buildP2BotFrame(engine: GameEngine, dt: number): PlayerControlFrame | null {
    if (this.state.botMode === 'off') return null;

    this.botPhase += dt;
    const p1 = engine.players[0];
    const p2 = engine.players[1];
    const cx = engine.arena.width * 0.5;
    const cy = engine.arena.height * 0.5;

    if (this.state.botMode === 'dummy') {
      // Smooth figure-8 / elliptical patrol around the arena center, avoiding outer walls
      const targetX = cx + Math.cos(this.botPhase * 0.75) * (engine.arena.width * 0.28);
      const targetY = cy + Math.sin(this.botPhase * 1.3) * (engine.arena.height * 0.26);
      const dx = targetX - p2.pos.x;
      const dy = targetY - p2.pos.y;
      const dist = Math.hypot(dx, dy) || 1;

      return {
        aimVector: { x: dx / dist, y: dy / dist },
        moveTaps: 0,
        gestureSpeedRatio: 0.52,
        brakeTaps: 0,
        dashPressed: false,
        meleePressed: false,
        dartPressed: false,
      };
    }

    // 'sparring' mode: strafes around P1, throws practice darts & dashes occasionally
    this.sparringDartTimer -= dt;
    this.sparringDashTimer -= dt;

    const toP1X = p1.pos.x - p2.pos.x;
    const toP1Y = p1.pos.y - p2.pos.y;
    const distToP1 = Math.hypot(toP1X, toP1Y) || 1;
    const nx = toP1X / distToP1;
    const ny = toP1Y / distToP1;

    // Blend radial distance control (ideal ~280px) with tangential strafe + wall pull toward center
    const radialWeight = distToP1 > 330 ? 0.65 : distToP1 < 180 ? -0.75 : 0.05;
    const strafeDir = Math.sin(this.botPhase * 0.9) >= 0 ? 1 : -1;
    const tx = -ny * strafeDir;
    const ty = nx * strafeDir;
    const centerPullX = ((cx - p2.pos.x) / engine.arena.width) * 0.9;
    const centerPullY = ((cy - p2.pos.y) / engine.arena.height) * 0.9;

    let aimX = nx * radialWeight + tx * 0.75 + centerPullX;
    let aimY = ny * radialWeight + ty * 0.75 + centerPullY;
    let dartPressed = false;
    let meleePressed = false;
    let dashPressed = false;

    // Briefly face P1 directly when throwing a practice dart or meleeing
    if (distToP1 < engine.config.meleeRange * 0.95 && p2.meleeCooldownTimer <= 0) {
      aimX = nx;
      aimY = ny;
      meleePressed = true;
    } else if (this.sparringDartTimer <= 0 && distToP1 < engine.config.dartRange * 0.92) {
      this.sparringDartTimer = 2.1;
      aimX = nx;
      aimY = ny;
      dartPressed = true;
    }

    if (engine.config.dashEnabled && this.sparringDashTimer <= 0 && distToP1 < 170) {
      this.sparringDashTimer = 3.5;
      dashPressed = true;
    }

    const mag = Math.hypot(aimX, aimY) || 1;
    return {
      aimVector: { x: aimX / mag, y: aimY / mag },
      moveTaps: 0,
      gestureSpeedRatio: 0.58,
      brakeTaps: 0,
      dashPressed,
      meleePressed,
      dartPressed,
    };
  }

  public applyPostStepOverrides(engine: GameEngine, dt: number): void {
    if (this.state.infiniteHp) {
      const maxHp = engine.config.maxHp;
      for (const p of engine.players) {
        if (p.hp <= 0) {
          p.hp = maxHp;
        } else if (p.hp < maxHp) {
          // Gentle regen after hurt flash so hit feedback is still visible!
          p.hp = Math.max(12, Math.min(maxHp, p.hp + maxHp * 0.22 * dt));
        }
      }
      if (engine.winnerId !== null) {
        engine.winnerId = null;
      }
    }

    if (this.state.fastCooldowns) {
      for (const p of engine.players) {
        p.dashCooldownTimer = Math.min(p.dashCooldownTimer, 0.16);
        p.meleeCooldownTimer = Math.min(p.meleeCooldownTimer, 0.14);
        p.dartCooldownTimer = Math.min(p.dartCooldownTimer, 0.14);
      }
    }
  }
}
