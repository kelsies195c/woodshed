// Woodshed demo film. Woodshed's own look: a warm rosewood backdrop with faint grain, the app's fonts (Young
// Serif for display, Atkinson Hyperlegible Next for text) and its brass accent. The real app (CDP screencast at 2x,
// never mocked up) is shown as cropped floating cards; each card has a camera (crop rect + zoom keyframes) that
// eases between framings. Nothing is sped up. The soundtrack is the app's own audio engine (mix.py). Timeline
// and voice cues: timeline.json (make_timeline.py).
import React from 'react';
import {AbsoluteFill, Easing, OffthreadVideo, Sequence, continueRender, delayRender, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import TL from './timeline-v3.json';

export const FPS = TL.fps;
export const W = 1920;
export const H = 1080;
export const STORY_FRAMES_V3 = Math.round(TL.duration * FPS);
const fr = (s: number) => Math.round(s * FPS);
const CLAMP = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const;
const OUT = Easing.bezier(0.16, 1, 0.3, 1);
const IN = Easing.bezier(0.5, 0, 0.75, 0);
const INOUT = Easing.bezier(0.45, 0, 0.25, 1);

const C = {
	pitch: '#1b1310',
	pitch2: '#2a1d17',
	ink: '#f0e3cf',
	soft: '#c3b29b',
	muted: '#8f7e69',
	live: '#e6aa45',
	liveInk: '#2b1a05',
	jade: '#6ccf95',
};
const DISPLAY = '"Young Serif", serif';
const BODY = '"Atkinson Hyperlegible Next", sans-serif';

// ---------------------------------------------------------------- fonts
const FONTS: [string, string, string][] = [
	['Young Serif', 'fonts/young-serif.woff2', '400'],
	['Atkinson Hyperlegible Next', 'fonts/atkinson.woff2', '200 800'],
];
let fontsLoading: Promise<void> | null = null;
const useFonts = () => {
	const [handle] = React.useState(() => delayRender('fonts'));
	React.useEffect(() => {
		fontsLoading =
			fontsLoading ??
			Promise.all(
				FONTS.map(([family, file, weight]) =>
					new FontFace(family, `url(${staticFile(file)})`, {weight}).load().then((f) => {
						document.fonts.add(f);
					}),
				),
			).then(() => undefined);
		fontsLoading.then(() => continueRender(handle));
	}, [handle]);
};

// ---------------------------------------------------------------- beats and time
type Seg = [number, number, number];
type BeatName = keyof typeof TL.beats;
const B = (name: BeatName) => TL.beats[name] as unknown as {at: number; take: string; segs: Seg[]};
const beatDur = (name: BeatName) => B(name).segs.reduce((n, [a, b, r]) => n + (b - a) / r, 0);
/** Film time of a source time inside a beat. */
const ft = (name: BeatName, src: number) => {
	const {at, segs} = B(name);
	let acc = at;
	for (const [a, b, r] of segs) {
		if (src <= b) return acc + Math.max(0, src - a) / r;
		acc += (b - a) / r;
	}
	return acc;
};

const blurInOut = (f: number, a: number, b: number, o: {inDur?: number; outDur?: number; blur?: number; rise?: number} = {}) => {
	const {inDur = 12, outDur = 10, blur = 16, rise = 10} = o;
	const pin = interpolate(f, [a, a + inDur], [0, 1], {...CLAMP, easing: OUT});
	const pout = interpolate(f, [b - outDur, b], [0, 1], {...CLAMP, easing: IN});
	return {
		opacity: Math.min(pin * 1.5, 1) * (1 - pout),
		filter: `blur(${(blur * (1 - pin) + blur * pout).toFixed(2)}px)`,
		transform: `translateY(${(rise * (1 - pin)).toFixed(2)}px)`,
	};
};

// ---------------------------------------------------------------- backdrop: a rosewood practice room at night
const Backdrop: React.FC = () => {
	const f = useCurrentFrame();
	const t = f / FPS;
	return (
		<AbsoluteFill style={{background: `linear-gradient(180deg, ${C.pitch2} 0%, ${C.pitch} 70%, #120c0a 100%)`}}>
			<AbsoluteFill
				style={{
					inset: -200,
					transform: `translateX(${(-t * 5).toFixed(2)}px) rotate(-4deg) scale(1.1)`,
					backgroundImage:
						'repeating-linear-gradient(0deg, rgba(240,200,150,0.022) 0 2px, rgba(0,0,0,0) 2px 9px), repeating-linear-gradient(0deg, rgba(0,0,0,0.05) 0 1px, rgba(0,0,0,0) 1px 37px)',
					maskImage: 'radial-gradient(80% 75% at 50% 55%, black 25%, transparent 100%)',
				}}
			/>
			<AbsoluteFill
				style={{
					background: [
						`radial-gradient(40% 48% at ${86 + Math.sin(t / 8) * 3}% ${-6 + Math.cos(t / 7) * 3}%, rgba(230,170,69,0.16), rgba(230,170,69,0) 70%)`,
						`radial-gradient(50% 60% at ${10 + Math.sin(t / 9) * 4}% ${104 + Math.sin(t / 6) * 3}%, rgba(181,109,18,0.14), rgba(181,109,18,0) 72%)`,
						'radial-gradient(120% 90% at 50% 50%, rgba(0,0,0,0) 55%, rgba(0,0,0,0.4) 100%)',
					].join(','),
				}}
			/>
		</AbsoluteFill>
	);
};

// ---------------------------------------------------------------- words
type Word = {w: string; accent?: boolean};
const parse = (line: string): Word[] => line.split(' ').map((w) => (w.startsWith('*') ? {w: w.slice(1), accent: true} : {w}));
const Words: React.FC<{lines: string[]; starts: number[]; end: number; size: number; weight?: number; stagger?: number; color?: string; font?: string; align?: 'center' | 'left'; tracking?: string}> = ({
	lines,
	starts,
	end,
	size,
	weight = 400,
	stagger = 4,
	color = C.ink,
	font = DISPLAY,
	align = 'center',
	tracking = '-0.005em',
}) => {
	const f = useCurrentFrame();
	let k = 0;
	const total = lines.reduce((n, l) => n + parse(l).length, 0);
	return (
		<div style={{fontFamily: font, fontWeight: weight, fontSize: size, letterSpacing: tracking, lineHeight: 1.04, color, textAlign: align}}>
			{lines.map((l, li) => (
				<div key={li} style={{whiteSpace: 'nowrap'}}>
					{parse(l).map((wd, wi, arr) => {
						const i = k++;
						const st = blurInOut(f, starts[li] + wi * stagger, end - (total - i) * 1.2, {inDur: 11, outDur: 9, blur: 16, rise: 0});
						return (
							<span key={wi} style={{display: 'inline-block', marginRight: wi < arr.length - 1 ? '0.24em' : 0, color: wd.accent ? C.live : undefined, ...st}}>
								{wd.w}
							</span>
						);
					})}
				</div>
			))}
		</div>
	);
};

/** One-line caption over the cards. */
const Caption: React.FC<{text: string; a: number; b: number; size?: number}> = ({text, a, b, size = 54}) => {
	const f = useCurrentFrame();
	if (f < fr(a) - 2 || f > fr(b) + 2) return null;
	return (
		<div style={{position: 'absolute', left: 0, right: 0, top: 40, display: 'flex', justifyContent: 'center'}}>
			<Words lines={[text]} starts={[fr(a)]} end={fr(b)} size={size} weight={400} stagger={2} />
		</div>
	);
};

/** Small source note, bottom left. */
const Tag: React.FC<{text: string; a: number; b: number; dot?: string}> = ({text, a, b, dot = C.live}) => {
	const f = useCurrentFrame();
	if (f < fr(a) - 2 || f > fr(b) + 2) return null;
	return (
		<div style={{position: 'absolute', left: 48, bottom: 22, fontFamily: BODY, fontWeight: 500, fontSize: 23, color: C.soft, display: 'flex', alignItems: 'center', gap: 12, ...blurInOut(f, fr(a), fr(b), {blur: 8, rise: 0, inDur: 14, outDur: 10})}}>
			<span style={{width: 10, height: 10, borderRadius: 5, background: dot}} />
			{text}
		</div>
	);
};

/** Model-call counter, top right; `steps` are [film time, count]. */
const Calls: React.FC<{a: number; b: number; steps: [number, number][]; note: string}> = ({a, b, steps, note}) => {
	const f = useCurrentFrame();
	if (f < fr(a) - 2 || f > fr(b) + 2) return null;
	const t = f / FPS;
	let n = steps[0][1];
	let changed = -99;
	for (const [at, v] of steps) if (t >= at) {
		if (v !== n) changed = at;
		n = v;
	}
	const since = t - changed;
	const pop = since >= 0 && since < 0.6 ? Math.sin((since / 0.6) * Math.PI) : 0;
	return (
		<div
			style={{
				position: 'absolute',
				right: 48,
				top: 34,
				display: 'flex',
				alignItems: 'center',
				gap: 16,
				padding: '10px 22px 10px 20px',
				borderRadius: 14,
				background: 'rgba(20,12,9,0.78)',
				border: '1px solid rgba(255,255,255,0.12)',
				boxShadow: '0 10px 30px rgba(0,0,0,0.35)',
				...blurInOut(f, fr(a), fr(b), {blur: 8, rise: 0, inDur: 12, outDur: 10}),
			}}
		>
			<div style={{display: 'flex', flexDirection: 'column', alignItems: 'flex-end'}}>
				<span style={{fontFamily: BODY, fontWeight: 700, fontSize: 19, letterSpacing: '0.12em', color: C.soft}}>MODEL CALLS</span>
				<span style={{fontFamily: BODY, fontWeight: 500, fontSize: 17, color: C.muted}}>{note}</span>
			</div>
			<span
				style={{
					fontFamily: DISPLAY,
					fontWeight: 400,
					fontSize: 58,
					lineHeight: 1,
					minWidth: 44,
					textAlign: 'center',
					color: n === 0 ? C.live : C.ink,
					transform: `scale(${(1 + 0.35 * pop).toFixed(3)})`,
					textShadow: pop > 0 ? `0 0 ${(24 * pop).toFixed(1)}px rgba(230,170,69,0.9)` : undefined,
				}}
			>
				{n}
			</span>
		</div>
	);
};

// ---------------------------------------------------------------- cards and cameras
type Rect = [number, number, number, number];
type Key = {at: number; dur?: number; r: Rect; k: number};
// The camera eases the crop's centre and the card's size linearly and the zoom in log space, so a push-in
// keeps a steady card and a natural zoom speed.
const camAt = (keys: Key[], t: number) => {
	const st = (key: Key) => [key.r[0] + key.r[2] / 2, key.r[1] + key.r[3] / 2, key.r[2] * key.k, key.r[3] * key.k, Math.log(key.k)];
	let s = st(keys[0]);
	for (const key of keys.slice(1)) {
		if (t < key.at) break;
		const p = INOUT(Math.min(1, (t - key.at) / (key.dur ?? 0.8)));
		const e = st(key);
		s = s.map((v, i) => v + (e[i] - v) * p);
	}
	const [cx, cy, dw, dh, lk] = s;
	const k = Math.exp(lk);
	return {r: [cx - dw / 2 / k, cy - dh / 2 / k, dw / k, dh / k] as Rect, k};
};

const SHADOW = '0 2px 4px rgba(0,0,0,0.18), 0 12px 28px rgba(0,0,0,0.28), 0 40px 90px rgba(0,0,0,0.38), 0 0 0 1px rgba(255,255,255,0.07)';

/** The footage of a beat: its clip (prep.py: segments joined, the beat's crop at `px` per CSS px), from the beat's start. */
const Footage: React.FC<{name: BeatName; r: Rect; k: number}> = ({name, r, k}) => {
	const b = B(name) as unknown as {at: number; crop: Rect};
	return (
		<Sequence from={fr(b.at)} durationInFrames={Math.max(1, fr(beatDur(name)) + 2)} layout="none">
			<OffthreadVideo
				src={staticFile(`clips/v3/${name}.mp4`)}
				muted
				style={{position: 'absolute', left: -(r[0] - b.crop[0]) * k, top: -(r[1] - b.crop[1]) * k, width: b.crop[2] * k, height: b.crop[3] * k, maxWidth: 'none'}}
			/>
		</Sequence>
	);
};

/** A spotlight ring around a region (capture CSS px) of the card, from film time `at`. */
type Ring = {at: number; until: number; rect: Rect; label?: string; dim?: number};
const RingView: React.FC<{ring: Ring; r: Rect; k: number}> = ({ring, r, k}) => {
	const f = useCurrentFrame();
	const t = f / FPS;
	if (t < ring.at - 0.05 || t > ring.until + 0.4) return null;
	const pin = interpolate(t, [ring.at, ring.at + 0.45], [0, 1], {...CLAMP, easing: OUT});
	const pout = interpolate(t, [ring.until, ring.until + 0.4], [0, 1], {...CLAMP, easing: IN});
	const o = pin * (1 - pout);
	const pad = 8;
	const x = (ring.rect[0] - r[0]) * k - pad;
	const y = (ring.rect[1] - r[1]) * k - pad;
	const w = ring.rect[2] * k + pad * 2;
	const h = ring.rect[3] * k + pad * 2;
	return (
		<div
			style={{
				position: 'absolute',
				left: x,
				top: y,
				width: w,
				height: h,
				borderRadius: 10,
				border: `4px solid ${C.live}`,
				opacity: o,
				transform: `scale(${(1.04 - 0.04 * pin).toFixed(4)})`,
				boxShadow: `0 0 0 9999px rgba(20,12,9,${((ring.dim ?? 0.4) * o).toFixed(3)}), 0 0 30px rgba(230,170,69,${(0.55 * o).toFixed(3)})`,
			}}
		>
			{ring.label ? (
				<div style={{position: 'absolute', right: -4, top: -46, padding: '6px 14px', borderRadius: 8, background: C.live, color: C.liveInk, fontFamily: BODY, fontWeight: 700, fontSize: 24, whiteSpace: 'nowrap'}}>{ring.label}</div>
			) : null}
		</div>
	);
};

/** A floating card showing a beat through a camera. */
const Card: React.FC<{name: BeatName; keys: Key[]; enter: number; exit: number; cx?: number; cy?: number; rings?: Ring[]; push?: number; children?: React.ReactNode}> = ({
	name,
	keys,
	enter,
	exit,
	cx = W / 2,
	cy = 582,
	rings = [],
	push = 0.03,
	children,
}) => {
	const f = useCurrentFrame();
	const {fps} = useVideoConfig();
	const a = fr(enter);
	const b = fr(exit);
	if (f < a - 2 || f > b + 1) return null;
	const t = f / FPS;
	const {r, k} = camAt(keys, t);
	const w = r[2] * k;
	const h = r[3] * k;
	const sp = spring({frame: f - a, fps, config: {damping: 15, stiffness: 120, mass: 0.9}});
	const out = interpolate(f, [b - 9, b], [0, 1], {...CLAMP, easing: IN});
	const p = interpolate(f, [a, b], [0, 1], {...CLAMP, easing: Easing.inOut(Easing.sin)});
	const blur = 14 * (1 - interpolate(f, [a, a + 12], [0, 1], {...CLAMP, easing: OUT})) + 14 * out;
	const drift = Math.sin((f - a) / 60) * 3;
	const s = (0.95 + 0.05 * sp) * (1 + push * p) * (1 - 0.03 * out);
	return (
		<div
			style={{
				position: 'absolute',
				left: cx - w / 2,
				top: cy - h / 2 + drift,
				width: w,
				height: h,
				borderRadius: 18,
				overflow: 'hidden',
				background: C.pitch,
				boxShadow: SHADOW,
				opacity: Math.min(1, sp * 1.7) * (1 - out),
				transform: `translateY(${((1 - sp) * 36).toFixed(2)}px) scale(${s.toFixed(4)})`,
				filter: blur > 0.2 ? `blur(${blur.toFixed(2)}px)` : undefined,
			}}
		>
			<Footage name={name} r={r} k={k} />
			{rings.map((g, i) => (
				<RingView key={i} ring={g} r={r} k={k} />
			))}
			{children}
		</div>
	);
};

// ---------------------------------------------------------------- the beats
const end = (n: BeatName) => B(n).at + beatDur(n);
const M = TL.marks;
const CROP_FULL: Rect = [0, 0, 1280, 900];
// the stage under the head (the live answer's repair notice pushes it down a line; after the edit it is gone)
const STAGE: Rect = [30, 226, 1220, 540];
const STAGE_E: Rect = [30, 195, 1220, 560];

// v3 captures are 1440 px wide: the program pane (x 880-1440) writes beside the screen while the answer streams.
const BOTH: Rect = [20, 60, 1410, 700];
const CODE: Rect = [866, 72, 574, 560];
const STAGE_W: Rect = [30, 226, 1380, 540];
const STAGE_W2: Rect = [30, 195, 1380, 560];

// 1. Hook: the question is typed; the model writes OpenUI Lang in the pane while the screen assembles beside it
// (real speed, nothing cut, the repair round included); the pane folds, it counts in and the chord lane flows.
const Hook: React.FC = () => (
	<Card
		name="hook"
		enter={0}
		exit={end('hook')}
		keys={[
			{at: 0, r: [0, 0, 1440, 900], k: 0.95},
			{at: M.pane - 0.6, dur: 0.8, r: BOTH, k: 1.22},
			{at: M.written + 0.1, dur: 0.8, r: CODE, k: 1.5},
			{at: M.folded - 0.9, dur: 0.8, r: BOTH, k: 1.22},
			{at: M.play_blues + 0.5, dur: 1.0, r: STAGE_W, k: 1.32},
		]}
		push={0.02}
	/>
);

// 2. Sentence card (the count-in and the groove keep playing underneath).
const Card1: React.FC = () => {
	const [a, b] = TL.card1.map(fr);
	return (
		<AbsoluteFill style={{alignItems: 'center', justifyContent: 'center'}}>
			<Words lines={['Ask how to play it.', 'Get a screen you can *play.']} starts={[a + 4, a + 20]} end={b} size={120} stagger={3} />
		</AbsoluteFill>
	);
};

// 3. The Band panel opens beside the flowing lane.
const Band: React.FC = () => (
	<Card
		name="band"
		enter={B('band').at}
		exit={end('band')}
		keys={[
			{at: 0, r: [20, 80, 1400, 760], k: 1.12},
			{at: M.band + 0.3, dur: 0.9, r: STAGE_W, k: 1.32},
		]}
	/>
);

// 4. A next step, live: the pane opens again, the rewritten lines light up and only that part changes; then it plays.
const Edit: React.FC = () => {
	const open = TL.rects.changed_open as Rect;
	const shut = TL.rects.changed as Rect;
	const lines = TL.rects.plines as Rect[];
	return (
		<Card
			name="edit"
			enter={B('edit').at}
			exit={end('edit')}
			keys={[
				{at: 0, r: BOTH, k: 1.22},
				{at: M.play2 + 0.4, dur: 0.9, r: STAGE_W2, k: 1.3},
			]}
			rings={[
				{at: M.edited + 0.1, until: M.folded2 - 0.25, rect: open, label: 'Changed', dim: 0.35},
				...lines.map((rect) => ({at: M.edited + 0.1, until: M.folded2 - 0.25, rect, dim: 0})),
				{at: M.folded2 + 0.15, until: M.play2 - 0.2, rect: shut, label: 'Changed', dim: 0.35},
			]}
		/>
	);
};


// 6. Strumming rushes: the demo player strums muted strings, the meter times each hit.
const Rush: React.FC = () => (
	<Card
		name="rush"
		enter={B('rush').at}
		exit={end('rush')}
		keys={[
			{at: 0, r: [0, 64, 1280, 790], k: 1.08},
			{at: M.timing + 0.3, dur: 0.9, r: [40, 330, 1200, 300], k: 1.5},
		]}
	/>
);

// 7. C to G: one-minute changes with the demo player, the ring counts.
const Switch: React.FC = () => (
	<Card
		name="switch"
		enter={B('switch').at}
		exit={end('switch')}
		keys={[
			{at: 0, r: [0, 64, 1280, 790], k: 1.08},
			{at: M.changes + 0.3, dur: 0.9, r: [40, 290, 1200, 400], k: 1.5},
		]}
	/>
);

// 8. A gallop riff: the tab flows past the playhead.
const Gallop: React.FC = () => (
	<Card
		name="gallop"
		enter={B('gallop').at}
		exit={end('gallop')}
		keys={[
			{at: 0, r: [0, 60, 1280, 780], k: 1.1},
			{at: M.play_gallop + 0.4, dur: 0.9, r: [40, 255, 1200, 400], k: 1.5},
		]}
	/>
);

// 9. Pin, start page, "Pick up where you left off", back at once.
const Pin: React.FC = () => (
	<Card
		name="pin"
		enter={B('pin').at}
		exit={end('pin')}
		keys={[
			{at: 0, r: CROP_FULL, k: 0.96},
			{at: M.home + 0.1, dur: 0.8, r: [110, 90, 1060, 440], k: 1.6},
			{at: M.reopen + 0.15, dur: 0.8, r: CROP_FULL, k: 0.96},
		]}
	/>
);

// 10. Phone: the pentatonic box plays note by note.
const Phone: React.FC = () => {
	const f = useCurrentFrame();
	const {fps} = useVideoConfig();
	const a = fr(B('phone').at);
	const b = fr(end('phone'));
	if (f < a - 2 || f > b + 1) return null;
	const k = 450 / 390;
	const sw = 450;
	const sh = Math.round(844 * k);
	const sp = spring({frame: f - a, fps, config: {damping: 16, stiffness: 110, mass: 1}});
	const out = interpolate(f, [b - 10, b], [0, 1], {...CLAMP, easing: IN});
	const blur = 14 * (1 - interpolate(f, [a, a + 12], [0, 1], {...CLAMP, easing: OUT})) + 14 * out;
	const bez = 12;
	return (
		<>
			<div
				style={{
					position: 'absolute',
					left: 1270 - sw / 2 - bez,
					top: 540 - sh / 2 - bez + Math.sin((f - a) / 60) * 3,
					width: sw + bez * 2,
					height: sh + bez * 2,
					borderRadius: 64,
					background: '#0d0907',
					boxShadow: '0 0 0 2px rgba(240,227,207,0.16), 0 30px 80px rgba(0,0,0,0.55), 0 0 120px rgba(230,170,69,0.1)',
					opacity: Math.min(1, sp * 1.6) * (1 - out),
					transform: `translateY(${((1 - sp) * 60).toFixed(2)}px) scale(${(0.96 + 0.04 * sp).toFixed(4)})`,
					filter: blur > 0.2 ? `blur(${blur.toFixed(2)}px)` : undefined,
				}}
			>
				<div style={{position: 'absolute', left: bez, top: bez, width: sw, height: sh, borderRadius: 52, overflow: 'hidden', background: C.pitch}}>
					<Footage name="phone" r={[0, 0, 390, 844]} k={k} />
				</div>
			</div>
			<div style={{position: 'absolute', left: 170, top: 380}}>
				<Words lines={['Phone-sized.', 'The box *plays.']} starts={[a + 14, a + 40]} end={b} size={110} align="left" stagger={4} />
			</div>
		</>
	);
};

// 11. End card.
const End: React.FC = () => {
	const f = useCurrentFrame();
	const [a, b] = TL.end.map(fr);
	const line = interpolate(f, [a + 16, a + 42], [0, 1], {...CLAMP, easing: OUT});
	const fade = interpolate(f, [b - 16, b], [0, 1], {...CLAMP, easing: IN});
	return (
		<AbsoluteFill style={{alignItems: 'center', justifyContent: 'center', opacity: 1 - fade}}>
			<div style={{display: 'flex', flexDirection: 'column', alignItems: 'center', marginTop: -10}}>
				<Words lines={['Woodshed']} starts={[a + 4]} end={b + 30} size={210} stagger={3} />
				<div style={{height: 6, width: 560 * line, background: C.live, borderRadius: 3, marginTop: 10}} />
				<div style={{marginTop: 38}}>
					<Words lines={['Ask how to play it. Get a screen you can *play.']} starts={[a + 20]} end={b + 30} size={48} weight={500} font={BODY} stagger={2} tracking="0" />
				</div>
				<div style={{marginTop: 50, display: 'flex', gap: 28, alignItems: 'center', fontFamily: BODY, fontWeight: 600, fontSize: 30, color: C.soft, ...blurInOut(f, a + 40, b + 30, {blur: 10})}}>
					<span>Built with OpenUI</span>
					<span style={{width: 6, height: 6, borderRadius: 3, background: C.live}} />
					<span>Guitar, ukulele and piano</span>
				</div>
				<div style={{marginTop: 34, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, ...blurInOut(f, a + 52, b + 30, {blur: 10})}}>
					<span style={{fontFamily: BODY, fontWeight: 700, fontSize: 34, color: C.live}}>{TL.url}</span>
					<span style={{fontFamily: BODY, fontWeight: 500, fontSize: 26, color: C.muted}}>github.com/kelsies195c/woodshed</span>
				</div>
			</div>
		</AbsoluteFill>
	);
};

// ---------------------------------------------------------------- the film
const between = (f: number, a: number, b: number) => f >= fr(a) - 2 && f <= fr(b) + 2;
const C0 = TL.calls as unknown as Record<string, [number, number][]>;
export const StoryV3: React.FC = () => {
	useFonts();
	const f = useCurrentFrame();
	const S = (n: BeatName) => B(n).at;
	return (
		<AbsoluteFill style={{background: C.pitch}}>
			<Backdrop />
			{between(f, 0, end('hook')) ? <Hook /> : null}
			{between(f, TL.card1[0], TL.card1[1]) ? <Card1 /> : null}
			<Band />
			<Edit />
			<Rush />
			<Switch />
			<Gallop />
			<Pin />
			<Phone />
			{f >= fr(TL.end[0]) - 2 ? <End /> : null}

			<Caption text="Ask in plain words." a={0.3} b={M.pane - 0.3} />
			<Caption text="The model writes *OpenUI *Lang. Each line becomes a part." a={M.pane - 0.1} b={M.folded - 0.1} size={40} />
			<Caption text="Then it *plays." a={M.folded + 0.1} b={end('hook') - 0.1} />
			<Caption text="A band follows *the *chords." a={S('band') + 0.1} b={end('band') - 0.1} />
			<Caption text="Tap a next step. *Only *the *changed *lines." a={S('edit') + 0.1} b={end('edit') - 0.1} />
			<Caption text="No guitar? The *demo *player *strums." a={S('rush') + 0.1} b={end('rush') - 0.1} />
			<Caption text="C to G, every clean change *counted" a={S('switch') + 0.1} b={end('switch') - 0.1} />
			<Caption text="A riff becomes *playable *tab" a={S('gallop') + 0.1} b={end('gallop') - 0.1} />
			<Caption text="Pin it. *Back *where *you *left *off." a={S('pin') + 0.1} b={end('pin') - 0.1} />

			<Calls a={0.5} b={TL.card1[0] - 0.1} steps={C0.hook} note="live model" />
			<Calls a={S('band') + 0.2} b={end('band') - 0.1} steps={C0.band} note="no new call for the band" />
			<Calls a={S('edit') + 0.2} b={end('edit') - 0.1} steps={C0.edit} note="live follow-up" />
			<Calls a={S('rush') + 0.2} b={end('switch') - 0.1} steps={[[0, 0]]} note="recorded answers, demo player" />
			<Calls a={S('gallop') + 0.2} b={end('pin') - 0.1} steps={[[0, 0]]} note="recorded answer, pin, reopen" />
			<Calls a={S('phone') + 0.3} b={end('phone') - 0.1} steps={[[0, 0]]} note="recorded answer" />

			<Tag text="Live model, real speed, nothing cut. Call 2 is the app's own repair round. Sound: the app's engine, rendered offline." a={0.4} b={end('band')} />
			<Tag text="Live follow-up, real speed: the model sends back only the changed statements." a={S('edit') + 0.2} b={end('edit')} />
			<Tag text="Recorded answers. The demo player plays Woodshed's own guitar samples into the listener: no mic, no instrument." a={S('rush') + 0.2} b={end('switch')} dot={C.jade} />
			<Tag text="Recorded answer, real timing. Pins and the last screen stay in this browser." a={S('gallop') + 0.2} b={end('pin')} dot={C.jade} />
			<Tag text="390 px phone. Recorded answer." a={S('phone') + 0.3} b={end('phone')} dot={C.jade} />
		</AbsoluteFill>
	);
};
