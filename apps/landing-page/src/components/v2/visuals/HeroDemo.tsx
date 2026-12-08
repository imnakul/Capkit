"use client";

import * as React from "react"
import { useEffect, useRef, useState } from "react"
import { motion, useInView, useReducedMotion, type Transition } from "framer-motion"

interface Props {
    accent: string
    style?: React.CSSProperties
}

const INK = "#F2F2F3"
const MUTED = "#8B909A"
const DIM = "#5E636D"
const LINE = "rgba(255,255,255,0.08)"
const SURF = "#222429"
const SURF2 = "#2A2C32"
const DARK = "var(--token-ATIq2UhXP, #140803)"
// Plus Jakarta Sans draws mixed-case text ~0.08em below the centre of its line box.
// --font-pjs-optical (next/font/local in app/v2/fonts.ts) aliases the same file with rebalanced ascent and descent,
// so text in pills, keycaps and buttons sits optically centred.
const FONT = 'var(--font-pjs-optical), "Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif'
const MASK_V = "linear-gradient(to bottom, #000 78%, transparent 100%)"
const MASK_H = "linear-gradient(to right, transparent 0%, #000 3%, #000 97%, transparent 100%)"
// Phase timeline: 0 idle, 1 shortcut + freeze, 2 select, 3 toolbar, 4 annotate, 5 redact, 6 copied
const DURATIONS = [1700, 1100, 1500, 900, 1600, 1400, 2100]
const STATIC_PHASE = 5
const SEL = { l: 19.5, t: 17, w: 57, h: 66 }
const SOFT: Transition = { duration: 0.55, ease: [0.22, 1, 0.36, 1] }
const DRAG: Transition = { duration: 1.2, ease: [0.65, 0, 0.35, 1] }
const TOOL = 34
const STAGE_W = 1072
const STAGE_H = 600

function pct(n: number): string {
    return n + "%"
}

function usePhase(live: boolean): number {
    const [phase, setPhase] = useState(0)
    const [wasLive, setWasLive] = useState(live)
    // Restart from the first phase whenever the loop resumes (render-time reset, not an effect).
    if (live !== wasLive) {
        setWasLive(live)
        setPhase(0)
    }
    useEffect(() => {
        if (!live) return
        let current = 0
        let id = 0
        const tick = (): void => {
            id = window.setTimeout(() => {
                current = (current + 1) % DURATIONS.length
                setPhase(current)
                tick()
            }, DURATIONS[current])
        }
        tick()
        return () => window.clearTimeout(id)
    }, [live])
    return live ? phase : STATIC_PHASE
}

function useSize(ref: React.RefObject<HTMLDivElement | null>): { w: number; h: number } {
    const [size, setSize] = useState({ w: 1072, h: 560 })
    useEffect(() => {
        const el = ref.current
        if (!el || typeof ResizeObserver === "undefined") return
        const ro = new ResizeObserver((entries) => {
            const r = entries[0].contentRect
            if (r.width > 0 && r.height > 0) setSize({ w: r.width, h: r.height })
        })
        ro.observe(el)
        return () => ro.disconnect()
    }, [ref])
    return size
}

function Box(p: { l: number; t: number; w: number; h: number; style?: React.CSSProperties; children?: React.ReactNode }): React.ReactElement {
    return <div style={{ position: "absolute", left: pct(p.l), top: pct(p.t), width: pct(p.w), height: pct(p.h), ...p.style }}>{p.children}</div>
}

function Keycap({ label }: { label: string }): React.ReactElement {
    return (
        <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", minWidth: 34, height: 34, padding: "0 10px", borderRadius: 8, fontSize: 14, fontWeight: 600, color: INK, background: "#30333A", border: "1px solid rgba(255,255,255,0.14)", boxShadow: "inset 0 -3px 0 rgba(0,0,0,0.4), 0 12px 30px rgba(0,0,0,0.5)" }}>
            {label}
        </span>
    )
}

type ToolKind = "rect" | "arrow" | "pen" | "text" | "blur" | "step"

function ToolIcon({ kind }: { kind: ToolKind }): React.ReactElement {
    const c = { fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round" as const, strokeLinejoin: "round" as const }
    return (
        <svg width="15" height="15" viewBox="0 0 14 14">
            {kind === "rect" && <rect x="2" y="3" width="10" height="8" rx="1.5" {...c} />}
            {kind === "arrow" && <path d="M3 11 L11 3 M6 3 H11 V8" {...c} />}
            {kind === "pen" && <path d="M3 11 L3.8 8.2 L9.8 2.2 L11.8 4.2 L5.8 10.2 Z" {...c} />}
            {kind === "text" && <path d="M3 3 H11 M7 3 V12" {...c} />}
            {kind === "blur" && <path d="M2 2h4v4H2z M8 8h4v4H8z M8 2h4v4H8z M2 8h4v4H2z" fill="currentColor" opacity="0.8" />}
            {kind === "step" && (
                <g>
                    <circle cx="7" cy="7" r="5" {...c} />
                    <path d="M6.4 5.4 L7.4 4.8 V9.4" {...c} />
                </g>
            )}
        </svg>
    )
}

function App(): React.ReactElement {
    const nav = ["Overview", "Deploys", "Incidents", "Secrets", "Settings"]
    const bars = [30, 44, 36, 52, 40, 48, 38, 56, 92, 50, 42, 46]
    return (
        <>
            <Box l={3} t={4} w={94} h={100} style={{ background: SURF, border: "1px solid " + LINE, borderRadius: 14, boxShadow: "0 40px 100px rgba(0,0,0,0.5)" }} />
            <div style={{ position: "absolute", left: "calc(3% + 14px)", top: "calc(4% + 13px)", display: "flex", gap: 7 }}>
                {[0, 1, 2].map((i) => (
                    <span key={i} style={{ width: 9, height: 9, borderRadius: 9, background: "rgba(255,255,255,0.14)" }} />
                ))}
            </div>
            <Box l={3} t={10} w={15} h={94} style={{ borderRight: "1px solid " + LINE }}>
                <div style={{ position: "absolute", left: "12%", top: 16, display: "flex", alignItems: "center", gap: 8, fontSize: 13, fontWeight: 700, color: INK }}>
                    <span style={{ width: 16, height: 16, borderRadius: 5, background: "linear-gradient(135deg, #6E7480, #3A3E46)" }} />
                    Relay
                </div>
                {nav.map((n, i) => (
                    <div key={n} style={{ position: "absolute", left: "8%", right: "8%", top: 58 + i * 32, height: 26, borderRadius: 7, display: "flex", alignItems: "center", paddingLeft: 10, fontSize: 12, fontWeight: 500, color: i === 1 ? INK : MUTED, background: i === 1 ? "rgba(255,255,255,0.06)" : "transparent" }}>
                        {n}
                    </div>
                ))}
            </Box>
            <div style={{ position: "absolute", left: "21%", top: "calc(4% + 30px)", fontSize: 16, fontWeight: 700, color: INK, letterSpacing: "-0.01em" }}>Release dashboard</div>
            <div style={{ position: "absolute", left: "21%", top: "calc(4% + 52px)", fontSize: 12, color: DIM, fontWeight: 500 }}>Week 49 · production</div>
            <div style={{ position: "absolute", right: "6%", top: "calc(4% + 32px)", display: "flex" }}>
                {["#8B909A", "#5E636D", "#3A3E46"].map((c, i) => (
                    <span key={c} style={{ width: 24, height: 24, borderRadius: 24, background: c, border: "2px solid " + SURF, marginLeft: i ? -8 : 0 }} />
                ))}
            </div>
            <Box l={21} t={20} w={44} h={38} style={{ background: SURF2, border: "1px solid " + LINE, borderRadius: 12 }}>
                <div style={{ position: "absolute", left: 14, top: 12, fontSize: 12, color: MUTED, fontWeight: 600 }}>Deploys this week</div>
                {bars.map((h, i) => (
                    <div key={i} style={{ position: "absolute", left: 6 + i * 7.5 + "%", bottom: "12%", width: "4.5%", height: h * 0.62 + "%", borderRadius: 3, background: i === 8 ? "rgba(242,242,243,0.75)" : "rgba(255,255,255,0.13)" }} />
                ))}
            </Box>
            <Box l={67} t={20} w={27} h={38} style={{ background: SURF2, border: "1px solid " + LINE, borderRadius: 12 }}>
                <div style={{ position: "absolute", left: 14, top: 12, fontSize: 12, color: MUTED, fontWeight: 600 }}>Error rate</div>
                <div style={{ position: "absolute", left: 14, top: 36, fontSize: 30, color: INK, fontWeight: 700, letterSpacing: "-0.03em" }}>0.42%</div>
                <svg viewBox="0 0 100 30" preserveAspectRatio="none" style={{ position: "absolute", left: "8%", right: "8%", bottom: "14%", width: "84%", height: "30%" }}>
                    <path d="M0 22 L12 18 L24 20 L36 12 L48 16 L60 9 L72 13 L84 6 L100 8" fill="none" stroke="rgba(255,255,255,0.35)" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
                </svg>
            </Box>
            <Box l={21} t={61} w={73} h={34} style={{ background: SURF2, border: "1px solid " + LINE, borderRadius: 12 }} />
            <div style={{ position: "absolute", left: "calc(21% + 14px)", top: "calc(61% + 12px)", fontSize: 12, color: MUTED, fontWeight: 600 }}>Secrets</div>
            {[
                { k: "Production API key", v: "sk_live_51Hx8Kq2Vb9fQ2", t: 68.5 },
                { k: "Webhook secret", v: "whsec_7Tq9mPz2Lm2", t: 76.5 },
            ].map((r) => (
                <React.Fragment key={r.k}>
                    <div style={{ position: "absolute", left: "calc(21% + 14px)", top: pct(r.t), fontSize: 13, color: INK, fontWeight: 500, lineHeight: "26px" }}>{r.k}</div>
                    <div style={{ position: "absolute", left: "45%", top: pct(r.t), fontSize: 13, color: INK, fontWeight: 500, lineHeight: "26px", fontVariantNumeric: "tabular-nums" }}>{r.v}</div>
                </React.Fragment>
            ))}
        </>
    )
}

export function HeroDemo(props: Props): React.ReactElement {
    const { accent = "#FF5A1F", style } = props
    const ref = useRef<HTMLDivElement>(null)
    const size = useSize(ref)
    const inView = useInView(ref, { amount: 0.3 })
    const reduce = useReducedMotion()
    const live = inView && !reduce
    const phase = usePhase(live)
    const scale = Math.min(size.w / STAGE_W, size.h / STAGE_H)
    const frozen = phase >= 1 && phase <= 5
    const selecting = phase >= 2 && phase <= 5
    const toolbar = phase >= 3 && phase <= 5
    const annotate = phase >= 4 && phase <= 5
    const redact = phase === 5
    const copied = phase === 6
    const X = (p: number): number => (p / 100) * STAGE_W
    const Y = (p: number): number => (p / 100) * STAGE_H
    const tools: ToolKind[] = ["rect", "arrow", "pen", "text", "blur", "step"]
    const tbLeft = X(SEL.l + SEL.w) + 12
    const tbTop = Y(SEL.t)
    const toolY = (i: number): number => tbTop + 6 + i * TOOL + 15
    const copyY = tbTop + 6 + tools.length * TOOL + 10 + 17
    const activeTool = phase === 4 ? 1 : phase === 5 ? 4 : -1
    const cursors = [
        { x: X(62), y: Y(48) },
        { x: X(SEL.l), y: Y(SEL.t) },
        { x: X(SEL.l + SEL.w), y: Y(SEL.t + SEL.h) },
        { x: tbLeft + 21, y: toolY(1) },
        { x: tbLeft + 21, y: toolY(1) },
        { x: tbLeft + 21, y: toolY(4) },
        { x: tbLeft + 30, y: copyY },
    ]
    const cur = cursors[phase]
    const dragging = phase === 2
    return (
        <div
            ref={ref}
            role="img"
            aria-label="CapKit demo: a shortcut freezes the screen, a region is selected, annotated with an arrow, a secret is blurred, and the result is copied."
            style={{ position: "relative", width: "100%", height: "100%", minWidth: 280, minHeight: 200, overflow: "hidden", fontFamily: FONT, userSelect: "none", WebkitMaskImage: MASK_V + ", " + MASK_H, maskImage: MASK_V + ", " + MASK_H, WebkitMaskComposite: "source-in", maskComposite: "intersect", ...style }}
        >
            <div style={{ position: "absolute", left: "50%", top: 0, width: STAGE_W, height: STAGE_H, transform: "translateX(-50%) scale(" + scale + ")", transformOrigin: "top center" }}>
            <div style={{ position: "absolute", inset: 0, background: "radial-gradient(70% 55% at 50% 0%, color-mix(in srgb, var(--token-e8nrHowCo, #FF5A1F) 10%, transparent), transparent 70%), #1C1D22" }} />
            <App />

            {/* redaction on the API key values */}
            {[68.5, 76.5].map((t, i) => (
                <motion.div
                    key={t}
                    initial={false}
                    animate={{ scaleX: redact ? 1 : 0, opacity: redact ? 1 : 0 }}
                    transition={{ duration: 0.6, ease: [0.65, 0, 0.35, 1], delay: redact ? i * 0.15 : 0 }}
                    style={{ position: "absolute", zIndex: 3, left: "44.5%", top: pct(t), width: "20%", height: 26, borderRadius: 5, transformOrigin: "left center", backdropFilter: "blur(7px)", WebkitBackdropFilter: "blur(7px)", background: i === 0 ? "rgba(40,43,50,0.4)" : "repeating-conic-gradient(#3b3e46 0% 25%, #2a2d34 0% 50%) 0 0 / 10px 10px" }}
                />
            ))}

            {/* annotations */}
            <motion.div
                initial={false}
                animate={{ opacity: annotate ? 1 : 0, scale: annotate ? 1 : 0.92 }}
                transition={SOFT}
                style={{ position: "absolute", zIndex: 3, left: "49%", top: "28%", width: "4%", height: "27%", border: "2px solid " + accent, borderRadius: 5 }}
            />
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", zIndex: 3, overflow: "visible", pointerEvents: "none" }}>
                <motion.path
                    d="M 33 52 C 36 42, 41 35, 48 32.5 M 48 32.5 L 45.6 31.4 M 48 32.5 L 46.6 35.2"
                    fill="none"
                    stroke={accent}
                    strokeWidth={2.6}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    vectorEffect="non-scaling-stroke"
                    initial={false}
                    animate={{ opacity: annotate ? 1 : 0 }}
                    transition={{ duration: annotate ? 0.8 : 0.3, ease: [0.65, 0, 0.35, 1], delay: annotate ? 0.15 : 0 }}
                />
            </svg>
            <motion.div
                initial={false}
                animate={{ opacity: annotate ? 1 : 0, y: annotate ? 0 : 6 }}
                transition={{ ...SOFT, delay: annotate ? 0.5 : 0 }}
                style={{ position: "absolute", zIndex: 3, left: "54.5%", top: "27%", display: "flex", alignItems: "center", gap: 8 }}
            >
                <span style={{ width: 24, height: 24, borderRadius: 24, background: accent, color: DARK, fontSize: 12, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center" }}>1</span>
                <span style={{ fontSize: 12, fontWeight: 600, color: INK, background: "rgba(30,32,37,0.94)", padding: "5px 9px", borderRadius: 7, border: "1px solid " + LINE, whiteSpace: "nowrap" }}>v2 deploy</span>
            </motion.div>

            {/* frozen overlay + selection */}
            <motion.div
                initial={false}
                animate={{
                    left: pct(SEL.l),
                    top: pct(SEL.t),
                    width: pct(selecting ? SEL.w : 0),
                    height: pct(selecting ? SEL.h : 0),
                    boxShadow: "0 0 0 4000px rgba(6,7,9," + (frozen ? 0.6 : 0) + ")",
                    borderColor: selecting ? accent : "color-mix(in srgb, var(--token-e8nrHowCo, #FF5A1F) 0%, transparent)",
                }}
                transition={{ default: dragging ? DRAG : SOFT, boxShadow: { duration: 0.45 } }}
                style={{ position: "absolute", zIndex: 2, borderWidth: 1.5, borderStyle: "solid", borderRadius: 4, pointerEvents: "none" }}
            >
                <motion.div
                    initial={false}
                    animate={{ opacity: selecting ? 1 : 0 }}
                    transition={SOFT}
                    style={{ position: "absolute", left: -1.5, top: -30, background: accent, color: DARK, fontSize: 12, fontWeight: 700, padding: "4px 9px", borderRadius: 6, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}
                >
                    {Math.round(X(SEL.w) * 1.5)} × {Math.round(Y(SEL.h) * 1.5)}
                </motion.div>
                {[
                    { left: -4.5, top: -4.5 },
                    { right: -4.5, top: -4.5 },
                    { left: -4.5, bottom: -4.5 },
                    { right: -4.5, bottom: -4.5 },
                ].map((pos, i) => (
                    <motion.span key={i} initial={false} animate={{ opacity: selecting && !dragging ? 1 : 0 }} style={{ position: "absolute", width: 8, height: 8, borderRadius: 2, background: "#fff", border: "1.5px solid " + accent, ...pos }} />
                ))}
            </motion.div>

            {/* vertical toolbar beside the selection */}
            <motion.div
                initial={false}
                animate={{ opacity: toolbar ? 1 : 0, x: toolbar ? 0 : -8 }}
                transition={SOFT}
                style={{ position: "absolute", zIndex: 4, left: tbLeft, top: tbTop, display: "flex", flexDirection: "column", gap: 4, padding: 5, borderRadius: 12, background: "rgba(36,38,44,0.95)", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 20px 50px rgba(0,0,0,0.55)" }}
            >
                {tools.map((k, i) => (
                    <motion.div key={k} initial={false} animate={{ background: i === activeTool ? accent : "rgba(255,255,255,0)", color: i === activeTool ? DARK : MUTED }} transition={{ duration: 0.25 }} style={{ width: 30, height: 30, borderRadius: 8, display: "flex", alignItems: "center", justifyContent: "center" }}>
                        <ToolIcon kind={k} />
                    </motion.div>
                ))}
                <div style={{ height: 1, background: LINE, margin: "3px 2px" }} />
                <motion.div initial={false} animate={{ background: copied ? accent : "rgba(255,255,255,0.06)", color: copied ? DARK : INK }} style={{ width: 30, height: 30, borderRadius: 8, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 700 }}>
                    C
                </motion.div>
            </motion.div>

            {/* shortcut keycaps */}
            <motion.div
                initial={false}
                animate={{ opacity: phase === 1 ? 1 : 0, y: phase === 1 ? 0 : -10, scale: phase === 1 ? 1 : 0.96 }}
                transition={SOFT}
                style={{ position: "absolute", zIndex: 6, left: "50%", top: "5%", x: "-50%", display: "flex", alignItems: "center", gap: 8, color: MUTED, fontSize: 14, fontWeight: 600 }}
            >
                <Keycap label="Alt" />+<Keycap label="Shift" />+<Keycap label="S" />
            </motion.div>

            {/* copied toast */}
            <motion.div
                initial={false}
                animate={{ opacity: copied ? 1 : 0, y: copied ? 0 : -10 }}
                transition={SOFT}
                style={{ position: "absolute", zIndex: 6, left: "50%", top: "5%", x: "-50%", display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderRadius: 12, background: "rgba(36,38,44,0.96)", border: "1px solid rgba(255,255,255,0.12)", boxShadow: "0 20px 50px rgba(0,0,0,0.55)", whiteSpace: "nowrap" }}
            >
                <span style={{ width: 20, height: 20, borderRadius: 20, background: accent, display: "flex", alignItems: "center", justifyContent: "center" }}>
                    <svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke={DARK} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2.5 6.2 L5 8.5 L9.5 3.5" /></svg>
                </span>
                <span style={{ fontSize: 13, fontWeight: 600, color: INK }}>Copied to clipboard</span>
                <span style={{ fontSize: 12, fontWeight: 500, color: DIM }}>Back to work</span>
            </motion.div>

            {/* cursor */}
            <motion.div
                initial={false}
                animate={{ x: cur.x, y: cur.y }}
                transition={phase === 2 ? DRAG : { duration: 0.8, ease: [0.65, 0, 0.35, 1] }}
                style={{ position: "absolute", left: 0, top: 0, zIndex: 9, pointerEvents: "none" }}
            >
                {frozen && !toolbar ? (
                    <svg width="22" height="22" viewBox="0 0 22 22" style={{ marginLeft: -11, marginTop: -11 }}>
                        <path d="M11 1 V21 M1 11 H21" stroke="#fff" strokeWidth="1.5" />
                        <path d="M11 1 V21 M1 11 H21" stroke={accent} strokeWidth="1.5" strokeDasharray="2 3" />
                    </svg>
                ) : (
                    <svg width="18" height="22" viewBox="0 0 16 20">
                        <path d="M1 1 L1 16 L5 12 L8 19 L11 17.6 L8 11 L14 11 Z" fill="#fff" stroke="#0b0c0e" strokeWidth="1.2" strokeLinejoin="round" />
                    </svg>
                )}
            </motion.div>
            </div>
        </div>
    )
}
