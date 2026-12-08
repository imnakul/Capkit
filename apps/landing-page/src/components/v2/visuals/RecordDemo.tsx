"use client";

import * as React from "react"
import { useEffect, useRef, useState } from "react"
import { motion, useAnimationFrame, useInView, useMotionValue, useReducedMotion, useTransform } from "framer-motion"

interface Props {
    style?: React.CSSProperties
}

// Plus Jakarta Sans draws mixed-case text ~0.08em below the centre of its line box.
// --font-pjs-optical (next/font/local in app/v2/fonts.ts) aliases the same file with rebalanced ascent and descent,
// so text in pills, keycaps and buttons sits optically centred.
const FONT = 'var(--font-pjs-optical), "Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif'
const INK = "#F2F2F3"
const MUTED = "#8B909A"
const DIM = "#6B707A"
const LINE = "rgba(255,255,255,0.08)"
const ACC = "var(--token-e8nrHowCo, #E2774F)"
const ON = "var(--token-ATIq2UhXP, #1A0D07)"
const tint = (p: number): string => "color-mix(in srgb, " + ACC + " " + p + "%, transparent)"
const pct = (n: number): string => n + "%"

function useSize(ref: React.RefObject<HTMLDivElement | null>, w0: number, h0: number): { w: number; h: number } {
    const [size, setSize] = useState({ w: w0, h: h0 })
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

function Bar(p: { l: number; t: number; w: number; h?: number; o?: number; color?: string }): React.ReactElement {
    return <div style={{ position: "absolute", left: pct(p.l), top: pct(p.t), width: pct(p.w), height: p.h ?? 6, borderRadius: 99, background: p.color ?? "rgba(255,255,255," + (p.o ?? 0.1) + ")" }} />
}

const STAGE_W = 1072
const STAGE_H = 560
const LOOP = 9000
const STATIC_P = 0.27
const SURF = "#222429"
// Click targets inside the recorded screen (fractions of the preview)
const A = { x: 0.8, y: 0.2 }
const B = { x: 0.3, y: 0.2 }
// Audio waveform bar heights. Rounded so the server and browser render identical strings:
// Math.sin/cos can differ in the last bit between JS engines, which broke hydration.
const WAVE_HEIGHTS: readonly string[] = Array.from({ length: 96 }, (_, i) => (18 + 70 * Math.abs(Math.sin(i * 0.7) * Math.cos(i * 0.23))).toFixed(2) + "%")

const MASK_V = "linear-gradient(to bottom, #000 93%, transparent 100%)"

function Toggle({ on }: { on: boolean }): React.ReactElement {
    return (
        <span style={{ width: 28, height: 16, borderRadius: 16, background: on ? ACC : "rgba(255,255,255,0.14)", position: "relative", display: "inline-block", flexShrink: 0 }}>
            <span style={{ position: "absolute", top: 2, left: on ? 14 : 2, width: 12, height: 12, borderRadius: 12, background: on ? ON : "#C9CBD1" }} />
        </span>
    )
}

function Seg({ items, active }: { items: string[]; active: number }): React.ReactElement {
    return (
        <span style={{ display: "flex", gap: 2, padding: 2, borderRadius: 7, background: "rgba(0,0,0,0.25)", border: "1px solid " + LINE }}>
            {items.map((t, i) => (
                <span key={t} style={{ fontSize: 10, fontWeight: 600, padding: "3px 7px", borderRadius: 5, color: i === active ? INK : MUTED, background: i === active ? "rgba(255,255,255,0.1)" : "transparent" }}>{t}</span>
            ))}
        </span>
    )
}

function Row({ label, children }: { label: string; children: React.ReactNode }): React.ReactElement {
    return (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <span style={{ fontSize: 11, fontWeight: 600, color: MUTED }}>{label}</span>
            {children}
        </div>
    )
}

function Screen(): React.ReactElement {
    return (
        <div style={{ position: "absolute", inset: 0, background: "#1B1D22" }}>
            <Box l={0} t={0} w={18} h={100} style={{ borderRight: "1px solid " + LINE, background: "rgba(255,255,255,0.02)" }} />
            <div style={{ position: "absolute", left: "3%", top: "6%", display: "flex", alignItems: "center", gap: 6, fontSize: 11, fontWeight: 700, color: INK }}>
                <span style={{ width: 12, height: 12, borderRadius: 4, background: "linear-gradient(135deg,#6E7480,#3A3E46)" }} />
                Orbit
            </div>
            {[18, 26, 34, 42].map((t, i) => (
                <Bar key={t} l={3} t={t} w={i === 0 ? 11 : 9} h={5} o={i === 0 ? 0.22 : 0.1} />
            ))}
            <Box l={22} t={13} w={22} h={13} style={{ borderRadius: 7, background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", display: "flex", alignItems: "center", paddingLeft: 9, fontSize: 10.5, color: DIM, fontWeight: 500 }}>
                <svg width="10" height="10" viewBox="0 0 24 24" style={{ marginRight: 6 }}><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="2.4" /><path d="M20 20 L16 16" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" /></svg>
                <TypedQuery />
            </Box>
            <Box l={68} t={13} w={24} h={13} style={{ borderRadius: 7, background: ACC, color: ON, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 10.5, fontWeight: 700 }}>+ New project</Box>
            <div style={{ position: "absolute", left: "22%", top: "33%", fontSize: 12.5, fontWeight: 700, color: INK }}>Projects</div>
            {[44, 56, 68, 80].map((t, i) => (
                <React.Fragment key={t}>
                    <Box l={22} t={t} w={70} h={9} style={{ borderRadius: 6, background: "rgba(255,255,255,0.035)", border: "1px solid " + LINE }} />
                    <Bar l={24} t={t + 3.3} w={[24, 18, 28, 20][i]} h={5} o={0.18} />
                    <Bar l={70} t={t + 3.3} w={[10, 14, 8, 12][i]} h={5} o={0.08} />
                </React.Fragment>
            ))}
        </div>
    )
}

// Typing during the second zoom, driven by the shared progress value
const QueryContext = React.createContext<ReturnType<typeof useMotionValue<string>> | null>(null)
function TypedQuery(): React.ReactElement {
    const mv = React.useContext(QueryContext)
    return <motion.span style={{ color: INK }}>{mv ?? "Search"}</motion.span>
}

export function RecordDemo(props: Props): React.ReactElement {
    const ref = useRef<HTMLDivElement>(null)
    const size = useSize(ref, STAGE_W, STAGE_H)
    const scale = Math.min(size.w / STAGE_W, size.h / STAGE_H)
    const inView = useInView(ref, { amount: 0.25 })
    const reduce = useReducedMotion()
    const live = inView && !reduce
    const p = useMotionValue(STATIC_P)
    const start = useRef(0)

    useEffect(() => {
        if (!live) p.set(STATIC_P)
        start.current = 0
    }, [live, p])
    useAnimationFrame((t) => {
        if (!live) return
        if (!start.current) start.current = t - STATIC_P * LOOP * 0
        p.set(((t - start.current) % LOOP) / LOOP)
    })

    const zoom = useTransform(p, [0, 0.12, 0.18, 0.36, 0.42, 0.56, 0.62, 0.8, 0.86, 1], [1, 1, 1.85, 1.85, 1, 1, 1.75, 1.75, 1, 1])
    const originX = useTransform(p, (v) => (v < 0.49 ? A.x : B.x))
    const originY = useTransform(p, (v) => (v < 0.49 ? A.y : B.y))
    const curX = useTransform(p, [0, 0.12, 0.2, 0.45, 0.55, 0.6, 0.86, 1], [0.5, A.x, A.x, 0.55, B.x, B.x, 0.6, 0.5])
    const curY = useTransform(p, [0, 0.12, 0.2, 0.45, 0.55, 0.6, 0.86, 1], [0.75, A.y + 0.02, A.y + 0.02, 0.55, B.y + 0.02, B.y + 0.02, 0.7, 0.75])
    const curLeft = useTransform(curX, (v) => v * 100 + "%")
    const curTop = useTransform(curY, (v) => v * 100 + "%")
    const ripA = useTransform(p, [0.17, 0.19, 0.27], [0, 1, 0])
    const ripAS = useTransform(p, [0.17, 0.27], [0.3, 2])
    const ripB = useTransform(p, [0.57, 0.59, 0.67], [0, 1, 0])
    const ripBS = useTransform(p, [0.57, 0.67], [0.3, 2])
    const keys = useTransform(p, [0.6, 0.62, 0.66, 0.68], [0, 1, 1, 0])
    const typing = useTransform(p, [0.67, 0.69, 0.79, 0.81], [0, 1, 1, 0])
    const query = useTransform(p, (v) => {
        const full = "Q4 launch"
        if (v < 0.68) return "Search"
        if (v > 0.9) return "Search"
        const n = Math.min(full.length, Math.floor(((v - 0.68) / 0.1) * full.length))
        return full.slice(0, Math.max(1, n))
    })
    const head = useTransform(p, (v) => v * 100 + "%")

    const zoomChips = [
        { l: 12, w: 30, label: "Zoom 1.8× · click" },
        { l: 56, w: 30, label: "Zoom 1.7× · typing" },
    ]

    return (
        <div ref={ref} role="img" aria-label="CapKit recording editor: automatic zoom on clicks and typing, smooth cursor, webcam layer, keystroke labels, a timeline with zoom keyframes, and export under 25 MB." style={{ position: "relative", width: "100%", height: "100%", minWidth: 280, minHeight: 160, overflow: "hidden", fontFamily: FONT, userSelect: "none", WebkitMaskImage: MASK_V, maskImage: MASK_V, ...props.style }}>
            <div style={{ position: "absolute", left: "50%", top: 0, width: STAGE_W, height: STAGE_H, transform: "translateX(-50%) scale(" + scale + ")", transformOrigin: "top center" }}>
                <QueryContext.Provider value={query}>
                    <Box l={0} t={0} w={100} h={100} style={{ borderRadius: 16, background: SURF, border: "1px solid " + LINE, boxShadow: "0 40px 100px rgba(0,0,0,0.45)" }} />
                    {/* top bar */}
                    <div style={{ position: "absolute", left: 18, right: 18, top: 14, height: 30, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                        <span style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, fontWeight: 700, color: INK }}>
                            <span style={{ width: 8, height: 8, borderRadius: 8, background: "#FF5B4D", boxShadow: "0 0 8px rgba(255,91,77,0.6)" }} />
                            Product demo
                            <span style={{ fontWeight: 500, color: DIM }}>0:30 · 60 fps · cursor track</span>
                        </span>
                        <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            <Seg items={["Trim", "Look", "Zoom"]} active={2} />
                            <span style={{ fontSize: 11, fontWeight: 700, color: ON, background: ACC, padding: "6px 12px", borderRadius: 8 }}>Export</span>
                        </span>
                    </div>
                    {/* preview */}
                    <Box l={2} t={10} w={67} h={58} style={{ borderRadius: 12, overflow: "hidden", background: "radial-gradient(90% 90% at 20% 10%, " + tint(30) + ", transparent 60%), linear-gradient(135deg, #2C2F36, #1C1E23)", border: "1px solid " + LINE }}>
                        <div style={{ position: "absolute", left: "7%", top: "8%", right: "7%", bottom: "8%", borderRadius: 8, overflow: "hidden", boxShadow: "0 20px 50px rgba(0,0,0,0.45)" }}>
                            <motion.div style={{ position: "absolute", inset: 0, scale: zoom, originX, originY }}>
                                <Screen />
                                <motion.span style={{ position: "absolute", left: pct(A.x * 100), top: pct(A.y * 100 + 2), width: 26, height: 26, marginLeft: -13, marginTop: -13, borderRadius: 26, border: "2px solid " + ACC, opacity: ripA, scale: ripAS }} />
                                <motion.span style={{ position: "absolute", left: pct(B.x * 100), top: pct(B.y * 100 + 2), width: 26, height: 26, marginLeft: -13, marginTop: -13, borderRadius: 26, border: "2px solid " + ACC, opacity: ripB, scale: ripBS }} />
                                <motion.div style={{ position: "absolute", left: curLeft, top: curTop, zIndex: 3 }}>
                                    <svg width="14" height="18" viewBox="0 0 16 20"><path d="M1 1 L1 16 L5 12 L8 19 L11 17.6 L8 11 L14 11 Z" fill="#fff" stroke="#0b0c0e" strokeWidth="1.2" strokeLinejoin="round" /></svg>
                                </motion.div>
                            </motion.div>
                        </div>
                        <motion.div style={{ position: "absolute", left: "50%", bottom: "4%", x: "-50%", opacity: keys, display: "flex", gap: 4, padding: "5px 7px", borderRadius: 9, background: "rgba(20,21,25,0.85)", border: "1px solid rgba(255,255,255,0.12)", fontSize: 11, fontWeight: 700, color: INK }}>
                            <span style={{ padding: "2px 7px", borderRadius: 5, background: "#30333A" }}>Ctrl</span>
                            <span style={{ padding: "2px 7px", borderRadius: 5, background: "#30333A" }}>K</span>
                        </motion.div>
                        <motion.div style={{ position: "absolute", left: "50%", bottom: "4%", x: "-50%", opacity: typing, padding: "5px 10px", borderRadius: 9, background: "rgba(20,21,25,0.85)", border: "1px solid rgba(255,255,255,0.12)", fontSize: 11, fontWeight: 700, color: MUTED }}>
                            Typing…
                        </motion.div>
                        <div style={{ position: "absolute", right: "3%", bottom: "5%", width: 62, height: 62, borderRadius: 62, overflow: "hidden", border: "2px solid " + ACC, background: "linear-gradient(160deg, #4A5568, #2B303A)", boxShadow: "0 10px 30px rgba(0,0,0,0.45)" }}>
                            <span style={{ position: "absolute", left: "50%", top: "24%", width: 22, height: 22, marginLeft: -11, borderRadius: 22, background: "#C9B8A8" }} />
                            <span style={{ position: "absolute", left: "50%", top: "62%", width: 44, height: 30, marginLeft: -22, borderRadius: "22px 22px 0 0", background: "#5B6B85" }} />
                        </div>
                    </Box>
                    {/* settings panel */}
                    <Box l={70.5} t={10} w={27.5} h={58} style={{ borderRadius: 12, background: "#1E2024", border: "1px solid " + LINE, padding: 16, boxSizing: "border-box", display: "flex", flexDirection: "column", gap: 11 }}>
                        <span style={{ fontSize: 10, fontWeight: 700, letterSpacing: "0.12em", textTransform: "uppercase", color: DIM }}>Look</span>
                        <Row label="Auto zoom on clicks"><Toggle on /></Row>
                        <Row label="Smooth cursor"><Toggle on /></Row>
                        <Row label="Key labels"><Toggle on /></Row>
                        <Row label="Camera"><Seg items={["Circle", "Square", "Round"]} active={0} /></Row>
                        <div style={{ height: 1, background: LINE, margin: "2px 0" }} />
                        <span style={{ fontSize: 10, fontWeight: 700, letterSpacing: "0.12em", textTransform: "uppercase", color: DIM }}>Export</span>
                        <Row label="Format"><Seg items={["MP4", "GIF"]} active={0} /></Row>
                        <div style={{ display: "flex", gap: 6 }}>
                            {["Original", "Under 25 MB", "Under 10 MB"].map((t, i) => (
                                <span key={t} style={{ flex: 1, textAlign: "center", fontSize: 10, fontWeight: 700, padding: "6px 0", borderRadius: 7, color: i === 1 ? INK : MUTED, background: i === 1 ? tint(16) : "rgba(255,255,255,0.04)", border: "1px solid " + (i === 1 ? ACC : LINE), whiteSpace: "nowrap" }}>{t}</span>
                            ))}
                        </div>
                    </Box>
                    {/* timeline */}
                    <Box l={2} t={71} w={96} h={27} style={{ borderRadius: 12, background: "#1E2024", border: "1px solid " + LINE }}>
                        {[
                            { y: 12, label: "Video" },
                            { y: 36, label: "Zoom" },
                            { y: 58, label: "Camera" },
                            { y: 80, label: "Audio" },
                        ].map((r) => (
                            <span key={r.label} style={{ position: "absolute", left: 14, top: pct(r.y), transform: "translateY(-50%)", fontSize: 10, fontWeight: 700, color: DIM }}>{r.label}</span>
                        ))}
                        <div style={{ position: "absolute", left: 76, right: 14, top: 0, bottom: 0 }}>
                            <div style={{ position: "absolute", left: 0, right: 0, top: "5%", height: "15%", borderRadius: 6, overflow: "hidden", display: "flex", gap: 2 }}>
                                {Array.from({ length: 14 }).map((_, i) => (
                                    <span key={i} style={{ flex: 1, background: i % 3 === 0 ? "#363A42" : "#2E3138" }} />
                                ))}
                            </div>
                            {zoomChips.map((z) => (
                                <span key={z.label} style={{ position: "absolute", left: pct(z.l), width: pct(z.w), top: "28%", height: "15%", borderRadius: 6, background: tint(22), border: "1px solid " + ACC, display: "flex", alignItems: "center", paddingLeft: 8, fontSize: 9.5, fontWeight: 700, color: INK, whiteSpace: "nowrap", overflow: "hidden" }}>{z.label}</span>
                            ))}
                            <span style={{ position: "absolute", left: 0, right: 0, top: "51%", height: "14%", borderRadius: 6, background: "rgba(255,255,255,0.06)", border: "1px solid " + LINE }} />
                            <div style={{ position: "absolute", left: 0, right: 0, top: "72%", height: "17%", display: "flex", alignItems: "center", gap: 2 }}>
                                {WAVE_HEIGHTS.map((height, i) => (
                                    <span key={i} style={{ flex: 1, height, borderRadius: 2, background: "rgba(255,255,255,0.16)" }} />
                                ))}
                            </div>
                            <motion.div style={{ position: "absolute", top: "-2%", bottom: "-2%", left: head, width: 2, marginLeft: -1, background: INK, borderRadius: 2 }}>
                                <span style={{ position: "absolute", top: -4, left: -4, width: 10, height: 10, borderRadius: 3, background: INK }} />
                            </motion.div>
                        </div>
                    </Box>
                </QueryContext.Provider>
            </div>
        </div>
    )
}
