import { ACHIEVEMENTS, ARTIFACTS, AXE_TIERS, BIOME_MAPS, MUTATIONS, SKILL_NODES, TOTEM_BLESSINGS, UNIT_INFO } from '../data.js';
import { BAL } from '../balance.js';
import { isMonumentPixel } from '../mapGen.js';
import { exportSaveCode, importSaveCode } from '../storage.js';
import { fmt, fmtTime, L, t } from '../i18n.js';
import type { MetaProgress, PermanentUnitType } from '../types.js';
import type { World, ToastKind } from '../sim/world.js';
import type { Renderer } from '../render/renderer.js';
import type { SoundEngine } from '../audio.js';

export type ModalKind =
  | 'forge'
  | 'skills'
  | 'altar'
  | 'achievements'
  | 'artifacts'
  | 'gallery'
  | 'settings'
  | 'guide'
  | 'mapSelect'
  | 'victory'
  | 'clear100'
  | null;

export interface UiOptions {
  world: World;
  renderer: Renderer;
  meta: MetaProgress;
  sound: SoundEngine;
  hasSave: () => boolean;
  onContinue: () => void;
  onNewMap: (mapId: string) => void;
  onSave: () => void;
  onMetaChange: () => void;
}

const UNIT_ORDER: PermanentUnitType[] = ['peon', 'grunt', 'wagon', 'shaman', 'shredder'];
const CATEGORY_COLOR: Record<string, string> = {
  general: '#f59e0b',
  peon: '#86efac',
  grunt: '#fca5a5',
  wagon: '#fcd34d',
  shaman: '#93c5fd',
  shredder: '#c4b5fd',
  active: '#f97316',
};

export class Ui {
  opts: UiOptions;
  world: World;
  renderer: Renderer;
  meta: MetaProgress;
  sound: SoundEngine;
  modal: ModalKind = null;
  menuOpen = true;
  private refs: Record<string, HTMLElement> = {};
  private hudRoot: HTMLElement;
  private modalRoot: HTMLElement;
  private toastRoot: HTMLElement;
  private app: HTMLElement;
  private minimapCtx: CanvasRenderingContext2D | null = null;
  private minimapTimer = 0;
  private bound = false;

  constructor(opts: UiOptions) {
    this.opts = opts;
    this.world = opts.world;
    this.renderer = opts.renderer;
    this.meta = opts.meta;
    this.sound = opts.sound;
    this.app = document.getElementById('app') as HTMLElement;
    this.hudRoot = document.getElementById('hud-root') as HTMLElement;
    this.modalRoot = document.getElementById('modal-root') as HTMLElement;
    this.toastRoot = document.getElementById('toast-root') as HTMLElement;
    this.bindOnce();
    this.mount();
    this.menuOpen = true;
    this.renderMenu();
  }

  private bindOnce(): void {
    if (this.bound) return;
    this.bound = true;
    this.app.addEventListener('click', (event) => {
      const target = (event.target as HTMLElement).closest<HTMLElement>('[data-action]');
      if (!target) return;
      event.preventDefault();
      this.handleAction(target.dataset.action ?? '', target.dataset.arg ?? '');
    });
    this.modalRoot.addEventListener('input', (event) => {
      const target = event.target as HTMLInputElement;
      const setting = target.dataset.setting;
      if (!setting) return;
      this.handleSetting(setting, target);
    });
    window.addEventListener('resize', () => {
      this.renderer.resize();
      this.applyUiScale();
    });
  }

  private tr(key: string): string {
    return t(this.meta.lang, key);
  }

  private loc(ru: string, en: string): string {
    return L(this.meta.lang, ru, en);
  }

  private text(name: string, value: string): void {
    const node = this.refs[name];
    if (node && node.textContent !== value) node.textContent = value;
  }

  private cacheRefs(): void {
    this.refs = {};
    this.hudRoot.querySelectorAll<HTMLElement>('[data-ref]').forEach((node) => {
      const key = node.dataset.ref;
      if (key) this.refs[key] = node;
    });
  }

  mount(): void {
    const w = this.world;
    const d = w.def;
    const mapName = this.meta.lang === 'ru' ? d.nameRu : d.nameEn;
    const unitCards = UNIT_ORDER.map((type) => {
      const info = UNIT_INFO[type];
      return `
        <button class="card unit-card" data-action="hire" data-arg="${type}" data-ref="unit-${type}">
          <span class="hotkey">${UNIT_ORDER.indexOf(type) + 1}</span>
          <span class="card-icon">${info.icon}</span>
          <span class="card-name">${this.meta.lang === 'ru' ? info.nameRu : info.nameEn}</span>
          <span class="card-cost" data-ref="cost-${type}">0</span>
          <span class="card-count" data-ref="count-${type}">0</span>
          <span class="card-reason" data-ref="reason-${type}"></span>
        </button>`;
    }).join('');
    const abilities = `
      <button class="card ability" data-action="raider" data-ref="ab-raider" title="${this.tr('hintHeart')}">
        <span class="card-icon">🐺</span><span class="hotkey">6</span>
        <span class="cool" data-ref="cd-raider"></span><span class="lock" data-ref="lock-raider">🔒</span>
        <span class="card-name">${this.loc('Следопыт', 'Raider')}</span>
      </button>
      <button class="card ability" data-action="sapper" data-ref="ab-sapper" title="${this.loc('Взорвать просеку', 'Blast a clearing')}">
        <span class="card-icon">💣</span><span class="hotkey">7</span>
        <span class="cool" data-ref="cd-sapper"></span><span class="lock" data-ref="lock-sapper">🔒</span>
        <span class="card-name">${this.loc('Подрывник', 'Sapper')}</span>
      </button>
      <button class="card ability" data-action="warcry" data-ref="ab-warcry" title="${this.tr('warCry')}">
        <span class="card-icon">📯</span><span class="hotkey">V</span>
        <span class="cool" data-ref="cd-warcry"></span><span class="lock" data-ref="lock-warcry">🔒</span>
        <span class="card-name">${this.loc('Клич', 'War Cry')}</span>
      </button>
      <button class="card ability" data-action="beacon" data-ref="ab-beacon">
        <span class="card-icon">🚩</span><span class="hotkey">B</span>
        <span class="cool" data-ref="cd-beacon"></span>
        <span class="card-name">${this.loc('Знамя', 'Banner')}</span>
      </button>
      <button class="card ability" data-action="rally" data-ref="ab-rally">
        <span class="card-icon">🥁</span><span class="hotkey">X</span>
        <span class="card-name">${this.loc('Сбор', 'Rally')}</span>
      </button>`;

    this.hudRoot.innerHTML = `
      <div class="hud-vignette"></div>
      <header class="topbar">
        <div class="brand">
          <span class="brand-mark">🪓</span>
          <div class="brand-text">
            <h1>${this.tr('gameTitle')}</h1>
            <small data-ref="brand-map">${this.tr('gameSubtitle')} · ${mapName}</small>
          </div>
        </div>
        <div class="res-row">
          <div class="res wood" title="${this.tr('wood')}"><span>🪵</span><b data-ref="res-wood">0</b></div>
          <div class="res gold" title="${this.tr('gold')}"><span>🪙</span><b data-ref="res-gold">0</b></div>
          <div class="res totem" title="${this.tr('totems')}"><span>🗿</span><b data-ref="res-totems">0</b></div>
          <div class="res horde" title="${this.tr('cap')}"><span>👥</span><b data-ref="res-horde">0/0</b></div>
          <div class="res axe" title="${this.tr('axeTier')}"><span>🪓</span><b data-ref="res-axe">—</b></div>
        </div>
        <nav class="top-actions">
          <button data-action="open" data-arg="forge" title="${this.tr('forge')}">⚒️<small>${this.loc('Кузница', 'Forge')}</small></button>
          <button data-action="open" data-arg="skills" title="${this.tr('skills')}">🌳<small>${this.loc('Навыки', 'Skills')}</small></button>
          <button data-action="open" data-arg="altar" title="${this.tr('altar')}">🗿<small>${this.loc('Алтарь', 'Altar')}</small></button>
          <button data-action="open" data-arg="achievements" title="${this.tr('achievements')}">🏆<small>${this.loc('Ачивки', 'Feats')}</small></button>
          <button data-action="open" data-arg="artifacts" title="${this.tr('artifacts')}">🏺<small>${this.loc('Артефакты', 'Relics')}</small></button>
          <button data-action="open" data-arg="gallery" title="${this.tr('gallery')}">🖼️<small>${this.loc('Галерея', 'Gallery')}</small></button>
          <button data-action="open" data-arg="guide" title="${this.tr('guide')}">📖</button>
          <button data-action="open" data-arg="settings" title="${this.tr('settings')}">⚙️</button>
          <button data-action="openMenu" title="${this.loc('Меню', 'Menu')}">☰</button>
        </nav>
      </header>

      <aside class="objective panel">
        <div class="panel-title">${this.tr('objective')}</div>
        <div class="obj-map" data-ref="obj-map">${mapName}</div>
        <div class="obj-line" data-ref="heart-line">🌫️ ${this.tr('heartSeeking')}</div>
        <div class="bar small"><i data-ref="heart-bar"></i></div>
        <div class="obj-line"><span>${this.tr('cleared')}</span><b data-ref="clear-pct">0%</b></div>
        <div class="bar"><i data-ref="clear-bar"></i></div>
        <div class="obj-line monument-line" data-ref="monument-line">🌿 ${this.tr('monumentsHidden')}</div>
        <div class="obj-hint" data-ref="obj-hint"></div>
      </aside>

      <div class="minimap-wrap panel">
        <canvas class="minimap" width="200" height="200" data-ref="minimap"></canvas>
        <div class="minimap-caption">${this.loc('Лесная карта', 'Forest map')}</div>
      </div>

      <footer class="command">
        <div class="strategy-row">
          <span class="strategy-label">${this.tr('strategy')}</span>
          <button class="chip" data-action="strategy" data-arg="frontier" data-ref="strat-frontier">${this.tr('frontier')}</button>
          <button class="chip" data-action="strategy" data-arg="camp" data-ref="strat-camp">${this.tr('strategyCamp')}</button>
          <button class="chip" data-action="strategy" data-arg="beacon" data-ref="strat-beacon">${this.tr('strategyBeacon')}</button>
          <span class="strategy-sep"></span>
          <button class="chip toggle" data-action="autoAssign" data-ref="auto-assign" title="${this.tr('autoAssign')}">🔄 ${this.tr('auto')}</button>
          <button class="chip toggle" data-action="autoHire" data-ref="auto-hire" title="${this.tr('autoHire')}">🤖 ${this.tr('hire')}</button>
          <span class="strategy-sep"></span>
          <button class="chip" data-action="focusAction" title="${this.loc('К передовой', 'Jump to the frontier')}">🎯</button>
        </div>
        <div class="cmd-row">
          <section class="cmd-block">
            <div class="cmd-title">${this.tr('unitsTitle')} <span data-ref="cap-label"></span></div>
            <div class="cards">${unitCards}</div>
          </section>
          <section class="cmd-block">
            <div class="cmd-title">${this.tr('specialsTitle')}</div>
            <div class="cards">${abilities}</div>
          </section>
          <section class="cmd-block">
            <div class="cmd-title">${this.tr('buildingsTitle')}</div>
            <div class="cards">
              <button class="card build" data-action="hut" data-ref="build-hut">
                <span class="card-icon">🛖</span><span class="hotkey">H</span>
                <span class="card-name">${this.tr('buildHut')}</span>
                <span class="card-cost" data-ref="hut-cost">0</span>
              </button>
              <button class="card build" data-action="outpost" data-ref="build-outpost">
                <span class="card-icon">🏕️</span><span class="hotkey">O</span>
                <span class="card-name">${this.tr('buildOutpost')}</span>
                <span class="card-cost" data-ref="outpost-cost">0</span>
                <span class="lock" data-ref="lock-outpost">🔒</span>
              </button>
            </div>
          </section>
        </div>
      </footer>

      <div class="hint-bar" data-ref="hintbar"></div>
      <div class="menu-overlay" data-ref="menu"></div>
    `;
    this.cacheRefs();
    const mini = this.refs['minimap'] as HTMLCanvasElement | undefined;
    this.minimapCtx = mini ? mini.getContext('2d') : null;
    this.renderMenu();
    this.applyUiScale();
    this.modalRoot.classList.toggle('open', this.modal !== null);
    if (this.modal) this.renderModal();
  }

  applyUiScale(): void {
    document.documentElement.style.setProperty('--ui-scale', String(this.meta.uiScale || 1));
  }

  // ─────────────────────────────── menu ───────────────────────────────

  showMenu(): void {
    this.menuOpen = true;
    this.renderMenu();
  }

  hideMenu(): void {
    this.menuOpen = false;
    this.renderMenu();
  }

  isPaused(): boolean {
    return this.menuOpen || this.modal !== null;
  }

  private renderMenu(): void {
    const menu = this.refs['menu'];
    if (!menu) return;
    menu.classList.toggle('open', this.menuOpen);
    if (!this.menuOpen) {
      menu.innerHTML = '';
      return;
    }
    const hasSave = this.opts.hasSave();
    const meta = this.meta;
    const stats = [
      [this.tr('totems'), meta.totems],
      [this.tr('achievementsCount'), meta.achievements.length],
      [this.tr('artifacts'), `${meta.artifacts.length}/${ARTIFACTS.length}`],
      [this.tr('totalWood'), fmt(this.meta.lang, meta.totalWoodAllTime)],
    ]
      .map(([label, value]) => `<div class="menu-stat"><span>${label}</span><b>${value}</b></div>`)
      .join('');
    menu.innerHTML = `
      <div class="menu-backdrop"></div>
      <div class="menu-card">
        <div class="menu-kicker">WARCHIEF'S TIMBER</div>
        <h1>${this.tr('gameTitle')}</h1>
        <div class="menu-sub">${this.tr('gameSubtitle')}</div>
        <p class="menu-tagline">${this.tr('tagline')}</p>
        <div class="menu-buttons">
          ${hasSave ? `<button class="big gold" data-action="continue">${this.tr('continueRun')}</button>` : ''}
          <button class="big" data-action="open" data-arg="mapSelect">${this.tr('play')}</button>
          <div class="menu-minor">
            <button data-action="open" data-arg="guide">${this.tr('guide')}</button>
            <button data-action="open" data-arg="achievements">${this.tr('achievements')}</button>
            <button data-action="open" data-arg="settings">${this.tr('settings')}</button>
          </div>
        </div>
        <div class="menu-stats">${stats}</div>
        <div class="menu-foot">${this.loc('Автосохранение в браузере · RU / EN', 'Autosaves in your browser · RU / EN')}</div>
      </div>`;
  }

  // ─────────────────────────────── modal shell ───────────────────────────────

  openModal(kind: ModalKind): void {
    if (!kind) return;
    this.modal = kind;
    if (this.toastRoot) this.toastRoot.textContent = '';
    this.modalRoot.classList.add('open');
    this.renderModal();
    this.sound.playClick();
  }

  closeModal(): void {
    this.modal = null;
    this.modalRoot.classList.remove('open');
    this.modalRoot.innerHTML = '';
  }

  private renderModal(): void {
    if (!this.modal) return;
    const body = this.modalBody(this.modal);
    this.modalRoot.innerHTML = `
      <div class="modal-backdrop" data-action="closeModal"></div>
      <div class="modal-panel panel">
        <button class="modal-x" data-action="closeModal" title="${this.tr('close')}">✕</button>
        ${body}
      </div>`;
    if (this.modal === 'gallery') this.paintGallery();
    if (this.modal === 'settings') {
      const code = this.modalRoot.querySelector<HTMLTextAreaElement>('[data-ref="save-code"]');
      if (code) code.value = '';
    }
  }

  private modalBody(kind: ModalKind): string {
    switch (kind) {
      case 'forge':
        return this.forgeHtml();
      case 'skills':
        return this.skillsHtml();
      case 'altar':
        return this.altarHtml();
      case 'achievements':
        return this.achievementsHtml();
      case 'artifacts':
        return this.artifactsHtml();
      case 'gallery':
        return this.galleryHtml();
      case 'settings':
        return this.settingsHtml();
      case 'guide':
        return this.guideHtml();
      case 'mapSelect':
        return this.mapSelectHtml();
      case 'victory':
        return this.victoryHtml();
      case 'clear100':
        return this.clearHtml();
      default:
        return '';
    }
  }

  private header(icon: string, title: string, hint: string): string {
    return `<header class="modal-head"><span class="modal-icon">${icon}</span><div><h2>${title}</h2><p>${hint}</p></div></header>`;
  }

  // ─────────────────────────────── forge ───────────────────────────────

  private forgeHtml(): string {
    const w = this.world;
    const current = w.run.axeTier;
    const next = w.nextAxe;
    const cost = next ? Math.round(next.costWood * (this.meta.mutations.includes('mut_cheap_axe') ? 0.8 : 1)) : 0;
    const rows = AXE_TIERS.map((tier) => {
      const owned = tier.tier <= current;
      const isNext = tier.tier === current + 1;
      const name = this.meta.lang === 'ru' ? tier.nameRu : tier.nameEn;
      const desc = this.meta.lang === 'ru' ? tier.descRu : tier.descEn;
      const afford = w.run.wood >= cost;
      return `
        <div class="forge-row ${owned ? 'owned' : ''} ${isNext ? 'next' : ''}">
          <div class="axe-swatch" style="--blade:${tier.bladeColor};--glow:${tier.glowColor};--handle:${tier.handleColor}">
            <span class="axe-head"></span><span class="axe-handle"></span>
          </div>
          <div class="forge-info">
            <div class="forge-name">${tier.tier}. ${name}</div>
            <div class="forge-desc">${desc}</div>
            <div class="forge-stats">+${tier.damageBonus} ${this.loc('урон', 'dmg')} · ${Math.round(tier.critChance * 100)}% ${this.loc('крит', 'crit')} · ${this.loc('пробитие', 'pierce')} ${tier.armorPen}</div>
          </div>
          <div class="forge-action">
            ${owned
              ? `<span class="badge owned">${this.tr('unlocked')}</span>`
              : isNext
                ? `<button class="buy" data-action="buyAxe" ${!afford ? 'disabled' : ''}>${this.loc('Выковать', 'Forge')}<small>${fmt(this.meta.lang, cost)} 🪵</small></button>`
                : `<span class="badge locked">${this.tr('locked')}</span>`}
          </div>
        </div>`;
    }).join('');
    return `
      ${this.header('⚒️', this.tr('forgeTitle'), this.tr('forgeHint'))}
      <div class="forge-list">${rows}</div>
      <div class="modal-foot">${this.loc('Древесина', 'Lumber')}: <b>${fmt(this.meta.lang, w.run.wood)}</b> 🪵</div>`;
  }

  // ─────────────────────────────── skills ───────────────────────────────

  private skillsHtml(): string {
    const w = this.world;
    const lines: string[] = [];
    for (const node of SKILL_NODES) {
      if (!node.requires) continue;
      for (const req of node.requires) {
        const parent = SKILL_NODES.find((n) => n.id === req);
        if (!parent) continue;
        const x1 = (parent.x / 1000) * 100;
        const y1 = (parent.y / 800) * 100;
        const x2 = (node.x / 1000) * 100;
        const y2 = (node.y / 800) * 100;
        const active = w.skill(req) > 0;
        lines.push(`<line x1="${x1}%" y1="${y1}%" x2="${x2}%" y2="${y2}%" class="${active ? 'skill-link on' : 'skill-link'}" />`);
      }
    }
    const nodes = SKILL_NODES.map((node) => {
      const level = w.skill(node.id);
      const maxed = level >= node.maxLevel;
      const reqMet = w.skillRequirementsMet(node);
      const afford = w.run.gold >= node.costGold;
      const color = CATEGORY_COLOR[node.category] ?? '#f59e0b';
      const name = this.meta.lang === 'ru' ? node.nameRu : node.nameEn;
      const desc = this.meta.lang === 'ru' ? node.descRu : node.descEn;
      const cls = [level > 0 ? 'learned' : '', maxed ? 'maxed' : '', !reqMet ? 'locked' : '', !afford && reqMet && !maxed ? 'poor' : ''].join(' ');
      return `
        <button class="skill-node ${cls}" data-action="buySkill" data-arg="${node.id}"
          style="left:${(node.x / 1000) * 100}%;top:${(node.y / 800) * 100}%;--cat:${color}"
          title="${this.loc(node.nameRu, node.nameEn)} — ${this.loc(node.descRu, node.descEn)}">
          <span class="skill-icon">${node.icon}</span>
          <span class="skill-name">${name}</span>
          <span class="skill-level">${level}/${node.maxLevel}</span>
          ${maxed ? `<span class="skill-max">${this.tr('maxed')}</span>` : `<span class="skill-cost">${node.costGold}🪙</span>`}
        </button>`;
    }).join('');

    const evoBlocks = UNIT_ORDER.filter((type) => w.isUnlocked(type))
      .map((type) => {
        const info = UNIT_INFO[type];
        const chosen = w.evolutionFor(type);
        const choices = w.evolutionChoices(type)
          .map((choice) => {
            const name = this.meta.lang === 'ru' ? choice.nameRu : choice.nameEn;
            const desc = this.meta.lang === 'ru' ? choice.descRu : choice.descEn;
            return `
              <button class="evo-card ${chosen === choice.branch ? 'chosen' : ''}" data-action="evolution" data-arg="${type}:${choice.branch}"
                ${chosen ? 'disabled' : ''}>
                <span class="evo-icon">${choice.icon}</span>
                <span class="evo-name">${name}</span>
                <span class="evo-desc">${desc}</span>
                <span class="evo-cost">${chosen === choice.branch ? '✓ ' + this.tr('purchased') : choice.costGold + ' 🪙'}</span>
              </button>`;
          })
          .join('');
        return `<div class="evo-block"><div class="evo-head">${info.icon} ${this.meta.lang === 'ru' ? info.nameRu : info.nameEn}
          ${chosen ? `<span class="evo-picked">${this.tr('purchased')}</span>` : ''}</div>
          <div class="evo-choices">${choices}</div></div>`;
      })
      .join('');

    return `
      ${this.header('🌳', this.tr('skillsTitle'), this.tr('skillsHint'))}
      <div class="skill-tree-wrap">
        <svg class="skill-links" viewBox="0 0 100 100" preserveAspectRatio="none">${lines.join('')}</svg>
        ${nodes}
      </div>
      <div class="modal-foot gold-line">${this.tr('gold')}: <b>${fmt(this.meta.lang, w.run.gold)}</b> 🪙</div>
      <h3 class="section-title">🧬 ${this.tr('evolutions')}</h3>
      <p class="section-hint">${this.tr('evolutionsHint')}</p>
      ${evoBlocks || `<p class="empty">${this.tr('noAchievements')}</p>`}`;
  }

  // ─────────────────────────────── altar ───────────────────────────────

  private altarHtml(): string {
    const cards = TOTEM_BLESSINGS.map((b) => {
      const owned = this.meta.unlockedBlessings.includes(b.id);
      const afford = this.meta.totems >= b.costTotems;
      const name = this.meta.lang === 'ru' ? b.nameRu : b.nameEn;
      const desc = this.meta.lang === 'ru' ? b.descRu : b.descEn;
      return `
        <div class="bless-card ${owned ? 'owned' : ''}">
          <div class="bless-icon">${b.icon}</div>
          <div class="bless-name">${name}</div>
          <div class="bless-desc">${desc}</div>
          ${owned
            ? `<span class="badge owned">${this.tr('unlocked')}</span>`
            : `<button class="buy small" data-action="buyBlessing" data-arg="${b.id}" ${!afford ? 'disabled' : ''}>${b.costTotems} 🗿</button>`}
        </div>`;
    }).join('');
    const gifts = this.world
      .availableMutations()
      .map((m) => {
        const name = this.meta.lang === 'ru' ? m.nameRu : m.nameEn;
        const desc = this.meta.lang === 'ru' ? m.descRu : m.descEn;
        return `
          <button class="mut-card" data-action="pickMutation" data-arg="${m.id}">
            <span class="mut-icon">${m.icon}</span>
            <span class="mut-name">${name}</span>
            <span class="mut-desc">${desc}</span>
          </button>`;
      })
      .join('');
    return `
      ${this.header('🗿', this.tr('altarTitle'), this.tr('altarHint'))}
      <div class="totem-count">🗿 ${fmt(this.meta.lang, this.meta.totems)} ${this.tr('totems')}</div>
      <div class="bless-grid">${cards}</div>
      <h3 class="section-title">${this.tr('mutations')}</h3>
      ${gifts ? `<div class="mut-grid">${gifts}</div>` : `<p class="empty">${this.tr('mutationActive')}</p>`}`;
  }

  // ─────────────────────────────── achievements ───────────────────────────────

  private achievementsHtml(): string {
    const cards = ACHIEVEMENTS.map((a) => {
      const owned = this.meta.achievements.includes(a.id);
      const name = this.meta.lang === 'ru' ? a.nameRu : a.nameEn;
      const desc = this.meta.lang === 'ru' ? a.descRu : a.descEn;
      return `
        <div class="ach-card ${owned ? 'owned' : ''}">
          <div class="ach-icon">${owned ? a.icon : '🔒'}</div>
          <div class="ach-body"><div class="ach-name">${name}</div><div class="ach-desc">${desc}</div></div>
        </div>`;
    }).join('');
    return `
      ${this.header('🏆', this.tr('achTitle'), this.tr('achHint'))}
      <div class="ach-summary">${this.meta.achievements.length} / ${ACHIEVEMENTS.length} · ${this.tr('achievementBonus')}</div>
      <div class="ach-grid">${cards}</div>`;
  }

  private artifactsHtml(): string {
    const cards = ARTIFACTS.map((a) => {
      const owned = this.meta.artifacts.includes(a.id);
      const name = this.meta.lang === 'ru' ? a.nameRu : a.nameEn;
      const desc = this.meta.lang === 'ru' ? a.descRu : a.descEn;
      return `
        <div class="art-card ${a.rarity} ${owned ? 'owned' : 'hidden'}">
          <div class="art-icon">${owned ? a.icon : '❔'}</div>
          <div class="art-name">${owned ? name : '???'}</div>
          <div class="art-desc">${owned ? desc : this.tr('artHint')}</div>
          <span class="rarity-tag">${a.rarity}</span>
        </div>`;
    }).join('');
    return `
      ${this.header('🏺', this.tr('artTitle'), this.tr('artHint'))}
      <div class="art-summary">${this.meta.artifacts.length} / ${ARTIFACTS.length}</div>
      <div class="art-grid">${cards}</div>`;
  }

  // ─────────────────────────────── gallery ───────────────────────────────

  private galleryHtml(): string {
    const cards = BIOME_MAPS.map((m) => {
      const done = this.meta.completed100Maps.includes(m.id);
      const cleared = this.meta.clearedHearts.includes(m.id);
      const name = this.meta.lang === 'ru' ? m.nameRu : m.nameEn;
      const mon = this.meta.lang === 'ru' ? m.monumentNameRu : m.monumentNameEn;
      return `
        <div class="gallery-card ${done ? 'revealed' : 'hidden'}">
          <canvas class="monu-preview" width="168" height="168" data-shape="${m.monumentShape}" data-done="${done ? 1 : 0}"></canvas>
          <div class="gallery-name">${done ? mon : '???'}</div>
          <div class="gallery-map">${name}</div>
          <div class="gallery-status">${done ? '✨ ' + this.tr('found') : cleared ? this.tr('monumentsHidden') : this.tr('locked')}</div>
        </div>`;
    }).join('');
    return `
      ${this.header('🖼️', this.tr('galleryTitle'), this.tr('galleryHint'))}
      <div class="gallery-grid">${cards}</div>`;
  }

  private paintGallery(): void {
    this.modalRoot.querySelectorAll<HTMLCanvasElement>('.monu-preview').forEach((canvas) => {
      const shape = canvas.dataset.shape as typeof BIOME_MAPS[number]['monumentShape'];
      const done = canvas.dataset.done === '1';
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const size = canvas.width;
      ctx.clearRect(0, 0, size, size);
      ctx.fillStyle = '#0c1410';
      ctx.fillRect(0, 0, size, size);
      const n = 28;
      const cell = size / n;
      for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) {
          const nx = ((x + 0.5) / n) * 2 - 1;
          const ny = ((y + 0.5) / n) * 2 - 1;
          if (!isMonumentPixel(shape, nx, ny)) continue;
          if (!done) {
            ctx.fillStyle = (x + y) % 3 === 0 ? '#16281e' : '#102018';
          } else {
            ctx.fillStyle = (x + y) % 5 === 0 ? '#94a3b8' : '#55685e';
          }
          ctx.fillRect(x * cell, y * cell, cell + 0.5, cell + 0.5);
        }
      }
      if (!done) {
        ctx.fillStyle = 'rgba(6,12,8,0.72)';
        ctx.fillRect(0, 0, size, size);
        ctx.fillStyle = 'rgba(148,163,184,0.5)';
        ctx.font = `700 ${size * 0.22}px "Trebuchet MS", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('?', size / 2, size / 2);
      } else {
        const g = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size * 0.6);
        g.addColorStop(0, 'rgba(251,191,36,0.16)');
        g.addColorStop(1, 'rgba(251,191,36,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, size, size);
      }
    });
  }

  // ─────────────────────────────── settings ───────────────────────────────

  private settingsHtml(): string {
    const m = this.meta;
    return `
      ${this.header('⚙️', this.tr('settingsTitle'), this.tr('settingsHint'))}
      <div class="settings-grid">
        <div class="setting-row">
          <label>${this.tr('language')}</label>
          <div class="seg">
            <button class="chip ${m.lang === 'ru' ? 'on' : ''}" data-action="setLang" data-arg="ru">RU</button>
            <button class="chip ${m.lang === 'en' ? 'on' : ''}" data-action="setLang" data-arg="en">EN</button>
          </div>
        </div>
        <div class="setting-row">
          <label>${this.tr('sound')}</label>
          <button class="chip ${m.soundEnabled ? 'on' : ''}" data-action="toggleSound">${m.soundEnabled ? '🔊' : '🔇'} ${m.soundEnabled ? 'ON' : 'OFF'}</button>
        </div>
        <div class="setting-row">
          <label>${this.tr('sfx')}</label>
          <input type="range" min="0" max="100" value="${Math.round(m.sfxVolume * 100)}" data-setting="sfx" />
        </div>
        <div class="setting-row">
          <label>${this.tr('music')}</label>
          <input type="range" min="0" max="100" value="${Math.round(m.musicVolume * 100)}" data-setting="music" />
        </div>
        <div class="setting-row">
          <label>${this.tr('spiritsToggle')}</label>
          <button class="chip ${m.spiritsEnabled ? 'on' : ''}" data-action="toggleSpirits">${m.spiritsEnabled ? '👻 ON' : '🕊️ OFF'}</button>
        </div>
        <div class="setting-row">
          <label>${this.loc('Масштаб интерфейса', 'UI scale')}</label>
          <input type="range" min="80" max="120" value="${Math.round(m.uiScale * 100)}" data-setting="scale" />
        </div>
      </div>
      <div class="settings-stats">
        <div><span>${this.tr('totalWood')}</span><b>${fmt(m.lang, m.totalWoodAllTime)}</b></div>
        <div><span>${this.tr('totalTrees')}</span><b>${fmt(m.lang, m.totalTreesAllTime)}</b></div>
        <div><span>${this.tr('totalSpirits')}</span><b>${fmt(m.lang, m.totalSpiritsBanished)}</b></div>
        <div><span>${this.tr('totems')}</span><b>${m.totems}</b></div>
      </div>
      <div class="settings-save">
        <button class="chip" data-action="exportSave">${this.tr('exportSave')}</button>
        <button class="chip" data-action="importSave">${this.tr('importSave')}</button>
        <button class="chip danger" data-action="resetProgress">${this.tr('resetSave')}</button>
      </div>
      <textarea class="save-code" data-ref="save-code" placeholder="${this.tr('importPlaceholder')}"></textarea>
    `;
  }

  private guideHtml(): string {
    const tips: Array<[string, string]> = [
      [this.tr('guideGoalTitle'), this.tr('guideGoalText')],
      [this.tr('guideClearTitle'), this.tr('guideClearText')],
      [this.tr('guideLogTitle'), this.tr('guideLogText')],
      [this.tr('guideGoldTitle'), this.tr('guideGoldText')],
      [this.tr('guideSpiritTitle'), this.tr('guideSpiritText')],
      [this.tr('guideSaveTitle'), this.tr('guideSaveText')],
    ];
    return `
      ${this.header('📖', this.tr('guideTitle'), this.tr('hintPan'))}
      <div class="guide-grid">
        ${tips.map(([title, text]) => `<div class="guide-block"><h3>${title}</h3><p>${text}</p></div>`).join('')}
      </div>
      <div class="guide-controls">
        <h3>${this.tr('controls')}</h3>
        <p>${this.tr('hintKeys')}</p>
        <p>${this.tr('hintClick')}</p>
      </div>`;
  }

  // ─────────────────────────────── map select ───────────────────────────────

  private mapSelectHtml(): string {
    const cards = BIOME_MAPS.map((m) => {
      const unlocked = this.meta.unlockedMaps.includes(m.id);
      const cleared = this.meta.clearedHearts.includes(m.id);
      const mastered = this.meta.completed100Maps.includes(m.id);
      const name = this.meta.lang === 'ru' ? m.nameRu : m.nameEn;
      const sub = this.meta.lang === 'ru' ? m.subtitleRu : m.subtitleEn;
      return `
        <div class="map-card ${unlocked ? '' : 'locked'}">
          <div class="map-badge">${m.index + 1}</div>
          <div class="map-head">
            <h3>${name}</h3>
            <span class="map-size">${m.width}×${m.height}</span>
          </div>
          <p class="map-sub">${sub}</p>
          <div class="map-tags">
            ${cleared ? `<span class="tag good">🗿 ${this.tr('mapCleared')}</span>` : ''}
            ${mastered ? `<span class="tag epic">🖼️ 100%</span>` : ''}
            ${!unlocked ? `<span class="tag bad">🔒 ${this.tr('mapLocked')}</span>` : ''}
            ${m.hasSpirits ? `<span class="tag warn">👻</span>` : ''}
          </div>
          <button class="buy" data-action="startMap" data-arg="${m.id}" ${!unlocked ? 'disabled' : ''}>
            ${unlocked ? this.tr('startMap') : this.tr('mapLocked')}
          </button>
        </div>`;
    }).join('');
    return `
      ${this.header('🗺️', this.tr('mapSelect'), this.tr('mapSelectHint'))}
      <div class="map-grid">${cards}</div>
      ${this.meta.totems > 0 ? `<div class="modal-foot">🗿 ${this.meta.totems} → <button class="chip" data-action="open" data-arg="altar">${this.tr('altar')}</button></div>` : ''}`;
  }

  // ─────────────────────────────── victory / 100% ───────────────────────────────

  private victoryHtml(): string {
    const available = this.world.availableMutations();
    const cards = available
      .map((m) => {
        const name = this.meta.lang === 'ru' ? m.nameRu : m.nameEn;
        const desc = this.meta.lang === 'ru' ? m.descRu : m.descEn;
        return `
          <button class="mut-card" data-action="pickMutation" data-arg="${m.id}">
            <span class="mut-icon">${m.icon}</span>
            <span class="mut-name">${name}</span>
            <span class="mut-desc">${desc}</span>
          </button>`;
      })
      .join('');
    const next = this.world.nextMapId();
    return `
      <div class="victory-head">
        <div class="victory-icon">💚</div>
        <h2>${this.tr('heartVictoryTitle')}</h2>
        <p>${this.tr('heartVictoryDesc')}</p>
        <div class="victory-rewards">
          <span>🗿 ${this.tr('totemLabel')}</span>
          ${this.world.map.mapId !== BIOME_MAPS[BIOME_MAPS.length - 1].id ? `<span>🗺️ ${this.tr('mapUnlocked')}</span>` : ''}
        </div>
      </div>
      <h3 class="section-title">${this.tr('pickMutation')}</h3>
      <div class="mut-grid">${cards || `<p class="empty">${this.tr('mutationActive')}</p>`}</div>
      <div class="victory-actions">
        <button class="big" data-action="stayOnMap">${this.tr('stayOnMap')}</button>
        ${next ? `<button class="big gold" data-action="nextMap" data-arg="${next}">${this.tr('nextMap')} →</button>` : ''}
      </div>`;
  }

  private clearHtml(): string {
    return `
      <div class="victory-head clear">
        <div class="victory-icon">🗿</div>
        <h2>${this.tr('clear100Title')}</h2>
        <p>${this.tr('clear100Desc')}</p>
        <div class="victory-rewards">
          <span>✨ ${this.tr('blessingLabel')}</span>
          <span>🗿 ${this.tr('totemLabel')}</span>
          <span>🖼️ ${this.loc('Запись в Галерее', 'Gallery entry')}</span>
        </div>
      </div>
      <div class="victory-actions">
        <button class="big" data-action="focusMonument">🗿 ${this.loc('Показать монумент', 'Show monument')}</button>
        <button class="big" data-action="open" data-arg="gallery">${this.tr('gallery')}</button>
        <button class="big gold" data-action="closeModal">${this.tr('stayOnMap')}</button>
      </div>`;
  }

  // ─────────────────────────────── events ───────────────────────────────

  toast(key: string, kind: ToastKind = 'info', arg?: string): void {
    let text = this.tr(key);
    if (text === key) text = key;
    if (arg) {
      const unit = UNIT_INFO[arg as PermanentUnitType];
      if (unit) text = `${text}: ${this.meta.lang === 'ru' ? unit.nameRu : unit.nameEn}`;
      else text = `${text}: ${arg}`;
    }
    this.pushToast(text, kind);
  }

  pushToast(text: string, kind: ToastKind = 'info'): void {
    if (this.toastRoot.childElementCount >= 3) this.toastRoot.firstElementChild?.remove();
    const node = document.createElement('div');
    node.className = `toast toast-${kind}`;
    node.textContent = text;
    this.toastRoot.appendChild(node);
    window.setTimeout(() => {
      node.classList.add('out');
      window.setTimeout(() => node.remove(), 400);
    }, 3200);
  }

  onAchievement(id: string): void {
    const def = ACHIEVEMENTS.find((a) => a.id === id);
    if (!def) return;
    const name = this.meta.lang === 'ru' ? def.nameRu : def.nameEn;
    this.pushToast(`🏆 ${this.tr('achievementUnlocked')}: ${name}`, 'epic');
  }

  onArtifact(id: string): void {
    const def = ARTIFACTS.find((a) => a.id === id);
    if (!def) return;
    const name = this.meta.lang === 'ru' ? def.nameRu : def.nameEn;
    this.pushToast(`🏺 ${this.tr('artifactFound')}: ${name}`, 'gold');
  }

  // ─────────────────────────────── actions ───────────────────────────────

  private handleAction(action: string, arg: string): void {
    const w = this.world;
    switch (action) {
      case 'open':
        this.openModal(arg as ModalKind);
        break;
      case 'closeModal':
        this.closeModal();
        break;
      case 'openMenu':
        this.showMenu();
        break;
      case 'continue':
        this.hideMenu();
        this.opts.onContinue();
        break;
      case 'startMap':
        if (this.opts.hasSave() && this.world.time > 15 && !window.confirm(this.tr('confirmNewRun'))) break;
        this.hideMenu();
        this.closeModal();
        this.opts.onNewMap(arg);
        break;
      case 'hire':
        if (w.run.pendingSapperLaunch || w.run.pendingBeaconPlace || w.run.pendingOutpostPlace) w.cancelPlacement();
        w.hire(arg as PermanentUnitType);
        break;
      case 'hut':
        w.buildHut();
        break;
      case 'outpost':
        w.requestOutpost();
        break;
      case 'raider':
        w.launchRaider();
        break;
      case 'sapper':
        w.requestSapper();
        break;
      case 'beacon':
        w.requestBeacon();
        break;
      case 'warcry':
        w.warCry();
        break;
      case 'rally':
        w.rally();
        break;
      case 'focusAction': {
        const point = w.actionPoint();
        if (point) this.renderer.focusOn(point.x, point.y);
        break;
      }
      case 'focusMonument': {
        const point = w.monumentCenter();
        this.closeModal();
        if (point) {
          this.renderer.cam.zoom = Math.max(this.renderer.cam.zoom, 42);
          this.renderer.focusOn(point.x, point.y);
        }
        break;
      }
      case 'strategy':
        w.setStrategy(arg as 'frontier' | 'camp' | 'beacon');
        break;
      case 'autoAssign':
        w.toggleAutoAssign();
        break;
      case 'autoHire':
        if (this.meta.unlockedBlessings.includes('bless_auto_hire')) w.toggleAutoHire();
        else this.toast('needSkill', 'bad');
        break;
      case 'buyAxe':
        w.upgradeAxe();
        this.renderModal();
        break;
      case 'buySkill':
        w.buySkill(arg);
        this.renderModal();
        break;
      case 'evolution': {
        const [type, branch] = arg.split(':');
        w.chooseEvolution(type as PermanentUnitType, branch as 'a' | 'b');
        this.renderModal();
        break;
      }
      case 'buyBlessing':
        w.buyBlessing(arg);
        this.renderModal();
        break;
      case 'pickMutation':
        w.applyMutation(arg);
        this.renderModal();
        break;
      case 'nextMap':
        this.closeModal();
        this.opts.onNewMap(arg);
        break;
      case 'stayOnMap':
      case 'closeModalVictory':
        this.closeModal();
        break;
      case 'setLang':
        this.meta.lang = arg === 'en' ? 'en' : 'ru';
        this.opts.onMetaChange();
        this.mount();
        this.renderModal();
        break;
      case 'toggleSound':
        this.meta.soundEnabled = !this.meta.soundEnabled;
        this.sound.enabled = this.meta.soundEnabled;
        this.opts.onMetaChange();
        this.renderModal();
        break;
      case 'toggleSpirits':
        w.setSpiritsEnabled(!this.meta.spiritsEnabled);
        this.sound.enabled = this.meta.soundEnabled;
        this.opts.onMetaChange();
        this.renderModal();
        break;
      case 'exportSave': {
        this.opts.onMetaChange();
        const area = this.modalRoot.querySelector<HTMLTextAreaElement>('[data-ref="save-code"]');
        if (area) {
          area.value = exportSaveCode(this.meta);
          area.focus();
          area.select();
        }
        this.pushToast(this.tr('exportSave'), 'info');
        break;
      }
      case 'importSave': {
        const area = this.modalRoot.querySelector<HTMLTextAreaElement>('[data-ref="save-code"]');
        if (!area) break;
        this.importCode(area.value);
        break;
      }
      case 'resetProgress':
        this.resetProgress();
        break;
      default:
        break;
    }
  }

  private importCode(code: string): void {
    const parsed = importSaveCode(code.trim());
    if (!parsed) {
      this.pushToast(this.tr('importBad'), 'bad');
      return;
    }
    Object.assign(this.meta, parsed);
    this.opts.onMetaChange();
    this.pushToast(this.tr('importOk'), 'good');
    this.mount();
    this.renderModal();
  }

  private resetProgress(): void {
    if (!window.confirm(this.tr('resetConfirm'))) return;
    try {
      localStorage.clear();
    } catch {
      /* ignore */
    }
    window.location.reload();
  }

  private handleSetting(setting: string, input: HTMLInputElement): void {
    const value = Number(input.value);
    if (setting === 'sfx') {
      this.meta.sfxVolume = value / 100;
      this.sound.sfxVolume = this.meta.sfxVolume;
    } else if (setting === 'music') {
      this.meta.musicVolume = value / 100;
      this.sound.musicVolume = this.meta.musicVolume;
    } else if (setting === 'scale') {
      this.meta.uiScale = value / 100;
      this.applyUiScale();
    }
    this.opts.onMetaChange();
  }

  // ─────────────────────────────── per-frame HUD ───────────────────────────────

  update(dt: number): void {
    const w = this.world;
    const run = w.run;
    const m = this.meta;
    const mapName = m.lang === 'ru' ? w.def.nameRu : w.def.nameEn;
    this.text('brand-map', `${this.tr('gameSubtitle')} · ${mapName}`);
    this.text('obj-map', mapName);
    this.text('res-wood', fmt(m.lang, run.wood));
    this.text('res-gold', fmt(m.lang, run.gold));
    this.text('res-totems', fmt(m.lang, m.totems));
    this.text('res-horde', `${w.totalHorde()}/${w.unitCap()}`);
    this.text('cap-label', `${w.totalHorde()}/${w.unitCap()}`);
    this.text('res-axe', m.lang === 'ru' ? w.axe.nameRu : w.axe.nameEn);

    // objectives
    const heartLine = this.refs['heart-line'];
    if (heartLine) {
      if (w.map.heartBroken) {
        heartLine.textContent = `💀 ${this.tr('heartFound2')}`;
        heartLine.className = 'obj-line good';
      } else if (w.heartDiscovered) {
        heartLine.textContent = `💚 ${this.tr('heartFound')}`;
        heartLine.className = 'obj-line';
      } else {
        heartLine.textContent = `🌫️ ${this.tr('heartSeeking')}`;
        heartLine.className = 'obj-line dim';
      }
      const hp = w.currentHeartHp();
      const bar = this.refs['heart-bar'];
      if (bar) {
        const ratio = hp.max > 0 && w.heartDiscovered && !w.map.heartBroken ? hp.hp / hp.max : 0;
        bar.style.width = `${Math.round(ratio * 100)}%`;
        bar.parentElement?.classList.toggle('hidden', !w.heartDiscovered || w.map.heartBroken);
      }
    }
    const progress = w.clearProgress();
    const pct = progress * 100;
    this.text('clear-pct', pct <= 0 ? '0%' : `${pct < 10 ? pct.toFixed(1) : Math.floor(pct)}%`);
    const clearBar = this.refs['clear-bar'];
    if (clearBar) clearBar.style.width = `${(progress * 100).toFixed(1)}%`;
    const mon = this.refs['monument-line'];
    if (mon) {
      if (w.map.monumentRevealed) {
        mon.textContent = `🗿 ${this.loc('Монумент явлен миру!', 'Monument revealed!')}`;
        mon.className = 'obj-line monument-line good';
      } else {
        mon.textContent = `🌿 ${this.tr('monumentsHidden')}`;
        mon.className = 'obj-line monument-line dim';
      }
    }

    // hint
    const hint = this.hintText();
    this.text('hintbar', hint);
    const hintBar = this.refs['hintbar'];
    if (hintBar) hintBar.classList.toggle('fade', hint.length === 0);
    const objHint = this.refs['obj-hint'];
    if (objHint) objHint.textContent = w.heartDiscovered ? '' : this.tr('hintHeart');

    // unit cards
    for (const type of UNIT_ORDER) {
      const card = this.refs[`unit-${type}`];
      if (!card) continue;
      const info = UNIT_INFO[type];
      const count = run.unitCounts[type] ?? 0;
      const cost = w.unitCost(type);
      const unlocked = w.isUnlocked(type);
      const err = w.hireError(type);
      this.text(`cost-${type}`, unlocked ? `${fmt(m.lang, cost)}🪵` : '🔒');
      this.text(`count-${type}`, `${count}`);
      card.classList.toggle('locked', !unlocked);
      card.classList.toggle('poor', unlocked && !!err);
      card.title = unlocked
        ? `${m.lang === 'ru' ? info.nameRu : info.nameEn} — ${m.lang === 'ru' ? info.descRu : info.descEn}`
        : this.tr('needSkill');
      let reason = '';
      if (err && err !== 'needSkill') reason = this.tr(err);
      this.text(`reason-${type}`, reason);
    }

    // abilities
    const raiderUnlocked = w.skill('unlock_raider') > 0;
    const sapperUnlocked = w.skill('unlock_sapper') > 0;
    const warcryUnlocked = w.skill('war_cry_skill') > 0;
    this.setAbility('raider', raiderUnlocked, run.raiderCooldown, BAL.raiderCooldown);
    this.setAbility('sapper', sapperUnlocked, run.sapperCooldown, BAL.sapperCooldown);
    this.setAbility('warcry', warcryUnlocked, run.warCryCooldown, BAL.warCryCooldown);
    const lockOutpost = this.refs['lock-outpost'];
    if (lockOutpost) lockOutpost.style.display = w.skill('unlock_outpost') > 0 ? 'none' : 'flex';
    this.text('hut-cost', `${fmt(m.lang, w.hutCost())}🪵`);
    this.text('outpost-cost', `${fmt(m.lang, w.outpostCost())}🪵`);
    const hut = this.refs['build-hut'];
    if (hut) hut.classList.toggle('poor', run.wood < w.hutCost() || run.hutsLevel >= BAL.maxHuts);
    const outpost = this.refs['build-outpost'];
    if (outpost) outpost.classList.toggle('poor', run.wood < w.outpostCost() || w.map.outposts.length >= w.outpostLimit());

    // strategy and toggles
    this.toggleClass('strat-frontier', 'on', run.autoStrategy === 'frontier');
    this.toggleClass('strat-camp', 'on', run.autoStrategy === 'camp');
    this.toggleClass('strat-beacon', 'on', run.autoStrategy === 'beacon');
    this.toggleClass('auto-assign', 'on', run.autoAssign);
    const autoHire = this.refs['auto-hire'];
    if (autoHire) {
      const allowed = m.unlockedBlessings.includes('bless_auto_hire');
      autoHire.classList.toggle('on', run.autoHire && allowed);
      autoHire.classList.toggle('locked', !allowed);
    }

    // banner cooldown / pulse
    const beacon = this.refs['ab-beacon'];
    if (beacon) beacon.classList.toggle('active', w.map.beacon.active);

    // menu stats update occasionally is fine, but only when open
    this.minimapTimer -= dt;
    if (this.minimapTimer <= 0) {
      this.minimapTimer = 0.25;
      this.drawMinimap();
    }
  }

  private toggleClass(name: string, cls: string, on: boolean): void {
    const node = this.refs[name];
    if (node) node.classList.toggle(cls, on);
  }

  private setAbility(kind: 'raider' | 'sapper' | 'warcry', unlocked: boolean, cooldown: number, max: number): void {
    const btn = this.refs[`ab-${kind}`];
    if (!btn) return;
    const lock = this.refs[`lock-${kind}`];
    if (lock) lock.style.display = unlocked ? 'none' : 'flex';
    const cool = this.refs[`cd-${kind}`];
    if (cool) {
      const ratio = cooldown > 0 ? cooldown / max : 0;
      cool.style.height = `${Math.round(ratio * 100)}%`;
      cool.textContent = cooldown > 1 ? fmtTime(cooldown) : '';
    }
    btn.classList.toggle('locked', !unlocked);
    btn.classList.toggle('cooling', cooldown > 0);
  }

  private hintText(): string {
    const w = this.world;
    if (w.run.pendingBeaconPlace) return this.tr('placeOnGround');
    if (w.run.pendingOutpostPlace) return this.tr('hintOutpost');
    if (w.run.pendingSapperLaunch) return this.tr('hintClick');
    if (w.time > 42) return '';
    return this.tr('hintShort');
  }

  private drawMinimap(): void {
    const canvas = this.refs['minimap'] as HTMLCanvasElement | undefined;
    if (!canvas || !this.minimapCtx) return;
    this.renderer.drawMinimap(this.minimapCtx, canvas.width);
  }

  clickMinimap(clientX: number, clientY: number): void {
    const canvas = this.refs['minimap'] as HTMLCanvasElement | undefined;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = (clientX - rect.left) / rect.width;
    const y = (clientY - rect.top) / rect.height;
    const map = this.world.map;
    this.renderer.focusOn(x * map.width, y * map.height);
  }
}
