import { PerformanceGate } from "../audio/house-patterns";
import { MOTION, chooseMotion } from "./house-motion";
import {
  DEFAULT_GENRE,
  GENRES,
  type GenreId,
  type BeatAccent,
} from "../audio/house-genres";

type Burst = {
  index: number;
  x: number;
  y: number;
  born: number;
} & ReturnType<typeof chooseMotion>;
/** Original Canvas 2D geometry; no image assets or per-hit DOM nodes. */
export class HouseScene {
  private ctx: CanvasRenderingContext2D;
  private bursts: Burst[] = [];
  private frame = 0;
  private resizeFrame = 0;
  private expiry?: ReturnType<typeof setTimeout>;
  private observer: ResizeObserver;
  private motion = matchMedia("(prefers-reduced-motion: reduce)");
  private gate = new PerformanceGate();
  private colors: string[];
  private background: string;
  private washes: string[];
  private washFrom: string;
  private washTo: string;
  private washBorn = -Infinity;
  private washIndex = -1;
  private width = 1;
  private height = 1;
  private ratio = 1;
  private dead = false;
  private enabled = true;
  private serial = 0;
  private genre: GenreId = DEFAULT_GENRE;
  private auto = true;
  private pulses: { born: number; accent: BeatAccent; phase: number }[] = [];

  setGenre(genre: GenreId) {
    if (genre === this.genre) return;
    this.genre = genre;
    this.clear();
  }
  setAuto(enabled: boolean) {
    this.auto = enabled;
    if (!enabled) {
      this.pulses = [];
      this.paint(performance.now());
    }
  }
  beat(step: number, accent: BeatAccent) {
    // No automatic motion under reduced motion, mute/disabled backing, or Stop.
    if (
      this.dead ||
      !this.enabled ||
      !this.auto ||
      this.motion.matches ||
      !accent
    )
      return;
    const now = performance.now();
    this.shiftBackground(now);
    this.pulses.push({
      born: now,
      accent,
      phase: step / 16 + Math.random() * 0.3,
    });
    this.pulses = this.pulses.slice(-2);
    this.canvas.dataset.autoBeats = String(
      Number(this.canvas.dataset.autoBeats ?? 0) + 1,
    );
    if (!this.frame) this.frame = requestAnimationFrame(this.animate);
  }

  constructor(private canvas: HTMLCanvasElement) {
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("Canvas unavailable");
    this.ctx = context;
    const style = getComputedStyle(canvas);
    this.colors = ["blue", "orange", "cyan", "violet", "gold"].map((name) =>
      style.getPropertyValue("--color-play-" + name).trim(),
    );
    this.background = style.getPropertyValue("--color-play-bg").trim();
    this.washes = ["blue", "rose", "teal", "purple", "amber"].map((name) =>
      style.getPropertyValue("--color-play-wash-" + name).trim(),
    );
    this.washFrom = this.washTo = this.background;
    // Writing canvas dimensions inside ResizeObserver can trigger a same-frame
    // feedback warning during fullscreen transitions. Coalesce into the next frame.
    this.observer = new ResizeObserver(() => {
      if (!this.resizeFrame)
        this.resizeFrame = requestAnimationFrame(() => {
          this.resizeFrame = 0;
          if (!this.dead) this.resize();
        });
    });
    this.observer.observe(canvas);
    this.motion.addEventListener("change", this.motionChange);
    this.resize();
  }
  private motionChange = () => this.clear();
  private resize() {
    const bounds = this.canvas.getBoundingClientRect();
    this.width = Math.max(1, bounds.width);
    this.height = Math.max(1, bounds.height);
    // Bound backing-store area even in fullscreen on high-DPI displays.
    this.ratio = Math.min(
      devicePixelRatio || 1,
      1.75,
      Math.sqrt(2_500_000 / (this.width * this.height)),
    );
    const pixelWidth = Math.max(1, Math.round(this.width * this.ratio));
    const pixelHeight = Math.max(1, Math.round(this.height * this.ratio));
    if (this.canvas.width !== pixelWidth) this.canvas.width = pixelWidth;
    if (this.canvas.height !== pixelHeight) this.canvas.height = pixelHeight;
    this.paint(performance.now());
  }
  burst(index: number, x: number, y: number) {
    if (
      this.dead ||
      !this.enabled ||
      !this.gate.accept(index, performance.now() / 1000)
    )
      return;
    const burst = {
      index,
      x,
      y,
      born: performance.now(),
      ...chooseMotion(this.genre, index, this.serial++),
    };
    this.canvas.dataset.lastMotif = String(burst.motif);
    if (!this.motion.matches) this.shiftBackground(burst.born);
    this.bursts.push(burst);
    this.bursts = this.bursts.slice(this.motion.matches ? -2 : -8);
    if (this.motion.matches) {
      this.paint(performance.now());
      clearTimeout(this.expiry);
      this.expiry = setTimeout(() => this.clear(), 700);
    } else if (!this.frame) this.frame = requestAnimationFrame(this.animate);
  }
  private animate = (now: number) => {
    this.frame = 0;
    if (this.dead) return;
    this.bursts = this.bursts.filter(
      (burst) => now - burst.born < burst.duration,
    );
    this.pulses = this.pulses.filter(
      (pulse) => now - pulse.born < this.pulseDuration(),
    );
    this.paint(now);
    if (this.bursts.length || this.pulses.length || now - this.washBorn < 1800)
      this.frame = requestAnimationFrame(this.animate);
  };
  private shiftBackground(now: number) {
    // At most one slow transition per 2.2 seconds, even during input storms.
    if (now - this.washBorn < 2200) return;
    const choices = MOTION[this.genre].backgrounds.filter(
      (index) => index !== this.washIndex,
    );
    this.washIndex = choices[Math.floor(Math.random() * choices.length)];
    this.washFrom = this.washTo;
    this.washTo = this.washes[this.washIndex];
    this.washBorn = now;
    this.canvas.dataset.backgroundChanges = String(
      Number(this.canvas.dataset.backgroundChanges ?? 0) + 1,
    );
  }
  private pulseDuration() {
    return this.genre === "dub-techno"
      ? 2400
      : this.genre === "liquid-funk"
        ? 1000
        : 1500;
  }
  private paintBacking(now: number) {
    const c = this.ctx,
      w = this.width,
      h = this.height;
    for (const pulse of this.pulses) {
      const progress = Math.min(1, (now - pulse.born) / this.pulseDuration());
      const ease = 1 - (1 - progress) ** 2;
      c.save();
      c.translate(w * 0.5, h * 0.5);
      c.globalAlpha = Math.sin(progress * Math.PI) * 0.2;
      c.strokeStyle =
        this.colors[
          GENRES[this.genre].colors[pulse.accent === "snare" ? 1 : 0]
        ];
      c.lineWidth = Math.max(1.5, Math.min(w, h) * 0.003);
      if (this.genre === "bossa-nova") {
        c.rotate(Math.sin(ease * 2 + pulse.phase * Math.PI) * 0.14);
        for (let i = 1; i <= 4; i++) {
          c.beginPath();
          c.ellipse(
            0,
            h * 0.12 * Math.sin(ease * 3),
            (w * (0.15 + ease * 0.6) * i) / 4,
            (h * (0.12 + ease * 0.38) * i) / 4,
            0,
            0,
            Math.PI * 2,
          );
          c.stroke();
        }
      } else if (this.genre === "liquid-funk") {
        for (let row = -2; row <= 2; row++) {
          c.beginPath();
          for (let i = 0; i <= 64; i++) {
            const x = (i / 64 - 0.5) * w;
            const y =
              Math.sin(i / 12 + ease * 5 + pulse.phase * 3) * h * 0.2 +
              row * h * 0.12;
            if (!i) c.moveTo(x, y);
            else c.lineTo(x, y);
          }
          c.stroke();
        }
      } else {
        const radius = Math.hypot(w, h) * (0.12 + ease * 0.5);
        for (let i = 1; i <= 4; i++) {
          c.beginPath();
          c.arc(
            0,
            0,
            (radius * i) / 4,
            pulse.phase,
            pulse.phase + Math.PI * (this.genre === "dub-techno" ? 1.7 : 2),
          );
          c.stroke();
        }
      }
      c.restore();
    }
  }
  private polygon(sides: number, radius: number, angle = 0) {
    const c = this.ctx;
    c.beginPath();
    for (let i = 0; i <= sides; i++) {
      const a = angle + (i / sides) * Math.PI * 2;
      if (i === 0) c.moveTo(Math.cos(a) * radius, Math.sin(a) * radius);
      else c.lineTo(Math.cos(a) * radius, Math.sin(a) * radius);
    }
    c.stroke();
  }
  private paint(now: number) {
    const c = this.ctx,
      w = this.width,
      h = this.height;
    const diagonal = Math.hypot(w, h);
    c.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    c.globalAlpha = 1;
    c.fillStyle = this.washFrom;
    c.fillRect(0, 0, w, h);
    const washProgress = Math.min(1, Math.max(0, (now - this.washBorn) / 1800));
    c.globalAlpha = washProgress * washProgress * (3 - 2 * washProgress);
    c.fillStyle = this.washTo;
    c.fillRect(0, 0, w, h);
    c.globalAlpha = 1;
    this.paintBacking(now);
    // Intentionally no grid, ticks or idle ornament. The sound map is invisible.
    for (const burst of this.bursts) {
      const still = this.motion.matches;
      const progress = still
        ? 0.3
        : Math.min(1, Math.max(0, (now - burst.born) / burst.duration));
      const ease = 1 - (1 - progress) ** 2;
      const expansion =
        burst.motif === 0 ? 0.18 + ease * 0.8 : 0.06 + ease * 0.92;
      const radius = still
        ? Math.min(w, h) * 0.22
        : diagonal * expansion * burst.scale;
      const span = still ? radius : diagonal;
      // Compose across the whole stage instead of drawing small stamps in cells.
      const centeredRipple = !still && burst.motif === 0;
      const x = still
        ? burst.x * w
        : centeredRipple
          ? w * 0.5
          : (0.5 + (burst.x - 0.5) * 0.25) * w;
      const y = still
        ? burst.y * h
        : centeredRipple
          ? h * 0.5
          : (0.5 + (burst.y - 0.5) * 0.25) * h;
      c.save();
      c.translate(x, y);
      c.rotate(
        centeredRipple ? 0 : burst.angle + (still ? 0 : ease * burst.spin),
      );
      c.strokeStyle = c.fillStyle =
        this.colors[GENRES[this.genre].colors[burst.color]];
      const envelope = still
        ? 0.55
        : Math.min(1, progress / 0.09) *
          (1 - progress) ** (burst.motif === 0 ? 0.65 : 1.25) *
          0.85;
      c.globalAlpha = envelope;
      c.lineWidth = Math.max(2, Math.min(w, h) * 0.005) * (1 - progress * 0.5);
      switch (burst.motif) {
        case 0: // Ripples sweep from the center all the way through the edges.
          if (centeredRipple) {
            c.beginPath();
            c.ellipse(0, 0, w * 0.46, h * 0.46, 0, 0, Math.PI * 2);
            c.stroke();
          }
          for (let i = 1; i <= 5; i++) {
            c.beginPath();
            c.arc(0, 0, (radius * i) / 5, 0, Math.PI * 2);
            c.stroke();
          }
          break;
        case 1: // A rotating triangular portal, with a translucent leading face.
          for (let i = 0; i < 5; i++) {
            this.polygon(3, radius * (1 - i * 0.17), i * 0.19 + ease * 0.4);
            if (i === 0) {
              c.globalAlpha = envelope * 0.08;
              c.fill();
              c.globalAlpha = envelope;
            }
          }
          break;
        case 2: // Full-stage radial fan with long rays and a growing central halo.
          for (let i = 0; i < 24; i++) {
            c.rotate(Math.PI / 12);
            c.beginPath();
            c.moveTo(radius * 0.12, 0);
            c.lineTo(span, 0);
            c.stroke();
          }
          this.polygon(12, radius * 0.17);
          break;
        case 3: // Wide flowing ribbons crossing the entire stage.
          for (let j = -3; j <= 3; j++) {
            c.beginPath();
            for (let i = 0; i <= 64; i++) {
              const px = (i / 32 - 1) * span;
              const py =
                Math.sin(i / 10 + ease * 6 + j * 0.28) * radius * 0.26 +
                j * span * 0.045;
              if (i === 0) c.moveTo(px, py);
              else c.lineTo(px, py);
            }
            c.stroke();
          }
          break;
        case 4: // An iris of large sweeping arcs and orbiting satellites.
          for (let i = 0; i < 6; i++) {
            const a = (i * Math.PI) / 3 + ease;
            c.lineWidth = Math.max(3, radius * 0.024);
            c.beginPath();
            c.arc(0, 0, radius * 0.55, a, a + 0.7);
            c.stroke();
            c.beginPath();
            c.arc(
              Math.cos(a) * radius * 0.7,
              Math.sin(a) * radius * 0.7,
              Math.max(2, radius * 0.018),
              0,
              Math.PI * 2,
            );
            c.fill();
          }
          break;
        case 5: // Broad diagonal bands travel from one edge to the other.
          for (let i = -2; i <= 2; i++) {
            const py = (ease * 1.6 - 0.8) * span + i * span * 0.22;
            c.globalAlpha = envelope * 0.18;
            c.fillRect(-span, py, span * 2, span * 0.055);
            c.globalAlpha = envelope;
            c.beginPath();
            c.moveTo(-span, py);
            c.lineTo(span, py);
            c.stroke();
          }
          break;
        case 6: // Kaleidoscopic diamonds, no lattice or tiled grid.
          for (let i = 0; i < 7; i++) {
            this.polygon(4, radius * (1 - i * 0.125), i * 0.13 - ease * 0.3);
          }
          break;
        case 7: // A widescreen meteor shower, not short local dashes.
          for (let i = -5; i <= 5; i++) {
            const py = i * span * 0.09;
            const head = (((ease * 2 + i * 0.11) % 2) - 1) * span;
            c.beginPath();
            c.moveTo(head - span * 0.55, py);
            c.lineTo(head, py);
            c.stroke();
            c.beginPath();
            c.arc(head, py, Math.max(2, span * 0.004), 0, Math.PI * 2);
            c.fill();
          }
          break;
        case 8: // Confetti in a spiralling fountain, alternating solid and hollow.
          for (let i = 0; i < 18; i++) {
            const a = i * 2.4 + burst.seed;
            const reach = radius * (0.25 + (i % 5) * 0.17);
            c.save();
            c.translate(Math.cos(a) * reach, Math.sin(a) * reach);
            c.rotate(a + ease * 2);
            this.polygon(i % 2 ? 4 : 3, span * (0.009 + (i % 3) * 0.006));
            if (i % 3 === 0) c.fill();
            c.restore();
          }
          break;
        case 9: // Broken vinyl discs: broad sectors instead of thin outline rings.
          for (let i = 0; i < 5; i++) {
            c.beginPath();
            const a = i * Math.PI * 0.4 + burst.seed;
            c.arc(0, 0, radius * 0.75, a, a + 0.9);
            c.arc(0, 0, radius * 0.35, a + 0.9, a, true);
            c.closePath();
            c.globalAlpha = envelope * 0.22;
            c.fill();
            c.globalAlpha = envelope;
            c.stroke();
          }
          break;
        case 10: // Petals unfold across the stage with a warm, swaying rhythm.
          for (let i = 0; i < 7; i++) {
            c.save();
            c.rotate((i * Math.PI * 2) / 7 + Math.sin(ease * 3) * 0.2);
            c.beginPath();
            c.ellipse(
              radius * 0.42,
              0,
              radius * 0.5,
              radius * 0.13,
              0,
              0,
              Math.PI * 2,
            );
            c.globalAlpha = envelope * 0.18;
            c.fill();
            c.globalAlpha = envelope;
            c.stroke();
            c.restore();
          }
          break;
        case 11: // Large dancing dots arc outwards rather than occupying a grid.
          for (let i = 0; i < 12; i++) {
            const a = i * 2.4 + burst.seed + ease;
            const reach = radius * (0.25 + (i % 4) * 0.23);
            c.beginPath();
            c.arc(
              Math.cos(a) * reach,
              Math.sin(a) * reach,
              span * (0.015 + (i % 3) * 0.009),
              0,
              Math.PI * 2,
            );
            c.globalAlpha = envelope * (i % 2 ? 0.7 : 0.25);
            c.fill();
          }
          break;
        case 12: // Elastic fluid contour with filled pools and nested wavefronts.
          for (let j = 0; j < 4; j++) {
            c.beginPath();
            for (let i = 0; i <= 72; i++) {
              const a = (i * Math.PI * 2) / 72;
              const reach =
                radius *
                (0.85 - j * 0.16) *
                (1 + 0.12 * Math.sin(a * 5 + ease * 7 + burst.seed));
              if (!i) c.moveTo(Math.cos(a) * reach, Math.sin(a) * reach);
              else c.lineTo(Math.cos(a) * reach, Math.sin(a) * reach);
            }
            c.closePath();
            if (!j) {
              c.globalAlpha = envelope * 0.16;
              c.fill();
            }
            c.globalAlpha = envelope;
            c.stroke();
          }
          break;
      }
      c.restore();
    }
    this.canvas.dataset.activeShapes = String(this.bursts.length);
    this.canvas.dataset.ambientShapes = String(this.pulses.length);
    this.canvas.dataset.genre = this.genre;
    this.canvas.dataset.frames = String(
      Number(this.canvas.dataset.frames ?? 0) + 1,
    );
    this.canvas.dataset.reducedMotion = String(this.motion.matches);
  }
  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    if (!enabled) this.clear();
  }
  clear() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    clearTimeout(this.expiry);
    this.bursts = [];
    this.pulses = [];
    this.washFrom = this.washTo = this.background;
    this.washBorn = -Infinity;
    this.washIndex = -1;
    this.serial = 0;
    if (!this.dead) this.paint(performance.now());
  }
  dispose() {
    this.clear();
    this.dead = true;
    cancelAnimationFrame(this.resizeFrame);
    this.observer.disconnect();
    this.motion.removeEventListener("change", this.motionChange);
  }
}
