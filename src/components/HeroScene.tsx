import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { FolioPhysicsEngine, HeroBookNode, clamp } from '../physics/bookEngine';
import { BookDto, FormatDto, coverUrl, formatMoney } from '../types';
import { BookRentPanel, BookRentTabButton } from '../features/rental/BookRentSection';
import { RentalCardBadge } from '../features/rental/RentalCardBadge';
import { useRental } from '../features/rental/RentalContext';
import { Book3DMarkup } from './Book3DMarkup';
import { TopBar } from './TopBar';

const CATEGORIES = ['Typography', 'Branding', 'Posters', 'Layout'] as const;

export const HeroScene: React.FC = () => {
  const {
    books,
    currency,
    reducedMotion,
    addToCart,
    toggleShelf,
    shelfIds,
    openSampleReader,
    setAboutOpen,
    showToast,
    focusedBookId,
    setFocusedBookId,
    readerState
  } = useApp();

  const { rentalEnabled, pendingRentReturn } = useRental();
  const [mode, setMode] = useState<'orbit' | 'grid'>('orbit');
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [gridPage, setGridPage] = useState(0);
  const [focusedIdx, setFocusedIdx] = useState<number>(-1);
  const [selectedFormatType, setSelectedFormatType] = useState<'ebook' | 'paperback' | 'hardcover'>('ebook');
  const [rentTabActive, setRentTabActive] = useState(false);
  const [coverOpen, setCoverOpen] = useState(true);
  const [turnAngle, setTurnAngle] = useState(348);
  const [quickView, setQuickView] = useState<'front' | 'back' | 'spine' | 'top' | null>('front');
  const [autoTurn, setAutoTurn] = useState(false);
  const [tooltip, setTooltip] = useState<{ title: string; author: string; x: number; y: number; visible: boolean }>({
    title: '',
    author: '',
    x: 0,
    y: 0,
    visible: false
  });
  const [miniIdx, setMiniIdx] = useState(0);
  const [miniFlip, setMiniFlip] = useState(0);
  const [headlineRevealed, setHeadlineRevealed] = useState(false);

  const stageRef = useRef<HTMLDivElement>(null);
  const focusStageSlotRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<FolioPhysicsEngine | null>(null);
  const bookElRefs = useRef<Array<HTMLDivElement | null>>([]);
  const shadowElRefs = useRef<Array<HTMLDivElement | null>>([]);
  const focusBtnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const focusOpenTimer = useRef<number | null>(null);
  const lastTriggerRef = useRef<HTMLElement | null>(null);
  const focusCloseBtnRef = useRef<HTMLButtonElement>(null);

  const heroBooks = useMemo(() => books.slice(0, 12), [books]);

  useEffect(() => {
    const t = window.setTimeout(() => setHeadlineRevealed(true), 1000);
    return () => window.clearTimeout(t);
  }, []);

  // Body class sync
  useEffect(() => {
    document.body.classList.toggle('grid', mode === 'grid');
  }, [mode]);

  useEffect(() => {
    document.body.classList.toggle('focus', focusedIdx !== -1);
  }, [focusedIdx]);

  // Measure the dedicated left-column focus slot so the 3D book scales cleanly without colliding
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;
    if (focusedIdx === -1) {
      eng.setFocusSlotRect(null);
      return;
    }

    const syncSlot = () => {
      const el = focusStageSlotRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        eng.setFocusSlotRect({
          x: r.left + r.width / 2,
          y: r.top + r.height / 2,
          width: r.width,
          height: r.height
        });
      }
    };

    const raf = requestAnimationFrame(syncSlot);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && focusStageSlotRef.current) {
      ro = new ResizeObserver(syncSlot);
      ro.observe(focusStageSlotRef.current);
    }
    window.addEventListener('resize', syncSlot, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
      window.removeEventListener('resize', syncSlot);
    };
  }, [focusedIdx]);

  useEffect(() => {
    return () => {
      document.body.classList.remove('grid', 'focus');
    };
  }, []);

  // Mini book auto-flip every 2.6s
  useEffect(() => {
    if (reducedMotion || heroBooks.length < 2) return;
    const id = window.setInterval(() => {
      if (document.hidden) return;
      setMiniFlip((f) => f + 1);
      setMiniIdx((i) => (i + 1) % heroBooks.length);
    }, 2600);
    return () => window.clearInterval(id);
  }, [heroBooks.length, reducedMotion]);

  const openBookAt = useCallback(
    (idx: number, triggerEl?: HTMLElement | null) => {
      const eng = engineRef.current;
      const bk = heroBooks[idx];
      if (!eng || !bk) return;

      if (focusOpenTimer.current) window.clearTimeout(focusOpenTimer.current);
      if (triggerEl) lastTriggerRef.current = triggerEl;
      else if (eng.focusedIdx === -1) lastTriggerRef.current = focusBtnRefs.current[idx] || null;

      eng.hoveredIdx = -1;
      setTooltip((t) => ({ ...t, visible: false }));
      eng.focusedIdx = idx;
      eng.focusTurn.autoTurn = false;
      eng.focusTurn.dragging = false;
      eng.focusTurn.rx = 0;
      eng.focusTurn.ry = -12;
      eng.focusTurn.open = 0;
      eng.focusTurn.lastDisplayAngle = -1;
      eng.emitFocusLayout();
      eng.books.forEach((b) => {
        b.settled = false;
      });

      setFocusedIdx(idx);
      setFocusedBookId(bk.id);
      setSelectedFormatType('ebook');
      setRentTabActive(Boolean(rentalEnabled && pendingRentReturn?.bookId === bk.id));
      setCoverOpen(true);
      setAutoTurn(false);
      setQuickView('front');
      setTurnAngle(348);

      focusOpenTimer.current = window.setTimeout(
        () => {
          if (eng.focusedIdx === idx) {
            eng.setFocusOpen(0.92);
          }
        },
        reducedMotion ? 10 : 650
      );

      requestAnimationFrame(() => focusCloseBtnRef.current?.focus());
    },
    [heroBooks, reducedMotion, setFocusedBookId]
  );

  const closeFocus = useCallback(() => {
    const eng = engineRef.current;
    if (!eng || eng.focusedIdx === -1) return;
    if (focusOpenTimer.current) window.clearTimeout(focusOpenTimer.current);
    eng.setFocusOpen(0);
    eng.focusTurn.autoTurn = false;
    eng.focusTurn.dragging = false;
    eng.focusedIdx = -1;
    eng.books.forEach((b) => {
      b.settled = false;
    });
    setFocusedIdx(-1);
    setFocusedBookId(null);
    setAutoTurn(false);
    lastTriggerRef.current?.focus?.();
    lastTriggerRef.current = null;
  }, [setFocusedBookId]);

  // Initialize FolioPhysicsEngine once heroBooks are available
  useEffect(() => {
    if (!heroBooks.length) return;
    const eng = new FolioPhysicsEngine({
      onHoverBook: (idx, x, y) => {
        if (idx === null || !heroBooks[idx]) {
          setTooltip((t) => ({ ...t, visible: false }));
        } else {
          setTooltip({
            title: heroBooks[idx].title,
            author: heroBooks[idx].author.name,
            x,
            y,
            visible: true
          });
        }
      },
      onFocusBook: (idx, triggerEl) => openBookAt(idx, triggerEl),
      onThrowToast: (msg) => showToast(msg),
      onAngleChange: (deg) => setTurnAngle(deg),
      onQuickViewChange: (v) => setQuickView(v),
      onAutoTurnStop: () => setAutoTurn(false),
      onFocusLayoutUpdate: () => undefined
    });
    eng.reducedMotion = reducedMotion;

    eng.books = heroBooks.map((bk, i): HeroBookNode => {
      const seed = Math.sin(i * 91.7) * 0.5 + 0.5;
      const el = bookElRefs.current[i]!;
      const shadowEl = shadowElRefs.current[i]!;
      const focusBtn = focusBtnRefs.current[i]!;
      const initS = reducedMotion ? 1 : 0.15;
      const initO = reducedMotion ? 1 : 0;
      const p = { x: eng.W * 0.5, y: eng.H * 0.5, z: 0, rx: 0, ry: 0, rz: bk.baseTilt, s: initS, o: initO, open: 0 };
      const v = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, s: 0, o: 0, open: 0 };
      return {
        index: i,
        id: bk.id,
        title: bk.title,
        authorName: bk.author.name,
        seed,
        depth: 0.6 + seed * 0.8,
        tilt: bk.baseTilt,
        el,
        shadowEl,
        focusBtn,
        p,
        v,
        t: { ...p },
        released: reducedMotion,
        active: true,
        settled: false,
        renderedOnce: false,
        dragState: null
      };
    });

    engineRef.current = eng;
    eng.start();

    let resizeTimer: number | null = null;
    const onResize = () => {
      if (resizeTimer) window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        eng.updateMetrics();
      }, 150);
    };
    const onVisibility = () => {
      if (document.hidden) eng.stop();
      else eng.start();
    };
    let latestMoveX = 0;
    let latestMoveY = 0;
    let moveRaf = 0;
    const onWinMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      latestMoveX = e.clientX;
      latestMoveY = e.clientY;
      if (moveRaf) return;
      moveRaf = requestAnimationFrame(() => {
        moveRaf = 0;
        eng.pointerX = latestMoveX;
        eng.pointerY = latestMoveY;
        eng.pointerActive = true;
        eng.mx = clamp(latestMoveX / eng.W, 0, 1);
        eng.my = clamp(latestMoveY / eng.H, 0, 1);
        if (eng.hoveredIdx !== -1) {
          const padX = Math.min(130, eng.W * 0.4);
          const cx = clamp(latestMoveX, padX, eng.W - padX);
          setTooltip((t) => ({ ...t, x: cx, y: latestMoveY }));
        }
        if (eng.orbitDrag && eng.focusedIdx === -1 && eng.mode === 'orbit') {
          const dx = latestMoveX - eng.orbitDragLastX;
          eng.orbitDragLastX = latestMoveX;
          eng.phaseV += dx * 0.00055;
          eng.phase += dx * 0.0022;
        }
        for (let bi = 0; bi < eng.books.length; bi++) eng.books[bi].settled = false;
        eng.start();
      });
    };
    const onWinUp = () => {
      eng.orbitDrag = false;
    };
    const onWheel = (e: WheelEvent) => {
      if (eng.focusedIdx !== -1 || eng.mode !== 'orbit') return;
      const delta = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      eng.phaseV += delta * 0.00009;
      eng.start();
    };

    window.addEventListener('resize', onResize, { passive: true });
    window.addEventListener('orientationchange', onResize, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pointermove', onWinMove, { passive: true });
    window.addEventListener('pointerup', onWinUp, { passive: true });
    window.addEventListener('wheel', onWheel, { passive: true });

    return () => {
      eng.stop();
      if (resizeTimer) window.clearTimeout(resizeTimer);
      if (moveRaf) cancelAnimationFrame(moveRaf);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pointermove', onWinMove);
      window.removeEventListener('pointerup', onWinUp);
      window.removeEventListener('wheel', onWheel);
    };
  }, [heroBooks.length]);

  useEffect(() => {
    if (!focusedBookId || !heroBooks.length || !engineRef.current) return;
    const idx = heroBooks.findIndex((b) => b.id === focusedBookId);
    if (idx !== -1 && idx !== focusedIdx) {
      openBookAt(idx);
    } else if (rentalEnabled && pendingRentReturn?.bookId === focusedBookId) {
      setRentTabActive(true);
    }
  }, [focusedBookId, focusedIdx, heroBooks, openBookAt, pendingRentReturn, rentalEnabled]);

  useEffect(() => {
    if (engineRef.current) engineRef.current.reducedMotion = reducedMotion;
  }, [reducedMotion]);

  // Apply category filter & grid pagination to physics nodes
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;
    heroBooks.forEach((bk, i) => {
      const node = eng.books[i];
      if (!node) return;
      const catMatch = !activeCategory || bk.category === activeCategory;
      node.active = catMatch;
      node.focusBtn.tabIndex = catMatch ? 0 : -1;
      node.settled = false;
    });
  }, [activeCategory, heroBooks, gridPage]);

  // Keyboard shortcuts in Focus mode (360° turn + R for Read sample + Esc)
  useEffect(() => {
    if (focusedIdx === -1 || readerState) return;
    const onKey = (e: KeyboardEvent) => {
      const eng = engineRef.current;
      if (!eng) return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (eng.focusTurn.autoTurn && !['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) {
        eng.focusTurn.autoTurn = false;
        setAutoTurn(false);
      }

      if (e.key === 'Escape') {
        e.preventDefault();
        closeFocus();
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        const bk = heroBooks[focusedIdx];
        if (bk) openSampleReader(bk);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        eng.setFocusAngle(eng.focusTurn.ry - 15, eng.focusTurn.rx);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        eng.setFocusAngle(eng.focusTurn.ry + 15, eng.focusTurn.rx);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        eng.setFocusAngle(eng.focusTurn.ry, clamp(eng.focusTurn.rx - 10, -80, 80));
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        eng.setFocusAngle(eng.focusTurn.ry, clamp(eng.focusTurn.rx + 10, -80, 80));
      } else if (e.key === '0') {
        e.preventDefault();
        eng.setFocusAngle(-12, 0, 'front');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [closeFocus, focusedIdx, heroBooks, openSampleReader, readerState]);

  const toggleMode = (nextMode: 'orbit' | 'grid') => {
    const eng = engineRef.current;
    if (!eng || mode === nextMode) return;
    eng.mode = nextMode;
    eng.kickModeSwitch();
    setMode(nextMode);
  };

  const focusedBook: BookDto | null = focusedIdx !== -1 ? heroBooks[focusedIdx] || null : null;
  const focusedFormat: FormatDto | null = focusedBook
    ? focusedBook.formats.find((f) => f.type === selectedFormatType) || focusedBook.formats[0] || null
    : null;

  const isOutOfStock = focusedFormat ? focusedFormat.stock !== null && focusedFormat.stock <= 0 : false;
  const categoryCounts = useMemo(() => {
    const map: Record<string, number> = { Typography: 0, Branding: 0, Posters: 0, Layout: 0 };
    for (const b of heroBooks) map[b.category] = (map[b.category] || 0) + 1;
    return map;
  }, [heroBooks]);

  const stepFocus = (dir: number) => {
    const eng = engineRef.current;
    if (!eng || focusedIdx === -1) return;
    const active = eng.books.filter((b) => b.active);
    const list = active.length ? active : eng.books;
    const pos = list.findIndex((b) => b.index === focusedIdx);
    const next = list[(pos + dir + list.length) % list.length];
    if (next) openBookAt(next.index, lastTriggerRef.current);
  };

  const miniFrontBook = heroBooks[miniIdx] || heroBooks[0];
  const miniBackBook = heroBooks[(miniIdx + 1) % Math.max(1, heroBooks.length)] || heroBooks[0];

  return (
    <>
      <TopBar
        engineRef={engineRef}
        onSelectBookFromSearch={(bk) => {
          const idx = heroBooks.findIndex((h) => h.id === bk.id);
          if (idx !== -1) openBookAt(idx);
        }}
        onSelectCategoryFromEmpty={(cat) => setActiveCategory(cat)}
        onResetHome={() => {
          closeFocus();
          setActiveCategory(null);
          toggleMode('orbit');
        }}
      />

      {/* 3D Stage */}
      <div
        ref={stageRef}
        id="stage"
        aria-label="Interactive 3D book orbit"
        onPointerDown={(e) => {
          const eng = engineRef.current;
          if (!eng) return;
          if (eng.focusedIdx !== -1) {
            closeFocus();
            return;
          }
          if (e.target === stageRef.current && eng.mode === 'orbit') {
            eng.orbitDrag = true;
            eng.orbitDragLastX = e.clientX;
          }
        }}
      >
        {heroBooks.map((bk, i) => (
          <React.Fragment key={bk.id}>
            <div
              className="book-shadow"
              ref={(el) => {
                shadowElRefs.current[i] = el;
              }}
            />
            <div
              className={`book ${focusedIdx === i ? 'is-focused' : ''}`}
              ref={(el) => {
                bookElRefs.current[i] = el;
              }}
              onPointerEnter={(e) => {
                const eng = engineRef.current;
                if (!eng || e.pointerType === 'touch' || window.matchMedia('(hover: none)').matches) return;
                if (eng.dragIdx === -1 && eng.focusedIdx === -1 && eng.books[i]?.active) {
                  eng.hoveredIdx = i;
                  setTooltip({ title: bk.title, author: bk.author.name, x: e.clientX, y: e.clientY, visible: true });
                }
              }}
              onPointerLeave={() => {
                const eng = engineRef.current;
                if (eng && eng.hoveredIdx === i) {
                  eng.hoveredIdx = -1;
                  setTooltip((t) => ({ ...t, visible: false }));
                }
              }}
              onPointerDown={(e) => {
                const eng = engineRef.current;
                const node = eng?.books[i];
                const el = bookElRefs.current[i];
                if (!eng || !node || !el || !node.active) return;

                if (eng.focusedIdx !== -1) {
                  if (eng.focusedIdx === i) {
                    e.stopPropagation();
                    e.preventDefault();
                    el.setPointerCapture(e.pointerId);
                    eng.focusTurn.autoTurn = false;
                    setAutoTurn(false);
                    eng.focusTurn.dragging = true;
                    eng.focusTurn.pointerId = e.pointerId;
                    eng.focusTurn.startX = e.clientX;
                    eng.focusTurn.startY = e.clientY;
                    eng.focusTurn.lastX = e.clientX;
                    eng.focusTurn.lastY = e.clientY;
                    eng.focusTurn.lastTime = performance.now();
                    eng.focusTurn.vx = 0;
                    eng.focusTurn.vy = 0;
                    eng.focusTurn.maxDist = 0;
                    el.classList.add('dragging');
                    node.settled = false;
                    eng.start();
                  }
                  return;
                }

                e.stopPropagation();
                e.preventDefault();
                el.setPointerCapture(e.pointerId);
                eng.dragIdx = i;
                eng.hoveredIdx = -1;
                setTooltip((t) => ({ ...t, visible: false }));
                node.settled = false;
                eng.start();
                el.classList.add('dragging');
                node.dragState = {
                  pointerId: e.pointerId,
                  pointerType: e.pointerType,
                  startX: e.clientX,
                  startY: e.clientY,
                  offsetX: node.p.x - e.clientX,
                  offsetY: node.p.y - e.clientY,
                  lastX: e.clientX,
                  lastY: e.clientY,
                  lastTime: performance.now(),
                  vx: 0,
                  vy: 0,
                  maxDist: 0
                };
              }}
              onPointerMove={(e) => {
                const eng = engineRef.current;
                const node = eng?.books[i];
                if (!eng || !node) return;
                if (eng.focusedIdx === i && eng.focusTurn.dragging) {
                  const now = performance.now();
                  const dtMs = Math.max(4, now - eng.focusTurn.lastTime);
                  const dx = e.clientX - eng.focusTurn.lastX;
                  const dy = e.clientY - eng.focusTurn.lastY;
                  eng.focusTurn.ry += dx;
                  eng.focusTurn.rx = clamp(eng.focusTurn.rx - dy, -80, 80);
                  node.p.ry = eng.focusTurn.ry;
                  node.t.ry = eng.focusTurn.ry;
                  node.p.rx = eng.focusTurn.rx;
                  node.t.rx = eng.focusTurn.rx;
                  node.v.ry = 0;
                  node.v.rx = 0;
                  eng.focusTurn.vx = eng.focusTurn.vx * 0.4 + ((dx / dtMs) * 1000) * 0.6;
                  eng.focusTurn.vy = eng.focusTurn.vy * 0.4 + ((-dy / dtMs) * 1000) * 0.6;
                  eng.focusTurn.lastX = e.clientX;
                  eng.focusTurn.lastY = e.clientY;
                  eng.focusTurn.lastTime = now;
                  eng.focusTurn.maxDist = Math.max(
                    eng.focusTurn.maxDist,
                    Math.hypot(e.clientX - eng.focusTurn.startX, e.clientY - eng.focusTurn.startY)
                  );
                  node.settled = false;
                  return;
                }
                if (eng.dragIdx === i && node.dragState) {
                  const ds = node.dragState;
                  const now = performance.now();
                  const dtMs = Math.max(4, now - ds.lastTime);
                  const dx = e.clientX - ds.lastX;
                  const dy = e.clientY - ds.lastY;
                  const ff = 16.67 / dtMs;
                  ds.vx = ds.vx * 0.45 + dx * ff * 0.55;
                  ds.vy = ds.vy * 0.45 + dy * ff * 0.55;
                  ds.lastX = e.clientX;
                  ds.lastY = e.clientY;
                  ds.lastTime = now;
                  ds.maxDist = Math.max(ds.maxDist, Math.hypot(e.clientX - ds.startX, e.clientY - ds.startY));
                  node.p.x = e.clientX + ds.offsetX;
                  node.p.y = e.clientY + ds.offsetY;
                  node.t.x = node.p.x;
                  node.t.y = node.p.y;
                  node.v.x = 0;
                  node.v.y = 0;
                }
              }}
              onPointerUp={(e) => {
                const eng = engineRef.current;
                const node = eng?.books[i];
                const el = bookElRefs.current[i];
                if (!eng || !node || !el) return;

                if (eng.focusedIdx === i && eng.focusTurn.dragging) {
                  if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
                  el.classList.remove('dragging');
                  eng.focusTurn.dragging = false;
                  const recent = performance.now() - eng.focusTurn.lastTime < 65;
                  if (!reducedMotion && eng.focusTurn.maxDist >= 4 && recent && Math.hypot(eng.focusTurn.vx, eng.focusTurn.vy) > 180) {
                    node.v.ry = clamp(eng.focusTurn.vx, -1600, 1600);
                    node.v.rx = clamp(eng.focusTurn.vy, -1000, 1000);
                    eng.focusTurn.ry = node.p.ry + node.v.ry * 0.08;
                    eng.focusTurn.rx = clamp(node.p.rx + node.v.rx * 0.06, -80, 80);
                  }
                  node.settled = false;
                  setQuickView(eng.detectQuickView());
                  return;
                }

                if (eng.dragIdx === i && node.dragState) {
                  const ds = node.dragState;
                  if (el.hasPointerCapture(ds.pointerId)) el.releasePointerCapture(ds.pointerId);
                  el.classList.remove('dragging');
                  eng.dragIdx = -1;
                  node.dragState = null;

                  if (ds.maxDist < 6) {
                    openBookAt(i, focusBtnRefs.current[i]);
                  } else {
                    node.v.x = ds.vx * 60;
                    node.v.y = ds.vy * 60;
                    const msgs = ['Nice throw.', 'It always comes back.', 'Gravity: optional.'];
                    showToast(msgs[Math.floor(Math.random() * msgs.length)]);
                  }
                }
              }}
              onDoubleClick={(e) => {
                const eng = engineRef.current;
                if (eng && eng.focusedIdx === i) {
                  e.stopPropagation();
                  eng.focusTurn.autoTurn = false;
                  setAutoTurn(false);
                  eng.setFocusAngle(-12, 0, 'front');
                }
              }}
            >
              <button
                type="button"
                className="book-hit"
                ref={(el) => {
                  focusBtnRefs.current[i] = el;
                }}
                aria-label={`${bk.title} by ${bk.author.name} — ${formatMoney(bk.defaultPriceMinor, currency)}`}
                onKeyDown={(e) => {
                  const eng = engineRef.current;
                  if (!eng || eng.focusedIdx !== -1) return;
                  const activeList = eng.books.filter((b) => b.active);
                  const pos = activeList.findIndex((b) => b.index === i);
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    openBookAt(i, focusBtnRefs.current[i]);
                  } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
                    e.preventDefault();
                    activeList[(pos + 1) % activeList.length]?.focusBtn.focus();
                  } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
                    e.preventDefault();
                    activeList[(pos - 1 + activeList.length) % activeList.length]?.focusBtn.focus();
                  }
                }}
              />
              <Book3DMarkup book={bk} imgWidth={900} lazy={i > 0} priority={i === 0} />
              {/* Price badge below book in Orbit & Grid */}
              <div className="book-price-stack" aria-hidden="true">
                <div className="book-price-tag">
                  {bk.hasMultipleFormats && <span className="from-lbl">from</span>}
                  <span>{formatMoney(bk.defaultPriceMinor, currency)}</span>
                  {bk.defaultOriginalMinor && (
                    <span className="orig-lbl">{formatMoney(bk.defaultOriginalMinor, currency)}</span>
                  )}
                </div>
                <RentalCardBadge bookId={bk.id} />
              </div>
            </div>
          </React.Fragment>
        ))}
      </div>

      {/* Center Hero Copy */}
      <main className="hero-copy">
        <div className="hero-inner">
          <h1 className="headline">
            <span className={`hl-mask ${headlineRevealed ? 'revealed' : ''}`}>
              <span className="hl-line">One Shelf for</span>
            </span>
            <span className={`hl-mask ${headlineRevealed ? 'revealed' : ''}`}>
              <span className="hl-line">
                <span className="inline-flex items-center whitespace-nowrap">
                  Every{' '}
                  <button
                    type="button"
                    className="mini-book-wrap"
                    aria-label="Shuffle orbiting books"
                    onClick={() => {
                      engineRef.current?.shuffle();
                      showToast('Shelf shuffled');
                    }}
                  >
                    <span
                      className="mini-book"
                      aria-hidden="true"
                      style={{ '--mini-rot': `${miniFlip * 180}deg` } as React.CSSProperties}
                    >
                      <span className="mini-spine" />
                      {miniFrontBook && (
                        <span className="mini-face mini-front" style={{ backgroundColor: miniFrontBook.cover }}>
                          <img
                            src={coverUrl(miniFrontBook.coverId, 160)}
                            alt={`${miniFrontBook.title} by ${miniFrontBook.author.name} cover`}
                            loading="lazy"
                            decoding="async"
                          />
                        </span>
                      )}
                      {miniBackBook && (
                        <span className="mini-face mini-back" style={{ backgroundColor: miniBackBook.cover }}>
                          <img
                            src={coverUrl(miniBackBook.coverId, 160)}
                            alt={`${miniBackBook.title} by ${miniBackBook.author.name} cover`}
                            loading="lazy"
                            decoding="async"
                          />
                        </span>
                      )}
                    </span>
                  </button>
                </span>{' '}
                Curious Mind.
              </span>
            </span>
          </h1>
          <p className="hero-subline text-[15px] md:text-[17px] mb-6 max-w-[42ch] wrap-anywhere" style={{ color: 'var(--mute-aa)' }}>
            A digital library of design books for curious creatives.
          </p>
          <button
            type="button"
            onClick={() => toggleMode(mode === 'orbit' ? 'grid' : 'orbit')}
            className="hero-cta-btn touch-target h-[46px] px-6 rounded-full text-sm font-medium inline-flex items-center gap-2.5 mb-5 shadow-lg transition hover:-translate-y-0.5"
            style={{ background: 'var(--btn-bg)', color: 'var(--btn-ink)' }}
          >
            <span>{mode === 'grid' ? 'Back to Orbit' : 'View Collections'}</span>
            <span aria-hidden="true">→</span>
          </button>
          <div className="flex flex-wrap justify-center gap-2" role="group" aria-label="Filter by category">
            {CATEGORIES.map((cat) => {
              const active = activeCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setActiveCategory((prev) => (prev === cat ? null : cat));
                    setGridPage(0);
                  }}
                  className="touch-target h-9 px-3.5 rounded-full border text-xs font-medium inline-flex items-center gap-1.5 transition"
                  style={{
                    background: active ? 'var(--btn-bg)' : 'var(--surface)',
                    color: active ? 'var(--btn-ink)' : 'var(--ink)',
                    borderColor: active ? 'var(--btn-bg)' : 'var(--line)',
                    backdropFilter: 'blur(8px)'
                  }}
                >
                  <span>{cat}</span>
                  <span style={{ opacity: 0.68 }}>{categoryCounts[cat]}</span>
                </button>
              );
            })}
          </div>
        </div>
      </main>

      {/* Focus View Workspace: Left 3D Preview Slot + Controls, Right Dedicated Details Panel */}
      {focusedBook && (
        <section
          role="dialog"
          aria-modal="true"
          aria-labelledby="focus-title"
          className="focus-shell fixed inset-x-0 bottom-0 z-30 flex flex-col pointer-events-none box-border px-3 sm:px-6 lg:px-8 pb-2"
          style={{ top: 'calc(var(--topbar-h, 102px) + 6px)' }}
        >
          <div className="focus-workspace flex-1 min-h-0 w-full max-w-[1320px] mx-auto grid grid-cols-1 md:grid-cols-[minmax(280px,45%)_minmax(0,1fr)] xl:grid-cols-[minmax(360px,48%)_minmax(0,1fr)] gap-3 sm:gap-5 lg:gap-10 items-stretch overflow-y-auto md:overflow-hidden py-1 sm:py-2">
            {/* Left Column: 3D Book Stage Slot + Preview Controls strictly below it */}
            <div className="focus-stage-col flex flex-col items-center justify-between min-w-0 w-full min-h-[260px] sm:min-h-[310px] md:min-h-0 md:h-full">
              <div
                ref={focusStageSlotRef}
                className="focus-stage-slot w-full flex-1 min-h-[205px] sm:min-h-[245px] md:min-h-[280px] pointer-events-none"
                aria-hidden="true"
              />

              {/* 360° Turn Controls docked cleanly below the focused book */}
              <div
                className="focus-turn-bar shrink-0 mt-2 pointer-events-auto flex flex-wrap items-center justify-center gap-1 px-2.5 py-1 rounded-full border shadow-lg max-w-full box-border"
                style={{
                  background: 'var(--surface-solid)',
                  borderColor: 'var(--line)',
                  backdropFilter: 'blur(14px)'
                }}
                role="region"
                aria-label="360-degree book turn controls"
              >
                <div className="inline-flex gap-0.5" role="group" aria-label="Quick 3D views">
                  {(['front', 'back', 'spine', 'top'] as const).map((v) => (
                    <button
                      key={v}
                      type="button"
                      aria-pressed={quickView === v}
                      onClick={() => {
                        const eng = engineRef.current;
                        if (!eng) return;
                        eng.focusTurn.autoTurn = false;
                        setAutoTurn(false);
                        if (v === 'front') eng.setFocusAngle(eng.nearestDeg(eng.focusTurn.ry, 0), 0, 'front');
                        else if (v === 'back') eng.setFocusAngle(eng.nearestDeg(eng.focusTurn.ry, 180), 0, 'back');
                        else if (v === 'spine') eng.setFocusAngle(eng.nearestDeg(eng.focusTurn.ry, 90), 0, 'spine');
                        else eng.setFocusAngle(eng.nearestDeg(eng.focusTurn.ry, 0), -72, 'top');
                      }}
                      className="px-2.5 py-1 rounded-full text-xs font-medium capitalize"
                      style={{
                        background: quickView === v ? 'var(--btn-bg)' : 'transparent',
                        color: quickView === v ? 'var(--btn-ink)' : 'var(--mute-aa)'
                      }}
                    >
                      {v}
                    </button>
                  ))}
                </div>
                <span className="w-[1px] h-4" style={{ background: 'var(--line)' }} aria-hidden="true" />
                <button
                  type="button"
                  disabled={reducedMotion}
                  aria-pressed={autoTurn}
                  onClick={() => {
                    const eng = engineRef.current;
                    if (!eng || reducedMotion) return;
                    const next = !autoTurn;
                    eng.focusTurn.autoTurn = next;
                    setAutoTurn(next);
                    if (next && eng.books[focusedIdx]) eng.books[focusedIdx].settled = false;
                  }}
                  className="px-2.5 py-1 rounded-full border text-xs font-medium disabled:opacity-40"
                  style={{
                    borderColor: autoTurn ? 'var(--btn-bg)' : 'var(--line)',
                    background: autoTurn ? 'var(--btn-bg)' : 'transparent',
                    color: autoTurn ? 'var(--btn-ink)' : 'var(--ink)'
                  }}
                >
                  Turn
                </button>
                <span className="text-xs font-semibold tabular-nums min-w-[34px] text-center pr-1">
                  {turnAngle}°
                </span>
              </div>
            </div>

            {/* Right Column: Dedicated Details Panel */}
            <aside
              className="focus-details-panel pointer-events-auto min-w-0 w-full max-w-full box-border md:my-auto md:max-h-full overflow-y-auto rounded-[22px] md:rounded-[26px] border p-4 sm:p-6 lg:p-7 shadow-xl"
              style={{
                background: 'var(--surface-solid)',
                borderColor: 'var(--line)',
                backdropFilter: 'blur(18px)'
              }}
            >
              {/* Section 1: Category · Year + Close Button */}
              <div className="flex items-start justify-between gap-3 mb-2 min-w-0">
                <div className="text-xs font-semibold uppercase tracking-widest min-w-0 wrap-anywhere pt-1.5" style={{ color: 'var(--mute-aa)' }}>
                  {focusedBook.category} · {focusedBook.year}
                </div>
                <button
                  ref={focusCloseBtnRef}
                  type="button"
                  onClick={closeFocus}
                  aria-label="Close focus view"
                  className="touch-target w-9 h-9 sm:w-10 sm:h-10 shrink-0 rounded-full grid place-items-center text-base font-medium shadow-sm transition hover:scale-105"
                  style={{ background: 'var(--btn-bg)', color: 'var(--btn-ink)' }}
                >
                  ×
                </button>
              </div>

              {/* Section 2: Title & Author */}
              <h2
                id="focus-title"
                className="font-tight font-semibold leading-[1.08] tracking-tight mb-1.5 wrap-anywhere"
                style={{ fontSize: 'clamp(24px, 3vw, 52px)' }}
              >
                {focusedBook.title}
              </h2>
              <div className="text-sm sm:text-base mb-4 wrap-anywhere min-w-0" style={{ color: 'var(--mute-aa)' }}>
                by{' '}
                <Link to={`/authors/${focusedBook.author.slug}`} className="underline underline-offset-2" style={{ color: 'var(--ink)' }}>
                  {focusedBook.author.name}
                </Link>{' '}
                · <Link to={`/books/${focusedBook.slug}`} className="underline underline-offset-2 text-xs whitespace-nowrap">Full page ↗</Link>
              </div>

              {/* Section 3: Metadata Row (Pages / Rating / Score) */}
              <div className="grid grid-cols-3 gap-2 sm:gap-4 py-3 border-y mb-4 text-sm min-w-0" style={{ borderColor: 'var(--line)' }}>
                <div className="min-w-0">
                  <div className="text-[11px] uppercase tracking-wider" style={{ color: 'var(--mute-aa)' }}>Pages</div>
                  <strong>{focusedBook.pages}</strong>
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] uppercase tracking-wider" style={{ color: 'var(--mute-aa)' }}>Rating</div>
                  <strong>★ {focusedBook.avgRating} ({focusedBook.reviewCount || 12})</strong>
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] uppercase tracking-wider" style={{ color: 'var(--mute-aa)' }}>Score</div>
                  <strong>{focusedBook.score} / 5</strong>
                </div>
              </div>

              {/* Section 4: Book Description */}
              <p className="text-sm sm:text-[15px] leading-relaxed mb-4 max-w-[60ch] wrap-anywhere" style={{ color: 'var(--ink)', opacity: 0.88 }}>
                {focusedBook.note}
              </p>

              {/* Section 5: Available Formats + Rent Tab */}
              <div className="flex flex-wrap gap-2 mb-3" role="group" aria-label="Choose book format">
                {focusedBook.formats.map((fmt) => {
                  const active = !rentTabActive && selectedFormatType === fmt.type;
                  const oos = fmt.stock !== null && fmt.stock <= 0;
                  return (
                    <button
                      key={fmt.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setRentTabActive(false);
                        setSelectedFormatType(fmt.type);
                      }}
                      className="px-3.5 py-2 rounded-2xl border text-left transition"
                      style={{
                        borderColor: active ? 'var(--ink)' : 'var(--line)',
                        background: active ? 'var(--surface)' : 'transparent'
                      }}
                    >
                      <div className="text-xs font-semibold capitalize">{fmt.type}</div>
                      <div className="text-xs no-price-break" style={{ color: oos ? '#c93b2b' : 'var(--mute-aa)' }}>
                        {oos ? 'Out of stock' : formatMoney(fmt.displayPriceMinor, currency)}
                      </div>
                    </button>
                  );
                })}
                <BookRentTabButton
                  bookId={focusedBook.id}
                  active={rentTabActive}
                  onSelect={() => setRentTabActive(true)}
                />
              </div>

              {/* Section 6 & 7: Selected Price + Purchase / Sample / Shelf Actions */}
              {rentTabActive ? (
                <BookRentPanel book={focusedBook} />
              ) : (
                <>
                  {focusedFormat && (
                    <div key={`${focusedBook.id}-${focusedFormat.id}-${currency}`} className="price-spring mb-4">
                      <span className="font-tight font-semibold text-2xl no-price-break">
                        {formatMoney(focusedFormat.displayPriceMinor, currency)}
                      </span>
                      {focusedFormat.displayOriginalMinor && (
                        <>
                          <span className="text-sm line-through no-price-break" style={{ color: 'var(--mute-aa)' }}>
                            {formatMoney(focusedFormat.displayOriginalMinor, currency)}
                          </span>
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-300 text-stone-950">
                            Sale
                          </span>
                        </>
                      )}
                      {isOutOfStock && (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-red-600 text-white">
                          Out of stock
                        </span>
                      )}
                    </div>
                  )}

                  <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2.5">
                    {focusedFormat && (
                      <button
                        type="button"
                        disabled={isOutOfStock}
                        onClick={() => void addToCart(focusedBook, focusedFormat.id, bookElRefs.current[focusedIdx])}
                        className="h-11 px-5 rounded-full text-sm font-medium disabled:opacity-40 w-full sm:w-auto"
                        style={{ background: 'var(--btn-bg)', color: 'var(--btn-ink)' }}
                      >
                        {isOutOfStock ? 'Out of stock' : 'Add to cart'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openSampleReader(focusedBook)}
                      className="h-11 px-4 rounded-full text-sm font-medium border w-full sm:w-auto"
                      style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}
                    >
                      Read sample (R)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const next = !coverOpen;
                        setCoverOpen(next);
                        engineRef.current?.setFocusOpen(next ? 0.92 : 0);
                      }}
                      className="h-11 px-4 rounded-full text-sm font-medium border w-full sm:w-auto"
                      style={{ borderColor: 'var(--line)' }}
                    >
                      {coverOpen ? 'Close cover' : 'Open cover'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void toggleShelf(focusedBook, bookElRefs.current[focusedIdx])}
                      className="h-11 px-4 rounded-full text-sm font-medium border w-full sm:w-auto"
                      style={{
                        borderColor: shelfIds.includes(focusedBook.id) ? '#1b6b43' : 'var(--line)',
                        background: shelfIds.includes(focusedBook.id) ? '#1b6b43' : 'transparent',
                        color: shelfIds.includes(focusedBook.id) ? '#fff' : 'var(--ink)'
                      }}
                    >
                      {shelfIds.includes(focusedBook.id) ? 'On your shelf ✓' : 'Add to shelf'}
                    </button>
                  </div>
                </>
              )}
            </aside>
          </div>

          {/* Bottom Prev / Next Book Navigation cleanly below grid */}
          <div className="focus-prev-next shrink-0 pt-2 pb-[max(4px,env(safe-area-inset-bottom))] flex items-center justify-center gap-2.5 pointer-events-auto">
            <button
              type="button"
              onClick={() => stepFocus(-1)}
              aria-label="Previous book"
              className="touch-target w-11 h-11 rounded-full border grid place-items-center shadow-sm"
              style={{ background: 'var(--surface-solid)', borderColor: 'var(--line)' }}
            >
              ←
            </button>
            <button
              type="button"
              onClick={() => stepFocus(1)}
              aria-label="Next book"
              className="touch-target w-11 h-11 rounded-full border grid place-items-center shadow-sm"
              style={{ background: 'var(--surface-solid)', borderColor: 'var(--line)' }}
            >
              →
            </button>
          </div>
        </section>
      )}

      {/* Bottom Corners */}
      {focusedIdx === -1 && (
        <>
          <div
            className="hero-bottom-bar fixed left-4 md:left-7 flex items-center gap-2.5 px-3 py-1.5 rounded-full border z-30 text-xs"
            style={{ background: 'var(--surface)', borderColor: 'var(--line)', backdropFilter: 'blur(12px)' }}
          >
            {mode === 'orbit' && (
              <span className="hidden md:inline" style={{ color: 'var(--mute-aa)' }}>
                Drag to throw · Scroll to spin · Click to open
              </span>
            )}
            <button type="button" onClick={() => setAboutOpen(true)} className="touch-target font-medium underline underline-offset-2 inline-flex items-center">
              About
            </button>
          </div>

          <div
            className="hero-bottom-bar fixed left-1/2 -translate-x-1/2 md:left-auto md:translate-x-0 md:right-8 inline-flex p-1 rounded-full border z-30"
            style={{ background: 'var(--surface)', borderColor: 'var(--line)', backdropFilter: 'blur(12px)' }}
            role="tablist"
            aria-label="Layout mode"
          >
            {(['orbit', 'grid'] as const).map((m) => (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={mode === m}
                onClick={() => toggleMode(m)}
                className="touch-target px-3.5 py-1.5 rounded-full text-xs font-medium capitalize"
                style={{
                  background: mode === m ? 'var(--btn-bg)' : 'transparent',
                  color: mode === m ? 'var(--btn-ink)' : 'var(--mute-aa)'
                }}
              >
                {m}
              </button>
            ))}
          </div>
        </>
      )}

      {/* Hover Pill Tooltip — Clamped & flipped so it never clips off screen */}
      <div
        role="tooltip"
        className={`fixed left-0 top-0 pointer-events-none z-[60] px-3.5 py-1.5 rounded-full text-xs max-w-[calc(100vw-24px)] whitespace-nowrap flex items-center gap-1.5 shadow-xl transition ${
          tooltip.visible ? 'opacity-100 scale-100' : 'opacity-0 scale-90'
        }`}
        style={{
          left: `${clamp(tooltip.x, 120, Math.max(120, (typeof window !== 'undefined' ? window.innerWidth : 1280) - 120))}px`,
          top: `${tooltip.y}px`,
          transform: tooltip.y < 90 ? 'translate3d(-50%, 24px, 0)' : 'translate3d(-50%, -140%, 0)',
          background: 'var(--btn-bg)',
          color: 'var(--btn-ink)'
        }}
      >
        <strong className="font-tight font-semibold">{tooltip.title}</strong>
        <span style={{ opacity: 0.72 }}>· {tooltip.author}</span>
      </div>
    </>
  );
};
