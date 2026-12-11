/**
 * Folio Room — Dedicated 3D Spring Physics & Single-rAF Engine
 * Manages Orbit, Grid, Drag-to-Throw, Focus 360° Turn, and Search 3D Book animations.
 */

export const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

const STIFF = { x: 120, y: 120, z: 140, rx: 160, ry: 160, rz: 120, s: 170, o: 90, open: 110 };
const DAMP  = { x: 17,  y: 17,  z: 20,  rx: 18,  ry: 18,  rz: 15,  s: 21,  o: 19,  open: 20 };
const KEYS = ['x', 'y', 'z', 'rx', 'ry', 'rz', 's', 'o', 'open'] as const;
type SpringKey = (typeof KEYS)[number];

export interface HeroBookNode {
  index: number;
  id: string;
  title: string;
  authorName: string;
  seed: number;
  depth: number;
  tilt: number;
  el: HTMLDivElement;
  shadowEl: HTMLDivElement;
  focusBtn: HTMLButtonElement;
  p: Record<SpringKey, number>;
  v: Record<SpringKey, number>;
  t: Record<SpringKey, number>;
  released: boolean;
  active: boolean;
  settled: boolean;
  renderedOnce: boolean;
  dragState: {
    pointerId: number;
    pointerType: string;
    startX: number;
    startY: number;
    offsetX: number;
    offsetY: number;
    lastX: number;
    lastY: number;
    lastTime: number;
    vx: number;
    vy: number;
    maxDist: number;
  } | null;
}

export interface Search3DItem {
  bookIndex: number;
  miniEl: HTMLElement | null;
  shadowEl: HTMLElement | null;
  view: 'front' | 'top' | 'bottom' | 'spine';
  rx: number;
  ry: number;
  vx: number;
  vy: number;
  tx: number;
  ty: number;
  dragging: boolean;
  userPicked: boolean;
}

export const SEARCH_VIEW_ANGLES: Record<'front' | 'top' | 'bottom' | 'spine', { rx: number; ry: number }> = {
  front: { rx: 0, ry: 0 },
  top: { rx: -72, ry: -24 },
  bottom: { rx: 72, ry: -145 },
  spine: { rx: 0, ry: 90 }
};

export interface EngineCallbacks {
  onHoverBook: (index: number | null, x: number, y: number) => void;
  onFocusBook: (index: number, triggerEl: HTMLElement | null) => void;
  onThrowToast: (msg: string) => void;
  onAngleChange: (deg: number) => void;
  onQuickViewChange: (view: 'front' | 'back' | 'spine' | 'top' | null) => void;
  onAutoTurnStop: () => void;
  onFocusLayoutUpdate: (x: number, topPx: number) => void;
}

export class FolioPhysicsEngine {
  public readonly dpr = Math.min(window.devicePixelRatio || 1, 2);
  public W = window.innerWidth;
  public H = window.innerHeight;
  public BW = 180;
  public BH = 238;
  public D = 15;
  public isMobile = this.W < 760;

  public mode: 'orbit' | 'grid' = 'orbit';
  public focusedIdx = -1;
  public hoveredIdx = -1;
  public dragIdx = -1;
  public reducedMotion = false;
  public paused = false;

  public phase = 0;
  public phaseV = 0;
  public orbitDrag = false;
  public orbitDragLastX = 0;

  public pointerX = this.W * 0.5;
  public pointerY = this.H * 0.5;
  public pointerActive = false;
  public mx = 0.5;
  public my = 0.5;

  public focusTurn = {
    rx: 0,
    ry: -12,
    autoTurn: false,
    dragging: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    lastTime: 0,
    vx: 0,
    vy: 0,
    maxDist: 0,
    lastDisplayAngle: -1,
    open: 0
  };

  public books: HeroBookNode[] = [];
  public searchItems: Search3DItem[] = [];
  public expandedItem: Search3DItem | null = null;
  public focusSlotRect: { x: number; y: number; width: number; height: number } | null = null;

  private readonly RING_SAMPLES = 720;
  private ringX = new Float32Array(721);
  private ringY = new Float32Array(721);
  private ringU = new Float32Array(721);

  private rafId: number | null = null;
  private startTime = performance.now();
  private lastTime = this.startTime;
  private callbacks: EngineCallbacks;

  constructor(callbacks: EngineCallbacks) {
    this.callbacks = callbacks;
    this.updateMetrics();
  }

  public updateMetrics(): void {
    this.W = window.innerWidth;
    this.H = window.innerHeight;
    this.isMobile = this.W < 760;
    let nextBw = this.isMobile ? Math.min(0.24 * this.W, 108) : clamp(0.128 * this.W, 130, 230);
    // Compact book size cleanly in landscape phones so orbit stays inside viewport
    if (this.H < 500) {
      nextBw = Math.min(nextBw, Math.max(60, this.H * 0.22));
    }
    this.BW = nextBw;
    this.BH = this.BW * 1.327;
    this.D = this.BW * 0.085;
    this.buildRingLUT();
    for (const b of this.books) b.settled = false;
    if (this.focusedIdx !== -1) this.emitFocusLayout();
    this.start();
  }

  private buildRingLUT(): void {
    const cx = this.W * 0.5;
    const padX = this.BW * 0.58 + 10;
    const maxRx = Math.max(40, this.W * 0.5 - padX);
    const desiredRx = this.isMobile ? this.W * 0.39 : this.W * 0.43;
    const rx = Math.min(desiredRx, maxRx);

    const isLandscapeShort = this.H < 500;
    const topSafe = isLandscapeShort ? 74 : this.isMobile ? 124 : 96;
    const botSafe = isLandscapeShort ? 56 : 74;
    const availH = Math.max(120, this.H - topSafe - botSafe - this.BH * 0.95);
    const cy = topSafe + (this.H - topSafe - botSafe) * 0.52;
    const desiredRy = isLandscapeShort ? availH * 0.44 : this.isMobile ? this.H * 0.32 : this.H * 0.36;
    const ry = Math.min(desiredRy, Math.max(40, availH * 0.48));

    let totalLen = 0;
    for (let i = 0; i <= this.RING_SAMPLES; i++) {
      const theta = (i / this.RING_SAMPLES) * Math.PI * 2 - Math.PI / 2;
      const ct = Math.cos(theta);
      const st = Math.sin(theta);
      const px = cx + rx * Math.sign(ct) * Math.pow(Math.abs(ct), 0.5);
      const py = cy + ry * Math.sign(st) * Math.pow(Math.abs(st), 0.5);
      this.ringX[i] = px;
      this.ringY[i] = py;
      if (i === 0) {
        this.ringU[0] = 0;
      } else {
        totalLen += Math.hypot(px - this.ringX[i - 1], py - this.ringY[i - 1]);
        this.ringU[i] = totalLen;
      }
    }
    for (let i = 0; i <= this.RING_SAMPLES; i++) {
      this.ringU[i] /= totalLen || 1;
    }
  }

  private sampleRing(uNorm: number): { x: number; y: number } {
    let u = uNorm % 1;
    if (u < 0) u += 1;
    let lo = 0;
    let hi = this.RING_SAMPLES;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (this.ringU[mid] <= u) lo = mid;
      else hi = mid;
    }
    const span = this.ringU[hi] - this.ringU[lo] || 1;
    const frac = (u - this.ringU[lo]) / span;
    return {
      x: this.ringX[lo] + (this.ringX[hi] - this.ringX[lo]) * frac,
      y: this.ringY[lo] + (this.ringY[hi] - this.ringY[lo]) * frac
    };
  }

  public setFocusSlotRect(rect: { x: number; y: number; width: number; height: number } | null): void {
    this.focusSlotRect = rect;
    for (let i = 0; i < this.books.length; i++) {
      this.books[i].settled = false;
    }
    this.emitFocusLayout();
    this.start();
  }

  public getFocusLayout(): { s: number; x: number; y: number } {
    if (this.focusSlotRect && this.focusSlotRect.width > 40 && this.focusSlotRect.height > 40) {
      const rect = this.focusSlotRect;
      // Keep ample headroom horizontally for open front cover & vertically above Turn controls
      const openHeadroom = this.isMobile ? 0.42 : 0.44;
      const heightHeadroom = this.isMobile ? 0.72 : 0.80;
      const maxByW = (rect.width * openHeadroom) / this.BW;
      const maxByH = (rect.height * heightHeadroom) / this.BH;
      const fs = clamp(Math.min(1.52, maxByW, maxByH), 0.5, 1.52);
      const halfBookW = (this.BW * fs) / 2;
      const openShiftRight =
        this.focusTurn.open > 0.05 ? this.BW * fs * (this.isMobile ? 0.46 : 0.32) : 0;
      const x = this.isMobile
        ? rect.x + openShiftRight
        : Math.min(rect.x + rect.width * 0.14, rect.x + rect.width * 0.5 - halfBookW - 14);
      const minLeft = rect.x - rect.width * 0.5 + (this.focusTurn.open > 0.05 ? this.BW * fs * 1.02 : halfBookW + 12);
      const maxRight = rect.x + rect.width * 0.5 - halfBookW - 12;
      return {
        s: fs,
        x: clamp(x, Math.min(rect.x, minLeft), Math.max(rect.x, maxRight)),
        y: rect.y
      };
    }

    if (this.isMobile) {
      const fs = Math.min(1.15, (0.34 * this.H) / this.BH);
      return {
        s: fs,
        x: Math.max(this.BW * fs * 1.35 + 16, this.W * 0.5),
        y: this.H * 0.34
      };
    }
    const fs = Math.min(1.6, (0.56 * this.H) / this.BH);
    return {
      s: fs,
      x: Math.max(this.BW * fs * 1.5 + 30, 0.53 * this.W - (this.BW * fs) / 2 - 24),
      y: this.H * 0.5
    };
  }

  public emitFocusLayout(): void {
    const fl = this.getFocusLayout();
    const bookBottom = fl.y + (this.BH * fl.s) / 2;
    const maxTop = this.isMobile ? this.H * 0.54 : this.H - 110;
    const topPx = Math.min(bookBottom + (this.isMobile ? 14 : 20), maxTop);
    this.callbacks.onFocusLayoutUpdate(fl.x, topPx);
  }

  public nearestDeg(current: number, targetMod: number): number {
    const curMod = ((current % 360) + 360) % 360;
    let diff = targetMod - curMod;
    if (diff > 180) diff -= 360;
    if (diff < -180) diff += 360;
    return current + diff;
  }

  public detectQuickView(): 'front' | 'back' | 'spine' | 'top' | null {
    if (this.focusTurn.rx <= -45) return 'top';
    if (Math.abs(this.focusTurn.rx) < 30) {
      const deg = ((Math.round(this.focusTurn.ry) % 360) + 360) % 360;
      if (deg <= 25 || deg >= 335) return 'front';
      if (Math.abs(deg - 90) <= 25) return 'spine';
      if (Math.abs(deg - 180) <= 25) return 'back';
    }
    return null;
  }

  public setFocusAngle(ry: number, rx: number, forcedView: 'front' | 'back' | 'spine' | 'top' | null = null): void {
    this.focusTurn.ry = ry;
    this.focusTurn.rx = clamp(rx, -80, 80);
    if (this.focusedIdx !== -1 && this.books[this.focusedIdx]) {
      this.books[this.focusedIdx].v.ry = 0;
      this.books[this.focusedIdx].v.rx = 0;
      this.books[this.focusedIdx].settled = false;
    }
    this.callbacks.onQuickViewChange(forcedView ?? this.detectQuickView());
    this.start();
  }

  public setFocusOpen(open: number): void {
    this.focusTurn.open = open;
    if (this.focusedIdx !== -1 && this.books[this.focusedIdx]) {
      this.books[this.focusedIdx].t.open = open;
      this.books[this.focusedIdx].settled = false;
    }
    this.start();
  }

  public shuffle(): void {
    for (const b of this.books) {
      b.tilt = (Math.random() - 0.5) * 38;
      b.settled = false;
      if (!this.reducedMotion) {
        b.v.x += (Math.random() - 0.5) * 420;
        b.v.y += (Math.random() - 0.5) * 420;
        b.v.z += 160 + Math.random() * 160;
        b.v.rz += (Math.random() - 0.5) * 460;
      }
    }
    this.phaseV += 0.045;
    this.start();
  }

  public kickModeSwitch(): void {
    for (const b of this.books) {
      b.settled = false;
      if (!this.reducedMotion) {
        b.v.rz += (Math.random() - 0.5) * 380;
        b.v.z += 180 + Math.random() * 140;
      }
    }
    this.start();
  }

  public start(): void {
    if (this.rafId === null && !document.hidden && !this.paused) {
      this.lastTime = performance.now();
      this.rafId = requestAnimationFrame(this.frame);
    }
  }

  public stop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private updateSearch3D(item: Search3DItem, dt: number, elapsed: number): void {
    if (!item.miniEl) return;
    if (item.dragging) {
      item.vx *= Math.pow(0.9, dt * 60);
      item.vy *= Math.pow(0.9, dt * 60);
    } else {
      let targetRy = item.ty;
      if (!this.reducedMotion && item.view === 'front' && !item.userPicked) {
        targetRy += Math.sin(elapsed * 1.15 + item.bookIndex * 0.9) * 12;
      }
      if (this.reducedMotion) {
        item.rx = item.tx;
        item.ry = targetRy;
      } else {
        const subDt = dt / 4;
        for (let step = 0; step < 4; step++) {
          const ax = (item.tx - item.rx) * 160 - item.vx * 18;
          const ay = (targetRy - item.ry) * 160 - item.vy * 18;
          item.vx += ax * subDt;
          item.vy += ay * subDt;
          item.rx += item.vx * subDt;
          item.ry += item.vy * subDt;
        }
      }
    }

    item.miniEl.style.transform = `rotateX(${item.rx.toFixed(2)}deg) rotateY(${item.ry.toFixed(2)}deg)`;
    item.miniEl.style.setProperty('--gx', (item.ry * 1.4).toFixed(2));
    if (item.shadowEl) {
      const tiltSpread = 1 + Math.abs(item.rx) * 0.004;
      item.shadowEl.style.transform = `scaleX(${tiltSpread.toFixed(3)})`;
    }
  }

  private frame = (now: number): void => {
    this.rafId = null;
    if (document.hidden || this.paused) return;

    const elapsed = (now - this.startTime) / 1000;
    const dt = Math.min((now - this.lastTime) / 1000, 0.033);
    this.lastTime = now;

    if (this.focusedIdx === -1 && this.mode === 'orbit' && !this.orbitDrag) {
      if (!this.reducedMotion) this.phase += 0.035 * dt + this.phaseV;
      this.phaseV *= Math.pow(0.93, dt * 60);
    } else if (this.orbitDrag) {
      this.phaseV *= Math.pow(0.93, dt * 60);
    }

    const activeBooks = this.books.filter((b) => b.active);
    const activeCount = activeBooks.length || 1;
    const activeRank = new Map<number, number>();
    activeBooks.forEach((b, k) => activeRank.set(b.index, k));

    const cols = this.W >= 1200 ? 6 : this.W >= 900 ? 4 : 3;
    const rows = Math.ceil(activeCount / cols);
    const gridScale = Math.min(
      0.78,
      (0.24 * this.H) / this.BH,
      (0.84 * this.W) / (cols * this.BW * 1.24),
      this.isMobile ? (0.48 * this.H) / (Math.max(1, rows) * this.BH * 1.15) : 1
    );
    const cellW = this.BW * gridScale * 1.24;
    const cellH = this.BH * gridScale * 1.18;
    const gridCenterY = this.isMobile ? this.H * 0.65 : this.H * 0.66;

    for (let i = 0; i < this.books.length; i++) {
      const b = this.books[i];
      if (!b.released && (this.reducedMotion || elapsed >= 0.25 + i * 0.07)) {
        b.released = true;
        b.settled = false;
      }

      if (!b.released) {
        b.t.x = this.W * 0.5;
        b.t.y = this.H * 0.5;
        b.t.z = 0;
        b.t.rx = 0;
        b.t.ry = 0;
        b.t.rz = b.tilt;
        b.t.s = 0.15;
        b.t.o = 0;
        b.t.open = 0;
      } else if (this.focusedIdx !== -1) {
        if (this.focusedIdx === i) {
          const fl = this.getFocusLayout();
          b.t.s = fl.s;
          const backShift = this.isMobile
            ? 0
            : b.p.open * Math.max(0, -Math.cos((this.focusTurn.ry * Math.PI) / 180)) * this.BW * fl.s * 0.35;
          const minX = this.focusSlotRect
            ? Math.max(24, this.focusSlotRect.x - this.focusSlotRect.width * 0.5 + this.BW * fl.s * (b.p.open > 0.05 ? 1.02 : 0.52))
            : this.BW * fl.s * 0.5 + 24;
          b.t.x = Math.max(minX, fl.x - backShift);
          b.t.y = fl.y;
          if (this.focusTurn.autoTurn && !this.reducedMotion) {
            this.focusTurn.ry += 20 * dt;
            b.settled = false;
            this.callbacks.onQuickViewChange(this.detectQuickView());
          }
          const subtleParallax =
            !this.focusTurn.dragging && !this.focusTurn.autoTurn && Math.abs(this.focusTurn.rx) < 15;
          b.t.z = 120;
          b.t.rz = 0;
          b.t.rx = this.focusTurn.rx + (subtleParallax ? (this.my - 0.5) * -4 : 0);
          b.t.ry = this.focusTurn.ry + (subtleParallax ? (this.mx - 0.5) * 6 : 0);
          b.t.o = 1;
          b.t.open = this.focusTurn.open;
        } else {
          const dx = b.p.x - this.W * 0.5;
          const dy = b.p.y - this.H * 0.5;
          const ang =
            dx === 0 && dy === 0 ? (i / this.books.length) * Math.PI * 2 : Math.atan2(dy, dx);
          b.t.x = this.W * 0.5 + Math.cos(ang) * this.W * 0.62;
          b.t.y = this.H * 0.5 + Math.sin(ang) * this.H * 0.62;
          b.t.z = -120;
          b.t.rx = 0;
          b.t.ry = 0;
          b.t.rz = b.tilt;
          b.t.s = 0.7;
          b.t.o = 0;
          b.t.open = 0;
        }
      } else if (this.dragIdx === i && b.dragState) {
        const ds = b.dragState;
        b.t.z = 110;
        b.t.s = 1.1;
        b.t.o = 1;
        b.t.open = 0;
        b.t.rz = b.tilt + clamp(ds.vx * 2.2, -32, 32);
        b.t.ry = clamp(ds.vx * 3, -45, 45);
        b.t.rx = clamp(-ds.vy * 3, -38, 38);
      } else if (!b.active) {
        b.t.x = b.p.x;
        b.t.y = this.H + 1.2 * this.BH;
        b.t.z = -80;
        b.t.rx = 24;
        b.t.ry = 0;
        b.t.rz = b.tilt + (i % 2 === 0 ? 35 : -35);
        b.t.s = 0.72;
        b.t.o = 0;
        b.t.open = 0;
      } else if (this.mode === 'grid') {
        const k = activeRank.get(i) ?? 0;
        const col = k % cols;
        const row = Math.floor(k / cols);
        const rowCols = row === rows - 1 && activeCount % cols !== 0 ? activeCount % cols : cols;
        const gx = this.W * 0.5 + (col - (rowCols - 1) / 2) * cellW + (this.mx - 0.5) * -14 * b.depth;
        const gy = gridCenterY + (row - (rows - 1) / 2) * cellH + (this.my - 0.5) * -10 * b.depth;
        const isHovered = this.hoveredIdx === i;

        b.t.x = gx;
        b.t.y = gy;
        b.t.z = isHovered ? 70 : 0;
        b.t.rx = (this.my - 0.5) * -14;
        b.t.ry = (this.mx - 0.5) * 18;
        b.t.rz = isHovered ? b.tilt * 0.25 : b.tilt * 0.35;
        b.t.s = isHovered ? gridScale * 1.07 : gridScale;
        b.t.o = 1;
        b.t.open = isHovered ? 0.06 : 0;
      } else {
        const k = activeRank.get(i) ?? 0;
        const u = this.phase / (Math.PI * 2) + k / activeCount;
        const pt = this.sampleRing(u);

        let tx = pt.x;
        let ty = pt.y;
        let ts = 1;

        const dxTop = Math.abs(tx - this.W * 0.5);
        const topZone = this.isMobile ? Math.min(0.45 * this.W, Math.max(0.2 * this.W, 175)) : 0.22 * this.W;
        if (ty < this.H * 0.45 && dxTop < topZone) {
          const f = Math.pow(Math.cos((dxTop / topZone) * (Math.PI / 2)), 2);
          // Part books gently sideways from under the top search bar rather than into the top bezel
          tx += (tx >= this.W * 0.5 ? 1 : -1) * f * (this.isMobile ? 0.14 * this.W : 0.11 * this.W);
          ts *= 1 - 0.18 * f;
        }
        // On small mobile viewports, keep orbiting books strictly above headline (<=0.22H) or below category chips (>=0.78H)
        if (this.isMobile) {
          const midY = this.H * 0.50;
          const clearance = 0.28 * this.H;
          const dyMid = ty - midY;
          ty = dyMid < 0 ? Math.min(ty, midY - clearance) : Math.max(ty, midY + clearance);
          ty = clamp(ty, 0.21 * this.H, 0.80 * this.H);
          ts *= 0.72;
        }

        const bob = this.reducedMotion ? 0 : Math.sin(elapsed * 0.7 + i * 1.7) * 5;
        tx += (this.mx - 0.5) * -38 * b.depth;
        ty += (this.my - 0.5) * -26 * b.depth + bob;

        if (this.pointerActive && this.hoveredIdx !== i) {
          const rxVec = tx - this.pointerX;
          const ryVec = ty - this.pointerY;
          const dist = Math.hypot(rxVec, ryVec);
          const repelR = 1.25 * this.BW;
          if (dist > 0.001 && dist < repelR) {
            const push = (1 - dist / repelR) * 0.35 * this.BW;
            tx += (rxVec / dist) * push;
            ty += (ryVec / dist) * push;
          }
        }

        const sway = this.reducedMotion ? 0 : Math.sin(elapsed * 0.55 + i * 2.1) * 2.2;
        const isHovered = this.hoveredIdx === i;

        b.t.x = tx;
        b.t.y = ty;
        b.t.z = isHovered ? 70 : 0;
        b.t.rx = (this.my - 0.5) * -16;
        b.t.ry = (this.mx - 0.5) * 22;
        b.t.rz = (b.tilt + sway) * (isHovered ? 0.45 : 1);
        b.t.s = ts * (isHovered ? 1.07 : 1);
        b.t.o = 1;
        b.t.open = isHovered ? 0.06 : 0;
      }

      // Skip physics for resting books
      let moving = false;
      for (let ki = 0; ki < KEYS.length; ki++) {
        const key = KEYS[ki];
        if (Math.abs(b.t[key] - b.p[key]) > 0.002 || Math.abs(b.v[key]) > 0.002) {
          moving = true;
          break;
        }
      }

      if (this.reducedMotion) {
        for (let ki = 0; ki < KEYS.length; ki++) {
          const key = KEYS[ki];
          b.p[key] = b.t[key];
          b.v[key] = 0;
        }
      } else if (moving || this.dragIdx === i || (this.focusedIdx === i && this.focusTurn.dragging)) {
        b.settled = false;
        const subDt = dt / 4;
        for (let step = 0; step < 4; step++) {
          for (let ki = 0; ki < KEYS.length; ki++) {
            const key = KEYS[ki];
            if (this.dragIdx === i && (key === 'x' || key === 'y')) continue;
            if (this.focusedIdx === i && this.focusTurn.dragging && (key === 'rx' || key === 'ry')) continue;
            const acc = (b.t[key] - b.p[key]) * STIFF[key] - b.v[key] * DAMP[key];
            b.v[key] += acc * subDt;
            b.p[key] += b.v[key] * subDt;
          }
        }
      } else {
        b.settled = true;
      }

      const animating = !b.settled || this.dragIdx === i || (this.focusedIdx === i && this.focusTurn.dragging);
      b.el.classList.toggle('is-animating', animating);
      b.shadowEl.classList.toggle('is-animating', animating);
    }

    let allSettled = true;
    for (let i = 0; i < this.books.length; i++) {
      if (!this.books[i].settled) {
        allSettled = false;
        break;
      }
    }

    // Sort z-index by depth
    const order = this.books
      .map((b) => ({
        b,
        depthScore:
          b.p.z +
          (this.hoveredIdx === b.index ? 500 : 0) +
          (this.dragIdx === b.index ? 800 : 0) +
          (this.focusedIdx === b.index ? 1200 : 0)
      }))
      .sort((a, c) => a.depthScore - c.depthScore);

    for (let rank = 0; rank < order.length; rank++) {
      const { b } = order[rank];
      const nextZ = `${rank + 2}`;
      if (b.el.style.zIndex !== nextZ) b.el.style.zIndex = nextZ;

      if (b.settled && b.renderedOnce) continue;
      b.renderedOnce = true;

      const { x, y, z, rx, ry, rz, s, o, open } = b.p;
      const clampedO = clamp(o, 0, 1);

      b.el.style.opacity = clampedO >= 0.995 ? '' : clampedO.toFixed(3);
      b.el.style.transform = `translate3d(${(x - this.BW / 2).toFixed(2)}px, ${(y - this.BH / 2).toFixed(2)}px, ${z.toFixed(2)}px) rotateZ(${rz.toFixed(2)}deg) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) scale(${s.toFixed(4)})`;
      b.el.style.setProperty('--open', open.toFixed(4));
      b.el.style.setProperty('--gx', (ry * 1.8).toFixed(2));

      if (this.focusedIdx === b.index) {
        const deg = ((Math.round(ry) % 360) + 360) % 360;
        if (this.focusTurn.lastDisplayAngle !== deg) {
          this.focusTurn.lastDisplayAngle = deg;
          this.callbacks.onAngleChange(deg);
        }
      }

      const zLift = Math.max(0, z);
      const radY = (ry * Math.PI) / 180;
      const radX = (rx * Math.PI) / 180;
      const shScaleX = s * (0.28 + 0.72 * Math.abs(Math.cos(radY))) * (1 + open * 0.35 + zLift * 0.0012);
      const shScaleY = s * (0.35 + 0.65 * Math.abs(Math.cos(radX))) * (1 + zLift * 0.0012);
      const shX = x - this.BW / 2 + 6 + zLift * 0.16 - Math.sin(radY) * 16 - open * 22;
      const shY = y - this.BH / 2 + 12 + zLift * 0.24 + Math.sin(radX) * 16;
      const shO = clampedO * clamp(1 - zLift / 340, 0.14, 1);

      b.shadowEl.style.opacity = shO.toFixed(3);
      b.shadowEl.style.transform = `translate3d(${shX.toFixed(2)}px, ${shY.toFixed(2)}px, 0) rotateZ(${rz.toFixed(2)}deg) scale(${shScaleX.toFixed(4)}, ${shScaleY.toFixed(4)})`;
    }

    if (this.expandedItem) {
      this.updateSearch3D(this.expandedItem, dt, elapsed);
    }
    for (let si = 0; si < this.searchItems.length; si++) {
      this.updateSearch3D(this.searchItems[si], dt, elapsed);
    }

    const searchActive = Boolean(this.expandedItem) || this.searchItems.length > 0;
    const shouldIdleStop =
      allSettled &&
      !searchActive &&
      this.dragIdx === -1 &&
      !this.orbitDrag &&
      !this.focusTurn.dragging &&
      !this.focusTurn.autoTurn &&
      Math.abs(this.phaseV) < 0.0001 &&
      (this.reducedMotion || this.mode !== 'orbit' || this.focusedIdx !== -1);

    if (shouldIdleStop) {
      this.rafId = null;
      return;
    }

    this.rafId = requestAnimationFrame(this.frame);
  };
}
