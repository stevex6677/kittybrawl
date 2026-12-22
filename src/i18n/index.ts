import { SKILL_NAMES } from '../core/skills';
import { readStorage, writeStorage } from '../storage';
import { AI_DIFFICULTY_LABELS, AiDifficulty, ArenaSize, CatSkillKind, TeamId } from '../types';
import {
  AI_DIFFICULTY_ZH,
  ARENA_NAMES_ZH,
  CONTROLLER_TIP_EN,
  CONTROLLER_TIP_ZH,
  EN,
  I18nKey,
  SIZE_LABELS_ZH,
  SKILL_NAMES_ZH,
  TEAM_NAMES_ZH,
  TIPS_EN,
  TIPS_ZH,
  ZH,
} from './translations';

export type Locale = 'en' | 'zh';
export type { I18nKey };

const LANG_STORAGE_KEY = 'kitty_brawl_lang_v1';
const GEO_SESSION_KEY = 'kitty_brawl_geo_lang_v1';

const CHINESE_COUNTRIES = new Set(['CN', 'HK', 'TW', 'MO']);
const CHINESE_TIMEZONES = new Set([
  'Asia/Shanghai',
  'Asia/Chongqing',
  'Asia/Harbin',
  'Asia/Urumqi',
  'Asia/Kashgar',
  'Asia/Hong_Kong',
  'Asia/Taipei',
  'Asia/Macau',
  'Asia/Chungking',
  'Asia/Macao',
]);

let currentLocale: Locale = 'en';
let initialized = false;
let userLocked = false;
let ipProbeStarted = false;
const listeners = new Set<(locale: Locale) => void>();

function parseLocale(raw: string | null | undefined): Locale | null {
  if (!raw) return null;
  const norm = raw.trim().toLowerCase();
  if (norm === 'zh' || norm.startsWith('zh-') || norm.startsWith('zh_')) return 'zh';
  if (norm === 'en' || norm.startsWith('en-') || norm.startsWith('en_')) return 'en';
  return null;
}

function readUrlLocale(): Locale | null {
  if (typeof window === 'undefined') return null;
  try {
    return parseLocale(new URLSearchParams(window.location.search).get('lang'));
  } catch {
    return null;
  }
}

function detectSyncChineseSignals(): boolean {
  if (typeof navigator !== 'undefined') {
    const langs =
      Array.isArray(navigator.languages) && navigator.languages.length > 0
        ? navigator.languages
        : navigator.language
          ? [navigator.language]
          : [];
    if (langs.some((l) => /^zh\b/i.test(l))) return true;
  }
  try {
    const resolved = Intl.DateTimeFormat().resolvedOptions();
    if (resolved.locale && /^zh\b/i.test(resolved.locale)) return true;
    if (resolved.timeZone && CHINESE_TIMEZONES.has(resolved.timeZone)) return true;
  } catch {
    // Ignore environments without full Intl support
  }
  return false;
}

function readSessionGeo(): Locale | null {
  try {
    return parseLocale(window.sessionStorage.getItem(GEO_SESSION_KEY));
  } catch {
    return null;
  }
}

function writeSessionGeo(locale: Locale): void {
  try {
    window.sessionStorage.setItem(GEO_SESSION_KEY, locale);
  } catch {
    // Ignore private mode restrictions
  }
}

async function fetchWithTimeout(url: string, timeoutMs: number): Promise<Response> {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: ctrl.signal, cache: 'no-store' });
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Queries Cloudflare's same-origin `/cdn-cgi/trace` first (instant on Cloudflare Pages,
 * zero CORS, works reliably in mainland China), falling back to a lightweight IP geo endpoint.
 */
async function probeCountryCodeByIp(): Promise<string | null> {
  // 1. Cloudflare edge trace (available automatically on Cloudflare-proxied deployments)
  try {
    const res = await fetchWithTimeout('/cdn-cgi/trace', 1800);
    if (res.ok) {
      const text = await res.text();
      const match = /^loc=([A-Z]{2})$/m.exec(text);
      if (match) return match[1];
    }
  } catch {
    // Not behind Cloudflare or offline
  }

  // 2. Fallback lightweight IP-to-country endpoint
  try {
    const res = await fetchWithTimeout('https://api.country.is/', 2500);
    if (res.ok) {
      const data = (await res.json()) as { country?: unknown };
      if (typeof data.country === 'string' && data.country.length === 2) {
        return data.country.toUpperCase();
      }
    }
  } catch {
    // Offline or blocked; silently keep English default
  }
  return null;
}

function startIpGeoDetection(): void {
  if (ipProbeStarted || userLocked || currentLocale === 'zh' || typeof window === 'undefined') return;
  ipProbeStarted = true;

  const cached = readSessionGeo();
  if (cached) {
    if (cached === 'zh' && !userLocked) applyLocale('zh', false);
    return;
  }

  void probeCountryCodeByIp().then((cc) => {
    if (!cc) return;
    const detected: Locale = CHINESE_COUNTRIES.has(cc) ? 'zh' : 'en';
    writeSessionGeo(detected);
    if (detected === 'zh' && !userLocked && currentLocale !== 'zh') {
      applyLocale('zh', false);
    }
  });
}

function syncDocumentLang(): void {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = currentLocale === 'zh' ? 'zh-CN' : 'en';
}

function applyLocale(next: Locale, persist: boolean): void {
  if (persist) {
    userLocked = true;
    writeStorage(LANG_STORAGE_KEY, next);
  }
  const changed = next !== currentLocale;
  currentLocale = next;
  syncDocumentLang();
  if (changed) {
    for (const fn of listeners) fn(currentLocale);
  }
}

/**
 * Initializes locale detection once at boot:
 *   1. URL `?lang=zh|en`
 *   2. Explicit saved user preference (`localStorage`)
 *   3. Synchronous browser language / locale / Chinese timezone signals
 *   4. Default `'en'`, upgraded automatically via background IP geolocation if in CN/HK/TW/MO
 */
export function initI18n(): Locale {
  if (initialized) return currentLocale;
  initialized = true;

  const fromUrl = readUrlLocale();
  if (fromUrl) {
    userLocked = true;
    currentLocale = fromUrl;
    syncDocumentLang();
    return currentLocale;
  }

  const saved = parseLocale(readStorage(LANG_STORAGE_KEY));
  if (saved) {
    userLocked = true;
    currentLocale = saved;
    syncDocumentLang();
    return currentLocale;
  }

  if (detectSyncChineseSignals()) {
    currentLocale = 'zh';
    syncDocumentLang();
    return currentLocale;
  }

  currentLocale = 'en';
  syncDocumentLang();
  startIpGeoDetection();
  return currentLocale;
}

export function getLocale(): Locale {
  if (!initialized) initI18n();
  return currentLocale;
}

export function isZh(): boolean {
  return getLocale() === 'zh';
}

export function setLocale(locale: Locale, persist = true): void {
  if (!initialized) initI18n();
  applyLocale(locale, persist);
}

export function toggleLocale(): void {
  setLocale(isZh() ? 'en' : 'zh', true);
}

export function onLocaleChange(listener: (locale: Locale) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function t(key: I18nKey, vars?: Record<string, string | number>): string {
  const dict = isZh() ? ZH : EN;
  let text: string = dict[key] ?? EN[key];
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      text = text.replaceAll(`{${k}}`, String(v));
    }
  }
  return text;
}

export function arenaName(arenaId: string, fallback: string): string {
  return isZh() ? (ARENA_NAMES_ZH[arenaId] ?? fallback) : fallback;
}

export function skillName(kind: CatSkillKind): string {
  return isZh() ? (SKILL_NAMES_ZH[kind] ?? SKILL_NAMES[kind]) : SKILL_NAMES[kind];
}

export function aiDifficultyLabel(diff: AiDifficulty): string {
  return isZh() ? AI_DIFFICULTY_ZH[diff] : AI_DIFFICULTY_LABELS[diff];
}

export function teamName(team: TeamId): string {
  return isZh() ? TEAM_NAMES_ZH[team] : team === 0 ? 'Red' : 'Blue';
}

export function arenaSizeLabel(size: ArenaSize): string {
  return isZh() ? SIZE_LABELS_ZH[size] : size === 'small' ? 'Small' : 'Large';
}

export function controllerTip(): string {
  return isZh() ? CONTROLLER_TIP_ZH : CONTROLLER_TIP_EN;
}

export function bootTips(): readonly string[] {
  return isZh() ? TIPS_ZH : TIPS_EN;
}

const GLOBE_ICON =
  '<svg class="lang-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<circle cx="12" cy="12" r="9"/>' +
  '<path d="M3 12h18"/>' +
  '<path d="M12 3a13.5 13.5 0 0 1 0 18"/>' +
  '<path d="M12 3a13.5 13.5 0 0 0 0 18"/>' +
  '</svg>';

export interface LanguageSwitchOptions {
  /** Stop pointerdown bubbling (e.g. Title screen "click anywhere to start"). */
  stopPointerDown?: boolean;
  /** Optional `data-nav-id` when placed inside a MenuNavigator screen. */
  navId?: string;
  /** Extra CSS classes. */
  className?: string;
}

/**
 * Prominent segmented language switcher pill (`🌐 EN | 中文`) that stays synced
 * with global locale state across every screen.
 */
export function createLanguageSwitch(opts: LanguageSwitchOptions = {}): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `fe-lang-btn${opts.className ? ` ${opts.className}` : ''}`;
  if (opts.navId) btn.dataset.navId = opts.navId;
  else btn.dataset.navSkip = '';

  const sync = (locale: Locale) => {
    btn.innerHTML =
      `${GLOBE_ICON}` +
      `<span class="lang-opt${locale === 'en' ? ' active' : ''}">EN</span>` +
      `<span class="lang-sep" aria-hidden="true">/</span>` +
      `<span class="lang-opt${locale === 'zh' ? ' active' : ''}">中文</span>`;
    btn.setAttribute('aria-label', locale === 'zh' ? '切换语言：当前中文（点击切换英文）' : 'Switch language: English (click for Chinese)');
    btn.title = locale === 'zh' ? '切换为 English' : 'Switch to 简体中文';
  };

  if (opts.stopPointerDown) {
    btn.addEventListener('pointerdown', (e) => e.stopPropagation());
  }
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    btn.blur();
    toggleLocale();
  });

  sync(getLocale());
  onLocaleChange(sync);
  return btn;
}
