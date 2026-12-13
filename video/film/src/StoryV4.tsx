// Woodshed film v4, story style: one evening of practice told as problems in the learner's words. Darkened
// full-bleed footage of the real app (CDP screencast at 2x, never mocked up) with slow push-ins and a light band on
// the detail that matters, two-line headlines, a small clock, and a dark-to-light ending. No voice; the soundtrack is
// the app's own audio engine for the same segments (mix.py). Timeline: timeline-v4.json (make_timeline_v4.py).
import React from 'react';
import {AbsoluteFill, Easing, OffthreadVideo, Sequence, continueRender, delayRender, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import TL from './timeline-v4.json';

const FPS = TL.fps;
const W = 1920;
const H = 1080;
export const STORY_FRAMES_V4 = Math.round(TL.duration * FPS);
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
/** A 16:9 framing [x, y, width] in capture CSS px. */
type Cam = [number, number, number];
type Band = {rect: Rect | Rect[]; a: number; b: number};

const floor = (q: number) => {
	const c = [8 + 238 * q, 5 + 234 * q, 4 + 224 * q].map(Math.round).join(',');
	return `linear-gradient(0deg, rgba(${c},0.94) 0%, rgba(${c},0.86) 30%, rgba(${c},0) 58%), linear-gradient(90deg, rgba(${c},0.5) 0%, rgba(${c},0) 50%)`;
};
/** Full-bleed footage of a beat: a slow camera from `cam[0]` to `cam[1]`, darkened to `dim` except in the light bands. */
const Shot: React.FC<{name: BeatName; cam: [Cam, Cam]; dim?: number | ((t: number) => number); bands?: Band[]; light?: (t: number) => number; leftOnly?: boolean}> = ({name, cam, dim = 0.5, bands = [], light, leftOnly}) => {
	const f = useCurrentFrame();
	const a = B(name).at;
	const b = end(name);
	if (f < fr(a) - 1 || f > fr(b) + 6) return null;
	const t = f / FPS;
	const crop = (B(name) as unknown as {crop: Rect}).crop;
	const p = interpolate(t, [a, b], [0, 1], {...CLAMP, easing: INOUT});
	const [x, y, w] = cam[0].map((v, i) => v + (cam[1][i] - v) * p);
	const k = W / w;
	const o = interpolate(f, [fr(a) - 1, fr(a) + 5, fr(b), fr(b) + 6], [0, 1, 1, 0], CLAMP);
	const d = typeof dim === 'function' ? dim(t) : dim;
	const holes: Rect[] = [];
	const sheen: {r: Rect; q: number}[] = [];
	for (const band of bands) {
		const q = interpolate(t, [band.a, band.a + 0.4, band.b - 0.3, band.b], [0, 1, 1, 0], CLAMP);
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
					src={staticFile(`clips/v4/${name}.mp4`)}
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
			<AbsoluteFill style={{background: floor(light ? light(t) : 0), ...(leftOnly ? {maskImage: 'linear-gradient(90deg, black 0%, black 52%, transparent 66%)'} : {})}} />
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
					<OffthreadVideo src={staticFile(`clips/v4/${name}.mp4`)} muted style={{position: 'absolute', left: 0, top: 0, width: crop[2] * k, height: crop[3] * k, maxWidth: 'none'}} />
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
export const StoryV4: React.FC = () => {
	useFonts();
	return (
		<AbsoluteFill style={{background: '#0d0907'}}>
			<Shot name="rush" cam={[[0, 60, 1280], [70, 300, 1000]]} bands={[{rect: [50, 440, 1180, 120], a: S('rush') + 1.2, b: end('rush')}]} />
			<Shot name="switch" cam={[[0, 70, 1280], [300, 290, 960]]} bands={[{rect: [355, 378, 880, 240], a: S('switch') + 1.2, b: end('switch')}]} />
			<Shot name="ask" cam={[[0, 0, 1440], [200, 0, 1040]]} bands={[{rect: [400, 12, 640, 46], a: S('ask') + 0.3, b: end('ask')}]} />
			<Shot name="build" cam={[[0, 45, 1440], [110, 60, 1330]]} dim={0.22} leftOnly bands={[{rect: [880, 72, 560, 766], a: M.pane - 0.1, b: end('build')}]} />
			<Shot name="band" cam={[[0, 90, 1440], [480, 200, 960]]} bands={[{rect: R.side, a: M.band + 0.2, b: end('band')}]} />
			<Shot name="uke" cam={[[0, 50, 1440], [40, 70, 1360]]} dim={0.4} bands={[{rect: [...(R.plines as Rect[]), R.changed_open as Rect], a: M.edited + 0.05, b: M.folded2 - 0.1}]} />
			<Shot name="riff" cam={[[0, 180, 1280], [40, 300, 1000]]} bands={[{rect: [58, 362, 1164, 262], a: S('riff') + 1.0, b: end('riff')}]} />
			<Shot name="pin" cam={[[0, 0, 1280], [100, 80, 1100]]} bands={[{rect: R.resume, a: M.home_pin + 0.2, b: end('pin')}]} />
			<PhoneShot />
			<Shot
				name="share"
				cam={[[0, 0, 1280], [60, 40, 1160]]}
				dim={(t) => 0.5 * (1 - lightQ(t))}
				light={lightQ}
				bands={[
					{rect: R.toast, a: M.share + 0.3, b: M.share + 2.0},
					{rect: R.stats, a: M.home_share + 0.3, b: M.light + 0.1},
				]}
			/>
			<End />

			<Head a={S('rush')} b={end('rush')} l1="My strumming keeps rushing." l2="It times every hit." />
			<Head a={S('switch')} b={end('switch')} l1="I keep fumbling C to G." l2="Every clean change counts." />
			<Head a={S('ask')} b={end('ask') + 0.3} l1="I want to learn the blues." l2="So I just ask." />
			<Head a={S('build') + 0.3} b={end('build')} l1="It writes the lesson." l2="Line by line, part by part." size={80} />
			<Head a={S('band')} b={end('band')} l1="Practising alone is dull." l2="A band follows the chords." />
			<Head a={S('uke')} b={end('uke')} l1="I only own a ukulele." l2="One tap. Only that changes." size={96} />
			<Head a={S('riff')} b={end('riff')} l1="Tabs lose me mid-riff." l2="Here the tab moves." />
			<Head a={S('pin')} b={end('pin')} l1="I'll forget this by tomorrow." l2="Pin it. It waits." />
			<Head a={S('phone')} b={end('phone')} l1="Away from the desk?" l2="The scales fit your phone." size={84} />
			<Head a={S('share')} b={end('share')} l1="Keep the evening." l2="Or send the screen." light={lightQ} />

			<Clock a={S('rush')} b={end('rush')} time="6:42 PM" />
			<Clock a={S('switch')} b={end('switch')} time="7:05 PM" />
			<Clock a={S('ask')} b={end('build')} time="7:30 PM" />
			<Clock a={S('band')} b={end('band')} time="7:41 PM" />
			<Clock a={S('uke')} b={end('uke')} time="8:15 PM" />
			<Clock a={S('riff')} b={end('riff')} time="9:02 PM" />
			<Clock a={S('pin')} b={end('pin')} time="10:20 PM" />
			<Clock a={S('phone')} b={end('phone')} time="10:48 PM" />
			<Clock a={S('share')} b={end('share')} time="11:30 PM" light={lightQ} />

			<Calls a={S('build') + 0.1} b={end('build') - 0.1} steps={TL.calls.build} note="live model · call 2 is its repair round" />
			<Calls a={S('uke') + 0.1} b={end('uke') - 0.1} steps={TL.calls.uke} note="live follow-up" />

			<Note a={S('rush') + 0.4} b={end('switch')} text="No guitar here: the demo player strums the app's own samples." dot={C.jade} />
			<Note a={S('build') + 0.4} b={end('build')} text="Live model, real speed, nothing cut." />
			<Note a={S('riff') + 0.4} b={end('pin')} text="Recorded answers, real timing." dot={C.jade} />
			<Note a={S('share') + 0.3} b={M.light} text="Recorded answer. A shared link opens without a model call." dot={C.jade} />
		</AbsoluteFill>
	);
};
