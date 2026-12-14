// Woodshed film v5: v4's story style, and every practice screen is born on camera (the ask, the OpenUI Lang pane
// writing beside the screen, a push-in on the key statement, then the screen at work). Darkened
// full-bleed footage of the real app (CDP screencast at 2x, never mocked up) with slow push-ins and a light band on
// the detail that matters, two-line headlines, a small clock, and a dark-to-light ending. No voice; the soundtrack is
// the app's own audio engine for the same segments (mix.py). Timeline: timeline-v4.json (make_timeline_v4.py).
import React from 'react';
import {AbsoluteFill, Easing, OffthreadVideo, Sequence, continueRender, delayRender, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import TL from './timeline-v5.json';

const FPS = TL.fps;
const W = 1920;
const H = 1080;
export const STORY_FRAMES_V5 = Math.round(TL.duration * FPS);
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

// ---------------------------------------------------------------- words
type Word = {w: string; accent?: boolean};
const parse = (line: string): Word[] => line.split(' ').map((w) => (w.startsWith('*') ? {w: w.slice(1), accent: true} : {w}));
const Words: React.FC<{lines: string[]; starts: number[]; end: number; size: number; weight?: number; stagger?: number; color?: string; font?: string; align?: 'center' | 'left'; tracking?: string; accent?: string}> = ({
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
	accent = C.live,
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
							<span key={wi} style={{display: 'inline-block', marginRight: wi < arr.length - 1 ? '0.24em' : 0, color: wd.accent ? accent : undefined, ...st}}>
								{wd.w}
							</span>
						);
					})}
				</div>
			))}
		</div>
	);
};


// ---------------------------------------------------------------- shots
type Rect = [number, number, number, number];
const M = TL.marks;
const R = TL.rects as unknown as Record<string, Rect | Rect[]>;
const end = (n: BeatName) => B(n).at + beatDur(n);
/** A 16:9 framing [x, y, width] in capture CSS px; a camera is a list of framings from film times on. */
type Cam = [number, number, number];
type CamKey = {at: number; c: Cam; dur?: number};
const camAt = (keys: CamKey[], t: number): Cam => {
	const st = (c: Cam) => [c[0] + c[2] / 2, c[1] + (c[2] * 9) / 32, Math.log(c[2])];
	let v = st(keys[0].c);
	for (const key of keys.slice(1)) {
		if (t < key.at) break;
		const p = INOUT(Math.min(1, (t - key.at) / (key.dur ?? 0.7)));
		const e = st(key.c);
		v = v.map((x, i) => x + (e[i] - x) * p);
	}
	const w = Math.exp(v[2]);
	return [v[0] - w / 2, v[1] - (w * 9) / 32, w];
};
type Band = {rect: Rect | Rect[]; a: number; b: number};

const floor = (q: number) => {
	const c = [8 + 238 * q, 5 + 234 * q, 4 + 224 * q].map(Math.round).join(',');
	return `linear-gradient(0deg, rgba(${c},0.94) 0%, rgba(${c},0.86) 30%, rgba(${c},0) 58%), linear-gradient(90deg, rgba(${c},0.5) 0%, rgba(${c},0) 50%)`;
};
/** Full-bleed footage of a beat: a slow camera from `cam[0]` to `cam[1]`, darkened to `dim` except in the light bands. */
const Shot: React.FC<{name: BeatName; cam: CamKey[]; dim?: number | ((t: number) => number); bands?: Band[]; light?: (t: number) => number; leftOnly?: boolean; floorFrom?: number}> = ({name, cam, dim = 0.5, bands = [], light, leftOnly, floorFrom}) => {
	const f = useCurrentFrame();
	const a = B(name).at;
	const b = end(name);
	if (f < fr(a) - 1 || f > fr(b) + 6) return null;
	const t = f / FPS;
	const crop = (B(name) as unknown as {crop: Rect}).crop;
	// a slow drift on top of the keyed framings keeps every shot alive
	const drift = interpolate(t, [a, b], [1, 0.965], CLAMP);
	const [x0, y0, w0] = camAt(cam, t);
	const w = w0 * drift;
	const x = x0 + (w0 - w) / 2;
	const y = y0 + ((w0 - w) * 9) / 32;
	const k = W / w;
	const o = interpolate(f, [fr(a) - 1, fr(a) + 5, fr(b), fr(b) + 6], [0, 1, 1, 0], CLAMP);
	const d = typeof dim === 'function' ? dim(t) : dim;
	const holes: Rect[] = [];
	const sheen: {r: Rect; q: number}[] = [];
	for (const band of bands) {
		if (band.b - band.a < 0.1) continue;
		const fd = Math.min(0.35, (band.b - band.a) / 3);
		const q = interpolate(t, [band.a, band.a + fd, band.b - fd, band.b], [0, 1, 1, 0], CLAMP);
		if (q <= 0) continue;
		const rs = (Array.isArray(band.rect[0]) ? band.rect : [band.rect]) as Rect[];
		for (const r of rs) {
			const pad = 10 / k;
			const rr: Rect = [(r[0] - pad - x) * k, (r[1] - pad - y) * k, (r[2] + 2 * pad) * k, (r[3] + 2 * pad) * k];
			holes.push(rr);
			sheen.push({r: rr, q: interpolate(t, [band.a, band.a + 1.1], [0, 1], {...CLAMP, easing: INOUT})});
		}
	}
	// holes in the dark layer: an even-odd path, so several bands can light at once
	const path = `M0 0H${W}V${H}H0Z` + holes.map(([hx, hy, hw, hh]) => `M${hx} ${hy}h${hw}v${hh}h${-hw}Z`).join('');
	return (
		<AbsoluteFill style={{opacity: o, overflow: 'hidden'}}>
			<Sequence from={fr(a)} durationInFrames={Math.max(1, fr(beatDur(name)) + 2)} layout="none">
				<OffthreadVideo
					src={staticFile(`clips/v5/${name}.mp4`)}
					muted
					style={{position: 'absolute', left: -(x - crop[0]) * k, top: -(y - crop[1]) * k, width: crop[2] * k, height: crop[3] * k, maxWidth: 'none'}}
				/>
			</Sequence>
			<svg width={W} height={H} style={{position: 'absolute', inset: 0}}>
				<path d={path} fillRule="evenodd" fill={`rgba(8,5,4,${d.toFixed(3)})`} />
				{holes.map(([hx, hy, hw, hh], i) => (
					<rect key={i} x={hx} y={hy} width={hw} height={hh} rx={10} fill="none" stroke={`rgba(255,236,200,${(0.5 * (holes.length ? 1 : 0)).toFixed(2)})`} strokeWidth={2} />
				))}
			</svg>
			{sheen.map(({r: [hx, hy, hw, hh], q}, i) =>
				q > 0 && q < 1 ? (
					<div key={i} style={{position: 'absolute', left: hx, top: hy, width: hw, height: hh, overflow: 'hidden', borderRadius: 10}}>
						<div style={{position: 'absolute', top: 0, bottom: 0, width: Math.max(160, hw * 0.25), left: -Math.max(160, hw * 0.25) + (hw + Math.max(160, hw * 0.25)) * q, background: 'linear-gradient(90deg, rgba(255,240,210,0), rgba(255,240,210,0.22), rgba(255,240,210,0))'}} />
					</div>
				) : null,
			)}
			{/* the headline sits on a deep floor (cream once the page turns light) */}
			<AbsoluteFill style={{opacity: floorFrom === undefined ? 1 : interpolate(t, [floorFrom, floorFrom + 0.3], [0, 1], CLAMP), background: floor(light ? light(t) : 0), ...(leftOnly ? {maskImage: 'linear-gradient(90deg, black 0%, black 52%, transparent 66%)'} : {})}} />
		</AbsoluteFill>
	);
};

/** The phone take as a portrait card on the right (a 390 px screen does not fill a 16:9 frame). */
const PhoneShot: React.FC = () => {
	const f = useCurrentFrame();
	const name = 'phone';
	const a = B(name).at;
	const b = end(name);
	if (f < fr(a) - 1 || f > fr(b) + 6) return null;
	const crop = (B(name) as unknown as {crop: Rect}).crop;
	const o = interpolate(f, [fr(a) - 1, fr(a) + 5, fr(b), fr(b) + 6], [0, 1, 1, 0], CLAMP);
	const k = 1000 / crop[3];
	const s = interpolate(f, [fr(a), fr(b)], [1, 1.05], CLAMP);
	return (
		<AbsoluteFill style={{opacity: o, background: '#0d0907'}}>
			<div style={{position: 'absolute', right: 150, top: 40, width: crop[2] * k, height: crop[3] * k, borderRadius: 44, overflow: 'hidden', boxShadow: '0 30px 90px rgba(0,0,0,0.6), 0 0 0 10px #241915, 0 0 0 11px rgba(255,255,255,0.08)', transform: `scale(${s.toFixed(4)})`, transformOrigin: '50% 60%'}}>
				<Sequence from={fr(a)} durationInFrames={Math.max(1, fr(beatDur(name)) + 2)} layout="none">
					<OffthreadVideo src={staticFile(`clips/v5/${name}.mp4`)} muted style={{position: 'absolute', left: 0, top: 0, width: crop[2] * k, height: crop[3] * k, maxWidth: 'none'}} />
				</Sequence>
			</div>
		</AbsoluteFill>
	);
};

// ---------------------------------------------------------------- type
const accentAll = (s: string) => s.split(' ').map((w) => '*' + w).join(' ');
/** The two-line headline, bottom left: line 1 first, line 2 (accent) a beat later. */
const Head: React.FC<{a: number; b: number; l1: string; l2: string; light?: (t: number) => number; size?: number}> = ({a, b, l1, l2, light, size = 108}) => {
	const f = useCurrentFrame();
	if (f < fr(a) - 2 || f > fr(b) + 2) return null;
	const q = light ? light(f / FPS) : 0;
	const mix = (c1: number[], c2: number[]) => `rgb(${c1.map((v, i) => Math.round(v + (c2[i] - v) * q)).join(',')})`;
	return (
		<div style={{position: 'absolute', left: 110, bottom: 150}}>
			<Words
				lines={[l1, accentAll(l2)]}
				starts={[fr(a) + 6, fr(a) + 30]}
				end={fr(b)}
				size={size}
				stagger={3}
				align="left"
				color={mix([240, 227, 207], [36, 24, 18])}
				accent={mix([230, 170, 69], [176, 98, 10])}
				tracking="-0.012em"
			/>
		</div>
	);
};

const Clock: React.FC<{a: number; b: number; time: string; light?: (t: number) => number}> = ({a, b, time, light}) => {
	const f = useCurrentFrame();
	if (f < fr(a) - 2 || f > fr(b) + 2) return null;
	const q = light ? light(f / FPS) : 0;
	return (
		<div style={{position: 'absolute', left: 114, bottom: 70, fontFamily: BODY, fontWeight: 600, fontSize: 30, letterSpacing: '0.08em', fontVariantNumeric: 'tabular-nums', color: q > 0.5 ? '#6b5440' : C.soft, ...blurInOut(f, fr(a), fr(b), {blur: 6, rise: 0, inDur: 8, outDur: 6})}}>
			{time}
		</div>
	);
};

const Note: React.FC<{a: number; b: number; text: string; dot?: string}> = ({a, b, text, dot = C.live}) => {
	const f = useCurrentFrame();
	if (f < fr(a) - 2 || f > fr(b) + 2) return null;
	return (
		<div style={{position: 'absolute', right: 70, bottom: 72, fontFamily: BODY, fontWeight: 500, fontSize: 23, color: C.soft, display: 'flex', alignItems: 'center', gap: 12, ...blurInOut(f, fr(a), fr(b), {blur: 6, rise: 0, inDur: 10, outDur: 8})}}>
			<span style={{width: 10, height: 10, borderRadius: 5, background: dot}} />
			{text}
		</div>
	);
};

/** Model-call counter, top right; `steps` are [film time, count] from the app's own footer counter. */
const Calls: React.FC<{a: number; b: number; steps: number[][]; note: string}> = ({a, b, steps, note}) => {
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
		<div style={{position: 'absolute', right: 70, top: 56, display: 'flex', alignItems: 'center', gap: 16, padding: '10px 22px 10px 20px', borderRadius: 14, background: 'rgba(14,9,7,0.82)', border: '1px solid rgba(255,255,255,0.12)', ...blurInOut(f, fr(a), fr(b), {blur: 8, rise: 0, inDur: 10, outDur: 8})}}>
			<div style={{display: 'flex', flexDirection: 'column', alignItems: 'flex-end'}}>
				<span style={{fontFamily: BODY, fontWeight: 700, fontSize: 19, letterSpacing: '0.12em', color: C.soft}}>MODEL CALLS</span>
				<span style={{fontFamily: BODY, fontWeight: 500, fontSize: 17, color: C.muted}}>{note}</span>
			</div>
			<span style={{fontFamily: DISPLAY, fontSize: 58, lineHeight: 1, minWidth: 44, textAlign: 'center', color: C.ink, transform: `scale(${(1 + 0.35 * pop).toFixed(3)})`, textShadow: pop > 0 ? `0 0 ${(24 * pop).toFixed(1)}px rgba(230,170,69,0.9)` : undefined}}>{n}</span>
		</div>
	);
};

// ---------------------------------------------------------------- end card (light)
const Logo: React.FC<{size: number}> = ({size}) => (
	<svg viewBox="0 0 32 32" width={size} height={size}>
		<rect x="3" y="5" width="26" height="22" rx="4" fill="#3a271c" />
		{[9, 15, 21].map((x) => (
			<line key={x} x1={x} y1="5" x2={x} y2="27" stroke="#c9a46a" strokeWidth="1.4" />
		))}
		{[11, 16, 21].map((y) => (
			<line key={y} x1="3" y1={y} x2="29" y2={y} stroke="#e8d7bb" strokeWidth="1" />
		))}
		<circle cx="18" cy="16" r="3.2" fill={C.live} />
	</svg>
);
const End: React.FC = () => {
	const f = useCurrentFrame();
	const [a, b] = TL.end.map(fr);
	if (f < a - 6) return null;
	const o = interpolate(f, [a - 6, a + 4], [0, 1], CLAMP);
	const hl = interpolate(f, [a + 38, a + 56], [0, 1], {...CLAMP, easing: INOUT});
	const meta = blurInOut(f, a + 50, b + 30, {blur: 6, rise: 0});
	return (
		<AbsoluteFill style={{background: '#f6efe4', opacity: o}}>
			<div style={{position: 'absolute', left: 190, top: 250}}>
				<div style={{display: 'flex', alignItems: 'center', gap: 26, ...blurInOut(f, a + 2, b + 30, {blur: 10, rise: 0})}}>
					<Logo size={92} />
					<span style={{fontFamily: DISPLAY, fontSize: 104, color: '#241812'}}>Woodshed</span>
				</div>
				<div style={{marginTop: 60, fontFamily: DISPLAY, fontSize: 92, lineHeight: 1.12, color: '#241812'}}>
					<div style={blurInOut(f, a + 14, b + 30, {blur: 12, rise: 0})}>Ask how to play it.</div>
					<div style={{position: 'relative', display: 'inline-block', ...blurInOut(f, a + 28, b + 30, {blur: 12, rise: 0})}}>
						<div style={{position: 'absolute', left: -8, right: -8, bottom: 8, height: 34, background: 'rgba(230,170,69,0.75)', transformOrigin: 'left', transform: `scaleX(${hl.toFixed(3)})`, borderRadius: 4}} />
						<span style={{position: 'relative'}}>Get a screen you can play.</span>
					</div>
				</div>
				<div style={{marginTop: 54, fontFamily: BODY, fontWeight: 600, fontSize: 30, color: '#6b5440', letterSpacing: '0.02em', ...meta}}>
					Woodshed 0.1.0 · built with OpenUI · {TL.url}
				</div>
			</div>
		</AbsoluteFill>
	);
};

// ---------------------------------------------------------------- the film
const S = (n: BeatName) => B(n).at;
const lightQ = (t: number) => interpolate(t, [M.light + 0.1, M.light + 0.6], [0, 1], {...CLAMP, easing: INOUT});
type Rec = {ask: number; pane: number; written: number; cut: number; key: Rect; stage: Rect; card: Rect};
const REC = TL.rec as unknown as Record<string, Rec>;
const WIDE: Cam = [0, 0, 1440];
const BOTH: Cam = [0, 40, 1440];
/** Camera for a recorded beat: the start page, both panes while it writes, a push-in on the key statement, the stage. */
const recCam = (n: string): CamKey[] => {
	const r = REC[n];
	const kw = 820;
	const kx = Math.min(1440 - kw, Math.max(0, r.key[0] + r.key[2] / 2 - kw / 2 - 120));
	const ky = Math.max(0, r.key[1] + r.key[3] / 2 - (kw * 9) / 32);
	const sw = Math.min(1440, r.stage[2] + 80);
	const sx = Math.max(0, r.stage[0] + r.stage[2] / 2 - sw / 2);
	const sy = Math.min(900 - (sw * 9) / 16, Math.max(0, r.stage[1] + r.stage[3] / 2 - (sw * 9) / 32));
	return [
		// the clicked card in the upper part of the frame (above the headline), the framing kept inside the capture
		{at: 0, c: [Math.min(440, Math.max(0, r.card[0] + r.card[2] / 2 - 500)), Math.min(900 - (1000 * 9) / 16, Math.max(0, r.card[1] - 120)), 1000]},
		{at: r.pane - 0.2, c: BOTH, dur: 0.5},
		{at: r.written - 0.1, c: [kx, ky, kw], dur: 0.6},
		{at: r.cut, c: [sx, sy, sw], dur: 0.01},
	];
};
const recBands = (n: string): Band[] => {
	const r = REC[n];
	return [
		{rect: r.card, a: S(n as BeatName) + 0.2, b: r.pane},
		{rect: [880, 72, 560, 766], a: r.pane, b: r.written},
		{rect: r.key, a: r.written + 0.1, b: r.cut},
		{rect: r.stage, a: r.cut + 0.3, b: end(n as BeatName)},
	];
};
const RECS: [BeatName, string, string, string, string][] = [
	['rush', '7:40 PM', 'My strumming keeps rushing.', 'It writes a timing drill.', 'Recorded answer, real timing. The demo player strums the app\'s own samples.'],
	['cg', '8:20 PM', 'I keep fumbling C to G.', 'It writes a one-minute drill.', 'Recorded answer, real timing. The demo player strums the app\'s own samples.'],
	['riff', '9:30 PM', 'Tabs lose me mid-riff.', 'It writes a riff that scrolls.', 'Recorded answer, real timing.'],
	['penta', '10:20 PM', 'My solos sound the same.', 'It maps the scale.', 'Recorded answer, real timing.'],
];
export const StoryV5: React.FC = () => {
	useFonts();
	return (
		<AbsoluteFill style={{background: '#0d0907'}}>
			<Shot name="ask" cam={[{at: 0, c: WIDE}, {at: S('ask') + 0.2, c: [200, 0, 1040], dur: 2.5}]} bands={[{rect: [400, 12, 640, 46], a: S('ask') + 0.3, b: end('ask')}]} />
			<Shot name="build" cam={[{at: 0, c: BOTH}, {at: M.written + 0.2, c: [560, 60, 880], dur: 0.8}]} dim={0.22} leftOnly bands={[{rect: [880, 72, 560, 766], a: M.pane - 0.1, b: end('build')}]} />
			<Shot name="band" cam={[{at: 0, c: [0, 90, 1440]}, {at: M.band, c: [480, 200, 960], dur: 1.2}]} bands={[{rect: R.side, a: M.band + 0.2, b: end('band')}]} />
			<Shot name="uke" cam={[{at: 0, c: [0, 50, 1440]}, {at: M.edited, c: [560, 120, 880], dur: 0.6}, {at: M.folded2 + 0.2, c: [0, 140, 1200], dur: 0.6}]} dim={0.4} bands={[{rect: [...(R.plines as Rect[]), R.changed_open as Rect], a: M.edited + 0.05, b: M.folded2}]} />
			{RECS.map(([n]) => (
				<Shot key={n} name={n} cam={recCam(n)} bands={recBands(n)} floorFrom={REC[n].pane - 0.3} />
			))}
			<Shot
				name="share"
				cam={[{at: 0, c: [0, 0, 1280]}, {at: S('share'), c: [60, 40, 1160], dur: beatDur('share')}]}
				dim={(t) => 0.5 * (1 - lightQ(t))}
				light={lightQ}
				bands={[
					{rect: R.toast, a: M.share + 0.3, b: M.share + 2.0},
					{rect: R.stats, a: M.home_share + 0.3, b: M.light + 0.1},
				]}
			/>
			<End />

			<Head a={S('ask')} b={end('ask') + 0.2} l1="I want to learn the blues." l2="So I just ask." />
			<Head a={S('build') + 0.2} b={end('build')} l1="It writes the lesson." l2="Line by line, part by part." size={80} />
			<Head a={S('band')} b={end('band')} l1="Playing alone is dull." l2="A band joins in." />
			<Head a={S('uke')} b={end('uke')} l1="I only own a ukulele." l2="It rewrites two lines." size={96} />
			{RECS.map(([n, , l1, l2]) => (
				// the clicked card is the ask, in the learner's words: the headline waits until the pane opens
				<Head key={n} a={REC[n].pane - 0.3} b={end(n)} l1={l1} l2={l2} size={96} />
			))}
			<Head a={S('share')} b={end('share')} l1="Keep the evening." l2="Or send the screen." light={lightQ} />

			<Clock a={S('ask')} b={end('build')} time="6:42 PM" />
			<Clock a={S('band')} b={end('band')} time="6:50 PM" />
			<Clock a={S('uke')} b={end('uke')} time="7:15 PM" />
			{RECS.map(([n, time]) => (
				<Clock key={n} a={S(n)} b={end(n)} time={time} />
			))}
			<Clock a={S('share')} b={end('share')} time="11:30 PM" light={lightQ} />

			<Calls a={S('ask') + 0.3} b={end('build') - 0.1} steps={TL.calls.build} note="live model · call 2 is its repair round" />
			<Calls a={S('uke') + 0.1} b={end('uke') - 0.1} steps={TL.calls.uke} note="live follow-up" />

			<Note a={S('ask') + 0.4} b={end('build')} text="Live model, real speed, nothing cut." />
			<Note a={S('uke') + 0.3} b={end('uke')} text="Live follow-up, real speed: only the changed statements come back." />
			{RECS.map(([n, , , , note]) => (
				<Note key={n} a={S(n) + 0.3} b={end(n)} text={note} dot={C.jade} />
			))}
			<Note a={S('share') + 0.3} b={M.light} text="Recorded answer. A shared link opens without a model call." dot={C.jade} />
		</AbsoluteFill>
	);
};
