// Paper puppet engine for the animation page. Plain JavaScript, no dependencies.
// It loads a rig (bones, layers and images), poses it, and draws it on a canvas:
// a jointed walk with the legs solved from the foot positions, a six-frame flip-book walk,
// springs for the skirt and hair ends, face parts that fade in, blinking, and one paper
// outline around the whole figure. It can also draw the bones over the figure.
(function (global) {
  'use strict';

  const JOINTS = [
    'hips', 'belly', 'torso', 'head', 'skirt', 'tote',
    'upperarm_near', 'forearm_near', 'hand_near',
    'upperarm_far', 'forearm_far', 'hand_far',
    'thigh_near', 'shin_near', 'foot_near',
    'thigh_far', 'shin_far', 'foot_far',
  ];

  const PAPER = '#fffaf0';
  const DEFAULT_BOX = { x: -340, y: -640, w: 680, h: 700 };

  const FACE_PARTS = {
    brows: ['default', 'raised', 'sad', 'angry'],
    eyes: ['default', 'happy', 'squint', 'wide', 'closed'],
    mouth: ['default', 'neutral', 'grin', 'open', 'frown', 'talk', 'say'],
    blush: ['off', 'on'],
  };

  const EXPRESSIONS = {
    default: { label: 'Default', parts: {} },
    happy: { label: 'Happy', parts: { eyes: 'happy', mouth: 'grin' } },
    amused: { label: 'Amused', parts: { eyes: 'squint', mouth: 'grin' } },
    surprised: { label: 'Surprised', parts: { brows: 'raised', eyes: 'wide', mouth: 'open' } },
    shy: { label: 'Shy', parts: { brows: 'sad', blush: 'on' } },
    flustered: { label: 'Flustered', parts: { brows: 'raised', eyes: 'wide', mouth: 'open', blush: 'on' } },
    content: { label: 'Content', parts: { eyes: 'happy', blush: 'on' } },
    sceptical: { label: 'Sceptical', parts: { brows: 'raised', eyes: 'squint', mouth: 'neutral' } },
    sad: { label: 'Sad', parts: { brows: 'sad', mouth: 'frown' } },
    worried: { label: 'Worried', parts: { brows: 'sad', eyes: 'wide', mouth: 'neutral' } },
    angry: { label: 'Angry', parts: { brows: 'angry', eyes: 'squint', mouth: 'frown' } },
    'eyes-closed': { label: 'Eyes closed', parts: { eyes: 'closed', mouth: 'neutral' } },
  };

  /** Text-to-viseme mapper for live lip-sync. */
  function shapeOf(ch) {
    if (!ch || /[mbpMBP\s.,!?;:'"…-]/.test(ch)) return 'shut';
    if (/[aouAOU]/.test(ch)) return 'open';
    return 'mid';
  }

  // 2D affine matrix [a, b, c, d, e, f]
  function mul(m, n) {
    return [
      m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
      m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
      m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
    ];
  }

  function rotAbout(deg, pivot) {
    const r = (deg * Math.PI) / 180;
    const c = Math.cos(r);
    const s = Math.sin(r);
    const px = pivot[0];
    const py = pivot[1];
    return [c, s, -s, c, px - c * px + s * py, py - s * px - c * py];
  }

  function translate(x, y) {
    return [1, 0, 0, 1, x, y];
  }

  function applyPt(m, p) {
    return [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]];
  }

  class PaperPuppet {
    /**
     * @param {HTMLCanvasElement} canvas
     * @param {object} [opts]
     * @param {number} [opts.figureHeight=560]
     * @param {{x:number,y:number,w:number,h:number}} [opts.box]
     * @param {boolean} [opts.paperEdge=true]
     */
    constructor(canvas, opts) {
      opts = opts || {};
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.figureHeight = opts.figureHeight || 560;
      this.box = opts.box || DEFAULT_BOX;
      this.paperEdge = opts.paperEdge !== false;

      this.fig = document.createElement('canvas');
      this.tint = document.createElement('canvas');
      this.res = 1;

      this.rig = null;
      this.layers = [];
      this.bones = new Map();
      this.ang = {};
      for (const j of JOINTS) this.ang[j] = 0;

      // Default clothed standing state (tote bag off by default, can be toggled)
      this.hidden = new Set(['bag']);
      this.walkStyle = 'rig'; // 'rig' (procedural profile IK) | 'frames' (6-frame flip-book)
      this.pDrop = 0;
      this.walkFrames = 0;
      this.only = null;

      this.face = { brows: 'default', eyes: 'default', mouth: 'default', blush: 'off' };
      this.faceAlpha = new Map();
      this.faceSnap = new Set();
      this.headNod = 0;

      this.blinkIn = 2.1;
      this.blinking = false;
      this.autoBlink = true;

      this.springs = { skirt: { x: 0, v: 0 }, hair: { x: 0, v: 0 } };
      this.lastFlipSign = 1;
      this.swayCanvas = new Map();

      this.root = { x: 0, y: 0 };
      this.t = 0;
      this.walkPhase = 0;
      this.flip = 1;
      this.scale = 1;
      this.showBones = false;
      this.lastWorldBones = new Map();

      this.setResolution(1);
    }

    get ready() {
      return !!this.rig;
    }

    async load(rigUrl) {
      const res = await fetch(rigUrl);
      if (!res.ok) throw new Error('Failed to load rig at ' + rigUrl);
      const rig = await res.json();
      const base = rigUrl.slice(0, rigUrl.lastIndexOf('/') + 1);

      this.bones.clear();
      this.layers.length = 0;
      for (const b of rig.bones) this.bones.set(b.id, b);

      const sorted = [...rig.layers].sort((a, b) => a.z - b.z);
      await Promise.all(
        sorted.map((def) => {
          const img = new Image();
          img.decoding = 'async';
          img.src = base + def.file;
          this.layers.push({ def, img });
          return img.decode().catch(() => {});
        })
      );

      const top = Math.min(...rig.layers.map((l) => l.at[1]));
      this.scale = this.figureHeight / (rig.feet[1] - top);
      this.walkFrames = rig.walk ? rig.layers.filter((l) => l.id.startsWith('walk_')).length : 0;

      for (const l of rig.layers) {
        if (l.id.startsWith('walk_') && l.group) {
          this.hidden.add(l.group);
        }
      }
      if (rig.profile) this.hidden.add('profile');

      this.rig = rig;
      return this;
    }

    setResolution(r) {
      const B = this.box;
      this.res = Math.max(0.5, Math.min(3, r));
      const w = Math.round(B.w * this.res);
      const h = Math.round(B.h * this.res);
      if (this.canvas.width !== w || this.canvas.height !== h) {
        for (const c of [this.canvas, this.fig, this.tint]) {
          c.width = w;
          c.height = h;
        }
      }
    }

    /** Fit internal backing store to CSS contained size * DPR (never distorted). */
    fitToDisplay() {
      const rect = this.canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cssScale = Math.min(rect.width / this.box.w, rect.height / this.box.h);
      const r = cssScale * dpr;
      if (Math.abs(r - this.res) > 0.04) this.setResolution(r);
    }

    blink() {
      if (!this.blinking) this.blinkIn = 0;
    }

    setExpression(name, triggerBlink) {
      const preset = EXPRESSIONS[name];
      if (!preset) return;
      const prevKey = `${this.face.brows}/${this.face.eyes}/${this.face.blush}`;
      this.face = {
        brows: preset.parts.brows || 'default',
        eyes: preset.parts.eyes || 'default',
        mouth: preset.parts.mouth || 'default',
        blush: preset.parts.blush || 'off',
      };
      const nextKey = `${this.face.brows}/${this.face.eyes}/${this.face.blush}`;
      if (triggerBlink !== false && prevKey !== nextKey && this.face.eyes === 'default') {
        this.blink();
      }
    }

    setFacePart(part, state) {
      if (!FACE_PARTS[part] || !FACE_PARTS[part].includes(state)) return;
      this.face[part] = state;
    }

    setBagVisible(on) {
      if (on) this.hidden.delete('bag');
      else this.hidden.add('bag');
    }

    /**
     * Advance animation and render one frame.
     * @param {number} dt seconds
     * @param {{walking:boolean, running?:boolean, walkSpeed:number, facing:1|-1}} inp
     */
    update(dt, inp) {
      if (!this.rig) return;
      this.t += dt;
      const t = this.t;
      const tgt = {};
      for (const j of JOINTS) tgt[j] = 0;
      let rx = 0;
      let ry = 0;
      let rate = 10;

      const breathe = Math.sin(t * 2.1);
      const sway = Math.sin(t * 0.7);

      const profileWalk = !!(
        inp.walking && this.rig.profile &&
        (this.walkStyle === 'rig' || !this.walkFrames)
      );
      const frameWalk = !!(
        !profileWalk && inp.walking && this.walkFrames
      );

      if (profileWalk) {
        this.walkProfile(inp, dt);
        rate = 30;
      } else if (frameWalk) {
        const stepWorld = this.rig.walk.step * this.scale;
        this.walkPhase += (inp.walkSpeed / stepWorld) * Math.PI * dt;
        rate = 30;
      } else {
        // Standing idle with subtle breathing and weight sway
        tgt.torso = breathe * 0.5 + sway * 0.6;
        tgt.head = sway * 1.8 + Math.sin(t * 0.31) * 2 + this.headNod;
        tgt.upperarm_near = 3 + breathe * 1.5;
        tgt.forearm_near = -7;
        tgt.upperarm_far = -2 + breathe;
        tgt.forearm_far = -7;
        tgt.thigh_near = -2 + sway * 0.6;
        tgt.thigh_far = 2;
        tgt.shin_near = 2;
        tgt.shin_far = 1;
        tgt.skirt = sway;
        tgt.tote = sway * 2;
        ry = breathe * 2.5;
        rate = 9;
      }

      this.only = null;
      if (profileWalk) {
        this.only = 'profile';
      } else if (frameWalk) {
        const w = this.rig.walk;
        const at = this.walkPhase / Math.PI;
        const n = ((Math.floor(at) % w.steps.length) + w.steps.length) % w.steps.length;
        const gone = (at - Math.floor(at)) * w.step;
        const entry = w.steps[n].find((f) => gone < f.until) || w.steps[(n + 1) % w.steps.length][0];
        this.only = 'walk' + entry.frame;
      }
      if (this.only) {
        for (const j of JOINTS) tgt[j] = 0;
      }

      // Feet stay level with the floor
      tgt.foot_near = -(tgt.thigh_near + tgt.shin_near);
      tgt.foot_far = -(tgt.thigh_far + tgt.shin_far);

      // Ball-jointed trunk split: hips -> belly (45%) + ribs/torso (55%)
      if (this.bones.has('belly')) {
        tgt.belly = tgt.torso * 0.45;
        tgt.torso = tgt.torso * 0.55;
      }

      const k = 1 - Math.exp(-dt * rate);
      for (const j of JOINTS) this.ang[j] += (tgt[j] - this.ang[j]) * k;
      this.root.x += (rx - this.root.x) * k;
      if (profileWalk) this.root.y = this.pDrop;
      else this.root.y += (ry - this.root.y) * k;

      // Secondary spring physics (skirt hem & hair ends)
      const fs = Math.sign(this.flip || 1);
      if (fs !== this.lastFlipSign) {
        for (const sp of Object.values(this.springs)) {
          sp.x = -sp.x;
          sp.v = -sp.v;
        }
        this.lastFlipSign = fs;
      }
      const speed = inp.walking ? inp.walkSpeed : 0;
      const steps = this.walkPhase / Math.PI;
      const SPRING = {
        skirt: { w: 8, z: 0.3, drag: 0.028, swish: 2.5 },
        hair: { w: 10, z: 0.25, drag: 0.022, swish: 1.5 },
      };
      for (const id of Object.keys(this.springs)) {
        const sp = this.springs[id];
        const c = SPRING[id];
        const target = -c.drag * speed + (inp.walking ? c.swish * (speed / 300) * Math.sin(2 * Math.PI * steps) : 0);
        const h = Math.min(dt, 1 / 30);
        for (let st = 0; st < dt - 1e-9; st += h) {
          const step = Math.min(h, dt - st);
          sp.v += (c.w * c.w * (target - sp.x) - 2 * c.z * c.w * sp.v) * step;
          sp.x += sp.v * step;
        }
      }

      // Face part crossfades (or snap for lip-sync)
      for (const item of this.layers) {
        const def = item.def;
        if (!def.face) continue;
        const [part, state] = def.face.split(':');
        const want = this.face[part] === state ? 1 : 0;
        const now = this.faceAlpha.get(def.id) || 0;
        this.faceAlpha.set(def.id, this.faceSnap.has(part) ? want : now + (want - now) * Math.min(1, dt * 14));
      }

      // Natural blinking timer
      if (this.autoBlink || this.blinking || this.blinkIn <= 0) {
        this.blinkIn -= dt;
        if (this.blinkIn <= 0) {
          if (this.blinking) {
            this.blinking = false;
            this.blinkIn = Math.random() < 0.18 ? 0.16 : 2.4 + Math.random() * 3.6;
          } else if (this.autoBlink || this.blinkIn <= -1e-6 || this.blinkIn === 0) {
            this.blinking = true;
            this.blinkIn = 0.13;
          }
        }
      }

      this.flip = inp.facing;
      this.pose();
    }

    /** Jointed profile walk (Catmull-Rom ankle curve + 2-bone leg IK). */
    walkProfile(inp, dt) {
      const pf = this.rig.profile;
      const LEG = [
        [222.5, 621.6, pf.footRest],
        [-15, 636.6, 0],
        [-294.6, 585, 30],
        [-145, 484.6, 65],
      ];
      const ARM = { near: [17.5, -7], far: [-33.4, -5.6] };
      const STEP = LEG[0][0] - LEG[2][0] + (pf.ball - pf.heel) * 0.7;
      this.walkPhase += (inp.walkSpeed / this.scale / STEP) * Math.PI * dt;
      const u = (((this.walkPhase / (2 * Math.PI)) % 1) + 1) % 1;
      const swing = (1 - Math.cos(2 * Math.PI * u)) / 2;

      const hipJ = this.bones.get('p_thigh_near').pivot;
      const kneeJ = this.bones.get('p_shin_near').pivot;
      const ankJ = this.bones.get('p_foot_near').pivot;
      const reach = (Math.hypot(kneeJ[0] - hipJ[0], kneeJ[1] - hipJ[1]) +
        Math.hypot(ankJ[0] - kneeJ[0], ankJ[1] - kneeJ[1])) * 0.994;

      const through = (v, k) => {
        const f = v * 4;
        const i = Math.floor(f);
        const t = f - i;
        const p = (n) => LEG[(((i + n) % 4) + 4) % 4][k];
        const a = p(-1), b = p(0), c = p(1), d = p(2);
        return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
      };

      const grounded = [u, (u + 0.5) % 1].filter((v) => v <= 0.5);
      const need = Math.max(
        ...grounded.map((v) => {
          const x = through(v, 0);
          return through(v, 1) - Math.sqrt(Math.max(1, reach * reach - x * x));
        })
      );
      this.pDrop += (need - this.pDrop) * (1 - Math.exp(-dt * 30));

      for (const [side, off] of [['near', 0], ['far', 0.5]]) {
        const v = (u + off) % 1;
        const leg = this.solveLeg('p_thigh_' + side, 'p_shin_' + side, 'p_foot_' + side, through(v, 0), through(v, 1) - this.pDrop);
        if (!leg) continue;
        this.ang['p_thigh_' + side] = leg.thigh;
        this.ang['p_shin_' + side] = leg.shin;
        this.ang['p_foot_' + side] = through(v, 2) - pf.footRest - leg.thigh - leg.shin;
        this.ang['p_arm_' + side] = ARM[side][0] + (ARM[side][1] - ARM[side][0]) * swing - pf.armRest;
      }
      this.ang.p_torso = this.ang.p_head = this.ang.p_hips = 0;
    }

    solveLeg(hipId, kneeId, ankleId, x, y) {
      const H = this.bones.get(hipId) && this.bones.get(hipId).pivot;
      const K = this.bones.get(kneeId) && this.bones.get(kneeId).pivot;
      const A = this.bones.get(ankleId) && this.bones.get(ankleId).pivot;
      if (!H || !K || !A) return null;

      const l1 = Math.hypot(K[0] - H[0], K[1] - H[1]);
      const l2 = Math.hypot(A[0] - K[0], A[1] - K[1]);
      const d = Math.min(Math.hypot(x, y), (l1 + l2) * 0.9995);
      const dir = Math.atan2(x, y);
      const atHip = Math.acos(Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))));
      const atKnee = Math.acos(Math.max(-1, Math.min(1, (l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2))));
      const thighDir = dir + atHip;
      const shinDir = thighDir - (Math.PI - atKnee);
      const thighRest = Math.atan2(K[0] - H[0], K[1] - H[1]);
      const shinRest = Math.atan2(A[0] - K[0], A[1] - K[1]);
      const deg = 180 / Math.PI;
      const thigh = -(thighDir - thighRest) * deg;
      return { thigh, shin: -(shinDir - shinRest) * deg - thigh };
    }

    pose() {
      const rig = this.rig;
      const world = new Map();
      const rootM = translate(this.root.x, this.root.y);
      const resolve = (b) => {
        const done = world.get(b.id);
        if (done) return done;
        const parentM = b.parent && this.bones.has(b.parent) ? resolve(this.bones.get(b.parent)) : rootM;
        const m = mul(parentM, rotAbout(this.ang[b.id] || 0, b.pivot));
        world.set(b.id, m);
        return m;
      };

      const fx = rig.feet[0];
      const fy = rig.feet[1];
      const flip = Math.abs(this.flip) < 0.06 ? 0.06 * Math.sign(this.flip || 1) : this.flip;
      const r = this.res;
      const B = this.box;
      const base = mul(
        [r, 0, 0, r, -B.x * r, -B.y * r],
        mul([flip * this.scale, 0, 0, this.scale, 0, 0], translate(-fx, -fy))
      );

      const W = this.fig.width;
      const H = this.fig.height;
      const f = this.fig.getContext('2d');
      f.setTransform(1, 0, 0, 1, 0, 0);
      f.clearRect(0, 0, W, H);

      const activeBoneIds = new Set();

      for (const item of this.layers) {
        const def = item.def;
        const img = item.img;
        if (!img.complete || !img.naturalWidth) continue;
        if (def.blink && !(this.face.eyes === 'closed' || (this.blinking && this.face.eyes === 'default'))) continue;
        const fa = def.face ? (this.faceAlpha.get(def.id) || 0) : 1;
        if (fa < 0.01) continue;
        if (this.only) {
          if (def.group !== this.only) continue;
        } else if (def.group && def.group.split(' ').some((g) => this.hidden.has(g))) {
          continue;
        }

        const bone = this.bones.get(def.bone);
        if (bone) activeBoneIds.add(bone.id);
        const m = mul(base, bone ? resolve(bone) : rootM);
        f.globalAlpha = fa;
        f.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
        const sc = def.scale || 1;
        const bent = def.sway ? this.bend(def, img, sc) : null;
        if (bent) {
          f.drawImage(bent.canvas, def.at[0] - bent.margin * sc, def.at[1], bent.canvas.width * sc, bent.canvas.height * sc);
        } else if (def.scale) {
          f.drawImage(img, def.at[0], def.at[1], img.naturalWidth * def.scale, img.naturalHeight * def.scale);
        } else {
          f.drawImage(img, def.at[0], def.at[1]);
        }
        f.globalAlpha = 1;
      }

      const ctx = this.ctx;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, W, H);

      if (this.paperEdge) {
        const tc = this.tint.getContext('2d');
        tc.globalCompositeOperation = 'copy';
        tc.drawImage(this.fig, 0, 0);
        tc.globalCompositeOperation = 'source-in';
        tc.fillStyle = PAPER;
        tc.fillRect(0, 0, W, H);
        tc.globalCompositeOperation = 'source-over';

        const e = 2.2 * r;
        const offsets = [
          [e, 0], [-e, 0], [0, e], [0, -e],
          [e * 0.7, e * 0.7], [-e * 0.7, e * 0.7],
          [e * 0.7, -e * 0.7], [-e * 0.7, -e * 0.7],
        ];
        for (const [dx, dy] of offsets) {
          ctx.drawImage(this.tint, dx, dy);
        }
      }
      ctx.drawImage(this.fig, 0, 0);

      if (this.showBones) {
        this.drawBonesOverlay(ctx, base, world, activeBoneIds, r);
      }
    }

    drawBonesOverlay(ctx, base, world, activeBoneIds, r) {
      // Include ancestor bones of all active bones
      const shown = new Set(activeBoneIds);
      let added = true;
      while (added) {
        added = false;
        for (const id of [...shown]) {
          const b = this.bones.get(id);
          if (b && b.parent && this.bones.has(b.parent) && !shown.has(b.parent)) {
            shown.add(b.parent);
            added = true;
          }
        }
      }

      // Skip skeleton overlay on pure flip-book frames (where there's only 1 root bone)
      if (this.only && this.only.startsWith('walk')) return;

      const pts = new Map();
      for (const id of shown) {
        const b = this.bones.get(id);
        const m = world.get(id);
        if (!b || !m) continue;
        pts.set(id, applyPt(mul(base, m), b.pivot));
      }

      ctx.save();
      ctx.lineWidth = Math.max(1.5, 2 * r);
      ctx.lineCap = 'round';

      // Draw bone links
      for (const id of shown) {
        const b = this.bones.get(id);
        if (!b || !b.parent) continue;
        const p1 = pts.get(b.parent);
        const p2 = pts.get(id);
        if (!p1 || !p2) continue;
        ctx.strokeStyle = 'rgba(18, 17, 16, 0.75)';
        ctx.beginPath();
        ctx.moveTo(p1[0], p1[1]);
        ctx.lineTo(p2[0], p2[1]);
        ctx.stroke();

        ctx.strokeStyle = '#ff6b4a';
        ctx.lineWidth = Math.max(1.2, 1.5 * r);
        ctx.beginPath();
        ctx.moveTo(p1[0], p1[1]);
        ctx.lineTo(p2[0], p2[1]);
        ctx.stroke();
      }

      // Draw joint pivots
      for (const [id, pt] of pts.entries()) {
        const radius = Math.max(3.5, 4.5 * r);
        ctx.fillStyle = '#121110';
        ctx.beginPath();
        ctx.arc(pt[0], pt[1], radius + 1.2 * r, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = id.includes('foot') || id.includes('shin') || id.includes('thigh') ? '#ffd166' : '#ff6b4a';
        ctx.beginPath();
        ctx.arc(pt[0], pt[1], radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    bend(def, img, scale) {
      const sw = def.sway;
      const x = (((this.springs[sw.spring] && this.springs[sw.spring].x) || 0) * sw.gain) / scale;
      if (Math.abs(x) < 0.05) return null;
      const margin = Math.ceil(Math.abs(x)) + 2;
      let c = this.swayCanvas.get(def.id);
      const W = img.naturalWidth + 2 * margin;
      const H = img.naturalHeight;
      if (!c) {
        c = document.createElement('canvas');
        this.swayCanvas.set(def.id, c);
      }
      if (c.width !== W || c.height !== H) {
        c.width = W;
        c.height = H;
      }
      const g = c.getContext('2d');
      g.clearRect(0, 0, W, H);
      const ROWS = 2;
      for (let y = 0; y < H; y += ROWS) {
        const rh = Math.min(ROWS, H - y);
        const t = Math.min(1, Math.max(0, (y + rh / 2 - sw.top) / Math.max(1, sw.bottom - sw.top)));
        g.drawImage(img, 0, y, img.naturalWidth, rh, margin + x * Math.pow(t, 1.5), y, img.naturalWidth, rh);
      }
      return { canvas: c, margin };
    }
  }

  global.PaperPuppet = PaperPuppet;
  global.PUPPET_EXPRESSIONS = EXPRESSIONS;
  global.PUPPET_FACE_PARTS = FACE_PARTS;
  global.puppetLipShape = shapeOf;
})(window);
