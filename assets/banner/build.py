"""Draws the README banner: a star chart that turns to the piece of ATLAS that answers a request.

    pip install fonttools brotli
    python assets/banner/build.py <skills> <hooks> <commands> <agents>

Writes assets/atlas-banner-{dark,light}[-phone].svg. Run it again when a count changes.

The sky is real (sky.json, from d3-celestial, BSD-3-Clause): stars to magnitude 4.9, constellation
lines, three levels of the Milky Way, and the brightest deep-sky objects. Every symbol on the chart
is one piece of ATLAS: skills are open clusters, hooks galaxies, commands nebulae, agents globular
clusters. Lettering: Routed Gothic and Jost, both OFL-1.1 (licences in LICENSES/).
"""
import base64, io, json, math, sys
from pathlib import Path
from fontTools import subset
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

HERE = Path(__file__).resolve().parent
FONTS, OUT = HERE / "fonts", HERE.parent
if len(sys.argv) != 5:
    sys.exit(__doc__)
COUNTS = dict(zip(("skill", "hook", "command", "agent"), map(int, sys.argv[1:])))

# ring names, clockwise; the six with a request are where the dial stops
NAMES = [
    ("impeccable", "skill", "“make me a landing page”"), ("/recall", "command", None), ("gsap", "skill", None),
    ("shell-policy", "hook", None),
    ("bash-safety-gate", "hook", "Claude tries rm -rf. Blocked by"), ("ship-verify", "skill", None),
    ("blind-reviewer", "agent", None),
    ("tactile", "skill", "“build me an iPhone app”"), ("/audit", "command", None), ("slide-craft", "skill", None),
    ("prompt-router", "hook", None),
    ("/done", "command", "“we’re done for the day”"), ("scrapepipe", "skill", None), ("self-check-gate", "hook", None),
    ("security-sentinel", "agent", "“do a security audit”"), ("/remember", "command", None),
    ("hyperframes", "skill", None),
    ("diagram-design", "skill", "“draw an architecture diagram of this repo”"), ("sql-guard", "hook", None),
    ("/new-web", "command", None),
]
PHRASE = ["Skills, guardrails and", "memory for Claude Code"]
ABOUT = ["Say what you need. ATLAS finds the right", "tool, and its hooks check the work."]

THEMES = {
    "light": dict(bg="#F3F4EE", ink="#14213D", body="#3F4A66", disc="#FBFBF7", mw=["#DCE7EF", "#C5D8E6", "#AECADD"],
                  grid="#14213D", gridop=".17", star="#14213D", line="#14213D", lineop=".34", rim="#14213D", rimtext="#F3F4EE",
                  skill="#F0B400", hook="#D23B28", command="#3C9560", agent="#FBFBF7", edge="#14213D", ecl="#D23B28", ptr="#D23B28"),
    "dark": dict(bg="#0C1526", ink="#F4EFDF", body="#B9BFCC", disc="#101C31", mw=["#182A45", "#20375A", "#2B4770"],
                 grid="#F4EFDF", gridop=".15", star="#F4EFDF", line="#F4EFDF", lineop=".32", rim="#F4EFDF", rimtext="#14213D",
                 skill="#F5BE1E", hook="#EF5A41", command="#58B37D", agent="#101C31", edge="#0C1526", ecl="#EF5A41", ptr="#EF5A41"),
}
RIMKIND = {"light": dict(skill="#F0B400", hook="#F0705A", command="#6FC392", agent="#F3F4EE"),
           "dark": dict(skill="#C08A00", hook="#CF3D28", command="#2F8452", agent="#14213D")}
LIMIT = 115  # degrees from the pole to the rim (declination -25)


def proj(ra, dec, R):
    """Polar stereographic: the north pole in the middle, right ascension clockwise."""
    r = R * math.tan(math.radians((90 - dec) / 2)) / math.tan(math.radians(LIMIT / 2))
    a = math.radians(ra)
    return r * math.sin(a), -r * math.cos(a)


def n(v):
    s = f"{v:.1f}".rstrip("0").rstrip(".")
    return "0" if s in ("-0", "") else s


def poly(pts, close=True):
    """Relative path: shorter than absolute coordinates."""
    out, px, py = [], 0, 0
    for i, (x, y) in enumerate(pts):
        x, y = round(x, 1), round(y, 1)
        out.append(("M" if i == 0 else "l") + n(x - px) + ("" if n(y - py).startswith("-") else " ") + n(y - py))
        px, py = x, y
    return "".join(out) + ("z" if close else "")


def sky(R):
    """Everything on the disc that does not depend on the theme, scaled from the unit circle."""
    raw = json.loads((HERE / "sky.json").read_text(encoding="utf-8"))
    pts = lambda flat: [(flat[i] * R / 10000, flat[i + 1] * R / 10000) for i in range(0, len(flat), 2)]
    s = {"mw": ["".join(poly(pts(p)) for p in level) for level in raw["mw"]],
         "stars": {int(k): "".join(f"M{n(x)} {n(y)}h0" for x, y in pts(v)) for k, v in sorted(raw["stars"].items())},
         "lines": "".join(poly(pts(p), False) for p in raw["lines"]), "marks": {}}
    # the brightest objects of each kind, kept a little apart so each can be counted
    taken = []
    for kind in ("agent", "command", "hook", "skill"):
        got = []
        for gap in (15, 12, 9.5, 7):
            for x, y in pts(raw["marks"][kind]):
                if len(got) < COUNTS[kind] and all(math.hypot(x - a, y - b) > gap for a, b in taken):
                    got.append((x, y)); taken.append((x, y))
        assert len(got) == COUNTS[kind], f"only {len(got)} places for {COUNTS[kind]} {kind}s: widen the list in sky.json"
        s["marks"][kind] = got
    tilt, ecl = math.radians(23.44), []  # the ecliptic
    for i in range(0, 360, 4):
        lam = math.radians(i)
        ecl.append(proj(math.degrees(math.atan2(math.sin(lam) * math.cos(tilt), math.cos(lam))),
                        math.degrees(math.asin(math.sin(tilt) * math.sin(lam))), R))
    s["ecl"] = poly(ecl)
    return s


class Face:
    def __init__(self, file, family, axes=None):
        self.font = TTFont(FONTS / file, recalcTimestamp=False)  # same input, same file
        if axes:
            self.font = instantiateVariableFont(self.font, axes)
        self.family, self.used = family, set()
        self.cmap, self.hmtx, self.upm = self.font.getBestCmap(), self.font["hmtx"], self.font["head"].unitsPerEm

    def width(self, text, size, track=0):
        return sum(self.hmtx[self.cmap[ord(c)]][0] for c in text) * size / self.upm + track * len(text)

    def outline(self, text, x, y, size, track=0):
        gs, k, out = self.font.getGlyphSet(), size / self.upm, []
        for c in text:
            pen = SVGPathPen(gs, n)
            gs[self.cmap[ord(c)]].draw(TransformPen(pen, (k, 0, 0, -k, x, y)))
            out.append(pen.getCommands())
            x += self.hmtx[self.cmap[ord(c)]][0] * k + track
        return "".join(out), x - track

    def css(self):
        o = subset.Options(); o.flavor = "woff2"; o.layout_features = ["kern"]; o.hinting = False; o.name_IDs = [0, 13, 14]
        sub = subset.Subsetter(o); sub.populate(text="".join(sorted(self.used | set("0123456789")))); sub.subset(self.font)
        self.font.flavor = "woff2"; buf = io.BytesIO(); self.font.save(buf)
        return f"@font-face{{font-family:{self.family};src:url(data:font/woff2;base64,{base64.b64encode(buf.getvalue()).decode()})}}"


def build(theme, phone):
    t, rk = THEMES[theme], RIMKIND[theme]
    W, H = (640, 920) if phone else (1280, 600)
    R, cx, cy = (306, 320, 892) if phone else (420, 964, 590)
    BAND = 40
    label, text, wide = Face("routed-gothic.ttf", "L"), Face("jost.ttf", "J", {"wght": 440}), Face("routed-gothic-wide.ttf", "W")
    s = sky(R)
    o = []

    def T(face, x, y, size, string, fill, extra=""):
        face.used |= set(string)
        return f'<text x="{n(x)}" y="{n(y)}" font-family="{face.family},sans-serif" font-size="{size}" fill="{fill}"{extra}>{string}</text>'

    def mark(kind, x, y, k=1.0, colors=None, edge=None, spin=0):
        c, e = (colors or t)[kind], edge or t["edge"]
        if kind == "skill":
            return f'<circle cx="{n(x)}" cy="{n(y)}" r="{n(5.6*k)}" fill="{c}" stroke="{e}" stroke-width="{n(1.3*k)}" stroke-dasharray="{n(1.5*k)} {n(1.45*k)}"/>'
        if kind == "hook":
            return f'<ellipse cx="{n(x)}" cy="{n(y)}" rx="{n(7.4*k)}" ry="{n(3.5*k)}" fill="{c}" transform="rotate({spin} {n(x)} {n(y)})"/>'
        if kind == "command":
            return f'<rect x="{n(x-4.7*k)}" y="{n(y-4.7*k)}" width="{n(9.4*k)}" height="{n(9.4*k)}" fill="{c}"/>'
        line = c if colors else t["ink"]
        return (f'<path d="M{n(x-5.4*k)} {n(y)}a{n(5.4*k)} {n(5.4*k)} 0 1 1 0 .1zM{n(x-5.4*k)} {n(y)}h{n(10.8*k)}M{n(x)} {n(y-5.4*k)}v{n(10.8*k)}" '
                f'fill="{c if not colors else "none"}" stroke="{line}" stroke-width="{n(1.4*k)}"/>')

    # ring: lay the names out with equal gaps, then read off where the dial must stop
    rt, size, track = R + BAND / 2 - 5.2, 17, .7
    circ = 2 * math.pi * rt
    names = list(NAMES)
    for drop in (None, "sql-guard", "gsap", "scrapepipe", "/audit", "shell-policy", "/new-web", "slide-craft", "ship-verify", "/remember", "prompt-router", "hyperframes"):
        names = [x for x in names if x[0] != drop]
        own = [20 + label.width(nm, size, track) for nm, _, _ in names]
        window = max(L for L, x in zip(own, names) if x[2]) + 22
        lens = [window if x[2] else L for L, x in zip(own, names)]
        gap = (circ - sum(lens)) / len(names)
        if gap > 13:
            break
    assert gap > 13, f"ring too full: {gap:.1f}"
    at, spots = 0, []
    for (nm, kind, ask), L in zip(names, lens):
        spots.append((at + L / 2) / circ * 360); at += L + gap
    first = spots[0]
    spots = [a - first for a in spots]
    stops = [(a, *names[i]) for i, a in enumerate(spots) if names[i][2]]
    STEP, TURN = 5.0, 1.3
    dur = STEP * len(stops)
    frames = []
    for i, (a, *_rest) in enumerate(stops):
        nxt = stops[i + 1][0] if i + 1 < len(stops) else 360
        frames.append(f"{n(i*STEP/dur*100)}%,{(i*STEP+STEP-TURN)/dur*100:.2f}%{{transform:rotate({-a:.2f}deg)}}")
    css = ["@keyframes t{" + "".join(frames) + "to{transform:rotate(-360deg)}}",
           f".d{{animation:t {n(dur)}s cubic-bezier(.6,0,.15,1) infinite}}",
           # the request fades in as the dial starts to turn; the answer as it lands
           "@keyframes q{" + f"0%{{opacity:0}}{.25/dur*100:.2f}%,{(STEP-.25)/dur*100:.2f}%{{opacity:1}}{STEP/dur*100:.2f}%,to{{opacity:0}}}}",
           "@keyframes w{" + f"0%{{opacity:0}}{.25/dur*100:.2f}%,{(STEP-TURN+.15)/dur*100:.2f}%{{opacity:1}}{(STEP-TURN+.4)/dur*100:.2f}%,to{{opacity:0}}}}",
           f".q{{animation:q {n(dur)}s linear infinite}}.w{{animation:w {n(dur)}s linear infinite}}",
           *[f".q{i}{{animation-delay:{n(i*STEP-TURN-dur)}s}}.w{i}{{animation-delay:{n(i*STEP-.35-dur)}s}}" for i in range(len(stops))],
           "@media(prefers-reduced-motion:reduce){.d,.q,.w{animation:none}}"]

    o.append(f'<rect width="{W}" height="{H}" fill="{t["bg"]}"/>')
    o.append(f'<g transform="translate({cx} {cy})">')
    o.append(f'<circle r="{R+BAND}" fill="{t["rim"]}"/><circle r="{R}" fill="{t["disc"]}"/>')
    o.append('<g class="d"><g clip-path="url(#c)">')
    o += [f'<path d="{d}" fill="{c}" fill-rule="evenodd"/>' for d, c in zip(s["mw"], t["mw"])]
    rings = "".join(f'<circle r="{n(abs(proj(0, dec, R)[1]))}"/>' for dec in (60, 30, 0))
    spokes = "".join(f"M{n(proj(h*15, 78, R)[0])} {n(proj(h*15, 78, R)[1])}L{n(proj(h*15, 90-LIMIT, R)[0])} {n(proj(h*15, 90-LIMIT, R)[1])}" for h in range(0, 24, 2))
    o.append(f'<g fill="none" stroke="{t["grid"]}" stroke-opacity="{t["gridop"]}">{rings}<path d="{spokes}"/></g>')
    o.append(f'<path d="{s["ecl"]}" fill="none" stroke="{t["ecl"]}" stroke-width="1.3" stroke-dasharray="9 5"/>')
    o.append(f'<path d="{s["lines"]}" fill="none" stroke="{t["line"]}" stroke-opacity="{t["lineop"]}"/></g>')
    widths = {0: 8.6, 1: 7.2, 2: 5.6, 3: 4.1, 4: 2.8, 5: 1.8}
    o.append(f'<g stroke="{t["star"]}" stroke-linecap="round">' + "".join(f'<path d="{d}" stroke-width="{widths[k]}"/>' for k, d in s["stars"].items()) + "</g>")
    for kind, pts in s["marks"].items():
        o.append("<g>" + "".join(mark(kind, x, y, 1.0, spin=(i * 47) % 180) for i, (x, y) in enumerate(pts)) + "</g>")
    ticks = "".join(f"M{n((R+.5)*math.sin(a))} {n(-(R+.5)*math.cos(a))}L{n((R+q)*math.sin(a))} {n(-(R+q)*math.cos(a))}"
                    for i in range(144) for a, q in [(math.radians(i * 2.5), 7 if i % 6 == 0 else 4)])
    o.append(f'<path d="{ticks}" stroke="{t["rimtext"]}" stroke-opacity=".75"/>')
    label.used |= set("".join(nm for nm, _, _ in names))
    ring = []
    for (nm, kind, _), a, L in zip(names, spots, own):
        off = math.radians(a - (L / 2 - 6) / rt * 180 / math.pi)
        rm = rt + 5.2
        ring.append(mark(kind, rm * math.sin(off), -rm * math.cos(off), .95, rk, t["rim"], spin=round(math.degrees(off))))
        start = (a + 180 + (-L / 2 + 20) / rt * 180 / math.pi) / 360 * circ
        ring.append(f'<text><textPath href="#r" startOffset="{n(start)}">{nm}</textPath></text>')
    o.append(f'<g font-family="L,sans-serif" font-size="{size}" letter-spacing="{track}" fill="{t["rimtext"]}">' + "".join(ring) + "</g>")
    o.append("</g>")  # end of the turning part

    # fixed pointer: a window on the ring, with a notch above it
    half = window / 2 / rt
    r1, r2 = R + 1, R + BAND + 4
    p = lambda r, a: f"{n(r*math.sin(a))} {n(-r*math.cos(a))}"
    o.append(f'<path d="M{p(r1,-half)}A{r1} {r1} 0 0 1 {p(r1,half)}L{p(r2,half)}A{r2} {r2} 0 0 0 {p(r2,-half)}Z" fill="none" stroke="{t["ptr"]}" stroke-width="3.5" stroke-linejoin="round"/>')
    o.append(f'<path d="M-9 {-r2-13}h18L0 {-r2-1}z" fill="{t["ptr"]}"/></g>')

    # what was asked, and what answers it
    qx = cx
    for i, (_, nm, kind, ask) in enumerate(stops):
        big = 30
        w = label.width(nm, big, .8) + 30
        y = cy - r2 - 28
        hide = ' opacity="0"' if i else ""
        o.append(T(text, qx, y - 38, 23, ask, t["body"], f' text-anchor="middle" class="q q{i}"{hide}'))
        o.append(f'<g class="w w{i}"{hide}>' + mark(kind, qx - w / 2 + 9, y - 10, 1.65)
                 + T(label, qx - w / 2 + 30, y, big, nm, t["ink"], ' letter-spacing=".8"') + "</g>")

    # text block
    x = 64 if not phone else 40
    y0 = 156 if not phone else 112
    k = 124 if not phone else 112
    d, _ = wide.outline("ATLAS", x - 8, y0, k, 2)
    o.append(f'<path d="{d}" fill="{t["ink"]}" stroke="{t["ink"]}" stroke-width="2.4" stroke-linejoin="round"/>')
    ps, lh = (36, 43) if not phone else (37, 44)
    for i, line in enumerate(PHRASE):
        o.append(T(text, x, y0 + 74 + i * lh, ps, line, t["ink"]))
    ab, ah = (21, 29) if not phone else (24, 32)
    for i, line in enumerate(ABOUT):
        o.append(T(text, x, y0 + 74 + lh + 46 + i * ah, ab, line, t["body"]))
    ly = y0 + 74 + lh + 46 + ah + (62 if not phone else 56)
    fs, col = (23, 212) if not phone else (25, 226)
    for i, (kind, count) in enumerate(COUNTS.items()):
        gx, gy = x + i % 2 * col, ly + i // 2 * 41
        o.append(mark(kind, gx + 10, gy - 8, 1.65, spin=-25))
        o.append(T(label, gx + 30, gy, fs, f"{count} {kind}s", t["ink"], ' letter-spacing=".4"'))
    if not phone:
        o.append(T(text, x, ly + 41 + 44, 18, "Every symbol on the chart", t["body"]))
        o.append(T(text, x, ly + 41 + 68, 18, "is one of these.", t["body"]))

    defs = (f'<defs><clipPath id="c"><circle r="{R}"/></clipPath>'
            f'<path id="r" d="M0 {n(rt)}' + f"A{n(rt)} {n(rt)} 0 0 1 0 {n(-rt)}A{n(rt)} {n(rt)} 0 0 1 0 {n(rt)}" * 2 + '"/></defs>')
    alt = "ATLAS: skills, guardrails and memory for Claude Code. A star chart turns to the tool that answers each request."
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" role="img" aria-label="{alt}"><title>{alt}</title>'
           f'<style>{label.css()}{text.css()}{"".join(css)}</style>{defs}{"".join(o)}</svg>\n')
    name = OUT / f"atlas-banner-{theme}{'-phone' if phone else ''}.svg"
    name.write_text(svg, encoding="utf-8", newline="\n")
    print(name.name, f"{len(svg.encode())/1024:.0f} KB", f"gap {gap:.1f}", "stops", [round(a) for a, *_ in stops])


for theme in THEMES:
    for phone in (False, True):
        build(theme, phone)
