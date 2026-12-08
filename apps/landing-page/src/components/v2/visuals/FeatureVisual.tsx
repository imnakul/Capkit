"use client";

import * as React from "react"
import { useEffect, useRef, useState } from "react"
import { motion, useInView, useReducedMotion, type Transition } from "framer-motion"

export type Feature = "selection" | "edit" | "redact" | "pin" | "scroll" | "draw" | "record" | "showcase" | "ocr" | "notes" | "inspector"

interface Props {
    feature: Feature
    accent: string
    style?: React.CSSProperties
}

interface Ctx {
    live: boolean
    accent: string
    hover: boolean
}

const INK = "#F2F2F3"
const MUTED = "#8B909A"
const DIM = "#5E636D"
const LINE = "rgba(255,255,255,0.08)"
const SURF = "#25272D"
const SURF2 = "#2C2F35"
const DARK = "var(--token-ATIq2UhXP, #140803)"
// Plus Jakarta Sans draws mixed-case text ~0.08em below the centre of its line box.
// --font-pjs-optical (next/font/local in app/v2/fonts.ts) aliases the same file with rebalanced ascent and descent,
// so text in pills, keycaps and buttons sits optically centred.
const FONT = 'var(--font-pjs-optical), "Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif'
const SPRING: Transition = { type: "spring", stiffness: 140, damping: 22, mass: 1 }
const SOFT: Transition = { duration: 0.6, ease: [0.22, 1, 0.36, 1] }
const MASK = "radial-gradient(ellipse 92% 88% at 50% 40%, #000 60%, transparent 100%)"

function pct(n: number): string {
    return n + "%"
}

function useStep(live: boolean, count: number, ms: number, rest: number): number {
    const [step, setStep] = useState(0)
    const [wasLive, setWasLive] = useState(live)
    // Restart from the first step whenever the loop resumes (render-time reset, not an effect).
    if (live !== wasLive) {
        setWasLive(live)
        setStep(0)
    }
    useEffect(() => {
        if (!live) return
        const id = window.setInterval(() => setStep((v) => (v + 1) % count), ms)
        return () => window.clearInterval(id)
    }, [live, count, ms])
    return live ? step : rest
}

interface BoxProps {
    l: number
    t: number
    w: number
    h: number
    style?: React.CSSProperties
    children?: React.ReactNode
}

function Box(p: BoxProps): React.ReactElement {
    return (
        <div style={{ position: "absolute", left: pct(p.l), top: pct(p.t), width: pct(p.w), height: pct(p.h), ...p.style }}>
            {p.children}
        </div>
    )
}

interface BarProps {
    l: number
    t: number
    w: number
    px?: number
    o?: number
    color?: string
}

function Bar(p: BarProps): React.ReactElement {
    const bg = p.color ?? "rgba(255,255,255," + (p.o ?? 0.1) + ")"
    return <div style={{ position: "absolute", left: pct(p.l), top: pct(p.t), width: pct(p.w), height: p.px ?? 6, borderRadius: 99, background: bg }} />
}

function Win(p: { l: number; t: number; w: number; h: number }): React.ReactElement {
    return (
        <Box l={p.l} t={p.t} w={p.w} h={p.h} style={{ background: SURF, border: "1px solid " + LINE, borderRadius: 12, boxShadow: "0 30px 80px rgba(0,0,0,0.45)" }}>
            <div style={{ position: "absolute", left: 12, top: 11, display: "flex", gap: 6 }}>
                {[0, 1, 2].map((i) => (
                    <span key={i} style={{ width: 7, height: 7, borderRadius: 9, background: "rgba(255,255,255,0.14)" }} />
                ))}
            </div>
        </Box>
    )
}

function Cursor(p: { x: number; y: number; transition?: Transition }): React.ReactElement {
    return (
        <motion.div initial={false} animate={{ left: pct(p.x), top: pct(p.y) }} transition={p.transition ?? SPRING} style={{ position: "absolute", zIndex: 8, width: 16, height: 20, pointerEvents: "none" }}>
            <svg width="16" height="20" viewBox="0 0 16 20">
                <path d="M1 1 L1 16 L5 12 L8 19 L11 17.6 L8 11 L14 11 Z" fill="#fff" stroke="#0b0c0e" strokeWidth="1.2" strokeLinejoin="round" />
            </svg>
        </motion.div>
    )
}

type ToolKind = "rect" | "arrow" | "pen" | "text" | "blur" | "step" | "laser" | "eraser" | "spot"

function ToolIcon({ kind }: { kind: ToolKind }): React.ReactElement {
    const common = { fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round" as const, strokeLinejoin: "round" as const }
    return (
        <svg width="14" height="14" viewBox="0 0 14 14">
            {kind === "rect" && <rect x="2" y="3" width="10" height="8" rx="1.5" {...common} />}
            {kind === "arrow" && <path d="M3 11 L11 3 M6 3 H11 V8" {...common} />}
            {kind === "pen" && <path d="M3 11 L3.8 8.2 L9.8 2.2 L11.8 4.2 L5.8 10.2 Z" {...common} />}
            {kind === "text" && <path d="M3 3 H11 M7 3 V12" {...common} />}
            {kind === "blur" && <path d="M2 2h4v4H2z M8 8h4v4H8z M8 2h4v4H8z M2 8h4v4H2z" fill="currentColor" opacity="0.8" />}
            {kind === "step" && <g><circle cx="7" cy="7" r="5" {...common} /><path d="M6.4 5.4 L7.4 4.8 V9.4" {...common} /></g>}
            {kind === "laser" && <g><circle cx="7" cy="7" r="2.2" fill="currentColor" /><circle cx="7" cy="7" r="5" {...common} opacity="0.5" /></g>}
            {kind === "eraser" && <path d="M3 9.5 L7.5 4 L11 7.5 L7 12 H4.5 Z" {...common} />}
            {kind === "spot" && <g><circle cx="7" cy="7" r="5" {...common} /><circle cx="7" cy="7" r="2" {...common} /></g>}
        </svg>
    )
}

function Toolbar(p: { tools: ToolKind[]; active: number; accent: string }): React.ReactElement {
    return (
        <div style={{ display: "flex", gap: 4, padding: 5, borderRadius: 12, background: "rgba(36,38,44,0.94)", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 16px 40px rgba(0,0,0,0.5)", backdropFilter: "blur(10px)" }}>
            {p.tools.map((k, i) => (
                <motion.div
                    key={k + i}
                    initial={false}
                    animate={{ background: i === p.active ? p.accent : "rgba(255,255,255,0)", color: i === p.active ? DARK : MUTED }}
                    transition={{ duration: 0.25 }}
                    style={{ width: 28, height: 28, borderRadius: 8, display: "flex", alignItems: "center", justifyContent: "center" }}
                >
                    <ToolIcon kind={k} />
                </motion.div>
            ))}
        </div>
    )
}

function Key({ label, on, accent }: { label: string; on?: boolean; accent?: string }): React.ReactElement {
    return (
        <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", minWidth: 20, height: 20, padding: "0 6px", borderRadius: 5, fontSize: 11, fontWeight: 600, color: on ? DARK : INK, background: on ? accent : "#30333A", boxShadow: "inset 0 -1.5px 0 rgba(0,0,0,0.35)", border: "1px solid rgba(255,255,255,0.1)" }}>
            {label}
        </span>
    )
}

/* ---------- Smart selection ---------- */
function Selection({ live, accent, hover }: Ctx): React.ReactElement {
    const step = useStep(live, 4, 1900, 1)
    const targets = [
        { l: 6, t: 8, w: 88, h: 84, label: "Window  1280 × 820", inside: true },
        { l: 33, t: 30, w: 30, h: 30, label: "Element  320 × 184", inside: false },
        { l: 68, t: 30, w: 20, h: 11, label: "Button  96 × 32", inside: false },
        { l: 9, t: 19, w: 19, h: 66, label: "Panel  220 × 610", inside: false },
    ]
    const s = targets[step]
    const card: React.CSSProperties = { borderRadius: 8, background: SURF2, border: "1px solid " + LINE }
    return (
        <>
            <Win l={6} t={8} w={88} h={100} />
            <Box l={9} t={19} w={19} h={80} style={{ borderRadius: 8, background: "rgba(255,255,255,0.025)" }} />
            {[25, 33, 41, 49, 57].map((t, i) => (
                <Bar key={t} l={11.5} t={t} w={i === 1 ? 9 : 13} o={i === 1 ? 0.24 : 0.09} />
            ))}
            <Bar l={33} t={20} w={22} px={8} o={0.18} />
            <Box l={33} t={30} w={30} h={30} style={card}>
                {[38, 60, 46, 75, 52, 88, 64].map((h, i) => (
                    <div key={i} style={{ position: "absolute", bottom: "14%", left: 10 + i * 12 + "%", width: "7%", height: h * 0.62 + "%", borderRadius: 3, background: i === 5 ? accent : "rgba(255,255,255,0.16)" }} />
                ))}
            </Box>
            <Box l={33} t={64} w={30} h={30} style={card} />
            <Box l={68} t={30} w={20} h={11} style={{ borderRadius: 7, background: "rgba(242,242,243,0.92)", display: "flex", alignItems: "center", justifyContent: "center", color: "#111", fontSize: 11, fontWeight: 600 }}>
                Share
            </Box>
            {[48, 56, 64, 72].map((t) => (
                <Bar key={t} l={68} t={t} w={t === 56 ? 12 : 20} o={0.08} />
            ))}
            <motion.div
                initial={false}
                animate={{ left: pct(s.l), top: pct(s.t), width: pct(s.w), height: pct(s.h) }}
                transition={SPRING}
                style={{ position: "absolute", zIndex: 4, border: "1.5px solid " + accent, borderRadius: 6, boxShadow: "0 0 0 2000px rgba(7,8,10,0.55)" }}
            >
                <motion.div
                    key={s.label}
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0, scale: hover ? 1.04 : 1 }}
                    transition={SOFT}
                    style={{ position: "absolute", left: s.inside ? 6 : -1.5, top: s.inside ? 6 : -27, background: accent, color: DARK, fontSize: 11, fontWeight: 600, padding: "4px 8px", borderRadius: 6, whiteSpace: "pre", fontVariantNumeric: "tabular-nums", transformOrigin: "left center" }}
                >
                    {s.label}
                </motion.div>
                {[
                    { left: -4, top: -4 },
                    { right: -4, top: -4 },
                    { left: -4, bottom: -4 },
                    { right: -4, bottom: -4 },
                ].map((pos, i) => (
                    <span key={i} style={{ position: "absolute", width: 7, height: 7, borderRadius: 2, background: "#fff", border: "1.5px solid " + accent, ...pos }} />
                ))}
            </motion.div>
            <Cursor x={s.l + s.w * 0.62} y={s.t + s.h * 0.58} />
        </>
    )
}

/* ---------- Edit in place ---------- */
function Edit({ live, accent, hover }: Ctx): React.ReactElement {
    const step = useStep(live, 5, 1250, 4)
    const tools: ToolKind[] = ["rect", "arrow", "pen", "text", "blur", "step"]
    const active = step === 0 ? -1 : step === 1 ? 0 : step === 2 ? 1 : 5
    const heights = [34, 52, 40, 72, 46, 30, 58]
    return (
        <>
            <Win l={4} t={4} w={92} h={100} />
            {[16, 22, 28].map((t) => (
                <Bar key={t} l={8} t={t} w={t === 22 ? 16 : 24} o={0.07} />
            ))}
            <Box l={14} t={12} w={72} h={52} style={{ border: "1.5px solid " + accent, borderRadius: 6, boxShadow: "0 0 0 2000px rgba(7,8,10,0.55)", background: "#2A2D33", zIndex: 2 }}>
                {heights.map((h, i) => (
                    <div key={i} style={{ position: "absolute", bottom: "12%", left: 8 + i * 12.5 + "%", width: "7.5%", height: h + "%", borderRadius: 3, background: i === 3 ? "rgba(255,255,255,0.42)" : "rgba(255,255,255,0.14)" }} />
                ))}
                <div style={{ position: "absolute", left: "8%", top: "10%", fontSize: 11, color: MUTED, fontWeight: 500 }}>Sign-ups / day</div>
            </Box>
            <motion.div
                initial={false}
                animate={{ opacity: step >= 1 ? 1 : 0, scale: step >= 1 ? 1 : 0.9 }}
                transition={SOFT}
                style={{ position: "absolute", zIndex: 3, left: "47.5%", top: "21%", width: "9%", height: "39%", border: "2px solid " + accent, borderRadius: 5 }}
            />
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", zIndex: 3, overflow: "visible" }}>
                <motion.path
                    d="M 28 48 C 32 36, 38 28, 46 26 M 46 26 L 42.2 24.4 M 46 26 L 43.4 29.6"
                    fill="none"
                    stroke={accent}
                    strokeWidth={2.4}
                    strokeLinecap="round"
                    vectorEffect="non-scaling-stroke"
                    initial={false}
                    animate={{ opacity: step >= 2 ? 1 : 0 }}
                    transition={{ duration: 0.7, ease: [0.65, 0, 0.35, 1] }}
                />
            </svg>
            <motion.div
                initial={false}
                animate={{ opacity: step >= 3 ? 1 : 0, y: step >= 3 ? 0 : 6 }}
                transition={SOFT}
                style={{ position: "absolute", zIndex: 3, left: "59%", top: "20%", display: "flex", alignItems: "center", gap: 6 }}
            >
                <span style={{ width: 20, height: 20, borderRadius: 20, background: accent, color: DARK, fontSize: 11, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center" }}>1</span>
                <span style={{ fontSize: 11, fontWeight: 600, color: INK, background: "rgba(32,34,40,0.92)", padding: "3px 7px", borderRadius: 6, border: "1px solid " + LINE, whiteSpace: "nowrap" }}>Spike after launch</span>
            </motion.div>
            <motion.div
                initial={false}
                animate={{ y: hover ? -3 : 0 }}
                transition={SPRING}
                style={{ position: "absolute", zIndex: 5, left: "50%", top: "69%" }}
            >
                <div style={{ transform: "translateX(-50%)", display: "flex", gap: 6, alignItems: "center" }}>
                    <Toolbar tools={tools} active={active} accent={accent} />
                    <motion.div
                        initial={false}
                        animate={{ background: step === 4 ? accent : "rgba(36,38,44,0.94)", color: step === 4 ? DARK : INK }}
                        style={{ display: "flex", alignItems: "center", gap: 6, height: 38, padding: "0 10px", borderRadius: 12, border: "1px solid rgba(255,255,255,0.1)", fontSize: 12, fontWeight: 600 }}
                    >
                        Copy <Key label="C" />
                    </motion.div>
                </div>
            </motion.div>
        </>
    )
}

/* ---------- Redaction ---------- */
function Redact({ live, accent }: Ctx): React.ReactElement {
    const step = useStep(live, 6, 1000, 5)
    const rows = [
        { k: "STRIPE_KEY", v: "sk_live_51Hx8Kq2Vb9fQ2", mode: "blur" },
        { k: "Contact", v: "ops@example.com", mode: "pixel" },
        { k: "Card", v: "4242 4242 4242 4242", mode: "black" },
        { k: "Session", v: "eyJhbGciOiJIUzI1NiJ9", mode: "blur" },
    ]
    const modeStyle = (m: string): React.CSSProperties => {
        if (m === "pixel") return { background: "repeating-conic-gradient(#3b3e46 0% 25%, #2a2d34 0% 50%) 0 0 / 9px 9px" }
        if (m === "black") return { background: "#07080A" }
        return { backdropFilter: "blur(5px)", WebkitBackdropFilter: "blur(5px)", background: "rgba(40,43,50,0.35)" }
    }
    return (
        <>
            <Box l={7} t={8} w={86} h={70} style={{ background: SURF, border: "1px solid " + LINE, borderRadius: 12 }} />
            {rows.map((r, i) => {
                const top = 15 + i * 15.5
                return (
                    <React.Fragment key={r.k}>
                        <div style={{ position: "absolute", left: "12%", top: pct(top), fontSize: 11, color: DIM, fontWeight: 600, letterSpacing: "0.04em", lineHeight: "22px" }}>{r.k}</div>
                        <div style={{ position: "absolute", left: "38%", top: pct(top), fontSize: 13, color: INK, fontWeight: 500, lineHeight: "22px", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{r.v}</div>
                        <motion.div
                            initial={false}
                            animate={{ scaleX: step > i ? 1 : 0, opacity: step > i ? 1 : 0 }}
                            transition={{ duration: 0.55, ease: [0.65, 0, 0.35, 1] }}
                            style={{ position: "absolute", left: "37%", top: pct(top), width: "50%", height: 22, borderRadius: 4, transformOrigin: "left center", ...modeStyle(r.mode) }}
                        />
                    </React.Fragment>
                )
            })}
            <motion.div
                initial={false}
                animate={{ opacity: step >= 4 ? 1 : 0.45 }}
                style={{ position: "absolute", left: "7%", top: "84%", display: "flex", alignItems: "center", gap: 7, fontSize: 12, fontWeight: 600, color: accent }}
            >
                <svg width="13" height="13" viewBox="0 0 14 14" fill="none" stroke={accent} strokeWidth="1.5"><rect x="2.5" y="6" width="9" height="6.5" rx="1.5" /><path d="M4.5 6V4.5a2.5 2.5 0 0 1 5 0V6" /></svg>
                Flattened into the exported pixels
            </motion.div>
        </>
    )
}

/* ---------- Pin ---------- */
function Pin({ live, accent, hover }: Ctx): React.ReactElement {
    const step = useStep(live, 4, 1600, 0)
    const ops = [1, 0.8, 0.55, 0.8]
    const op = ops[step]
    return (
        <>
            <Win l={4} t={6} w={92} h={100} />
            {[18, 24, 30, 36, 42, 48].map((t, i) => (
                <Bar key={t} l={9} t={t} w={i % 2 ? 30 : 44} o={0.06} />
            ))}
            <motion.div
                animate={live ? { y: [-5, 5, -5], rotate: hover ? [2.5, 3.5, 2.5] : [-1.2, 1.2, -1.2] } : { y: 0, rotate: hover ? 3 : -1.5 }}
                transition={live ? { duration: 5, repeat: Infinity, ease: "easeInOut" } : SPRING}
                style={{ position: "absolute", left: "20%", top: "13%", width: "60%", height: "58%", zIndex: 3 }}
            >
                <motion.div
                    initial={false}
                    animate={{ opacity: op, scale: hover ? 1.04 : 1 }}
                    transition={SOFT}
                    style={{ position: "absolute", inset: 0, background: "#282A30", borderRadius: 10, border: "1px solid color-mix(in srgb, var(--token-e8nrHowCo, #FF5A1F) 45%, transparent)", boxShadow: "0 30px 60px rgba(0,0,0,0.6), 0 0 0 5px color-mix(in srgb, var(--token-e8nrHowCo, #FF5A1F) 7%, transparent)", overflow: "hidden" }}
                >
                    {[0, 1, 2, 3, 4, 5].map((i) => (
                        <div key={i} style={{ position: "absolute", left: 8 + (i % 3 === 2 ? 6 : 0) + "%", top: 14 + i * 13 + "%", display: "flex", gap: 6, width: "84%" }}>
                            <span style={{ height: 6, width: 18 + (i * 7) % 20 + "%", borderRadius: 9, background: i === 1 ? accent : "rgba(255,255,255,0.2)" }} />
                            <span style={{ height: 6, width: 22 + (i * 11) % 26 + "%", borderRadius: 9, background: "rgba(255,255,255,0.1)" }} />
                        </div>
                    ))}
                </motion.div>
                <div style={{ position: "absolute", right: 12, top: -11, display: "flex", alignItems: "center", gap: 5, background: accent, color: DARK, fontSize: 11, fontWeight: 700, padding: "4px 9px", borderRadius: 99 }}>
                    <svg width="10" height="10" viewBox="0 0 12 12" fill={DARK}><path d="M4 1h4l-.6 3.2L9.5 6.5H6.6L6 11l-.6-4.5H2.5L4.6 4.2z" /></svg>
                    Pinned
                </div>
            </motion.div>
            <div style={{ position: "absolute", left: "20%", top: "78%", width: "60%", display: "flex", alignItems: "center", gap: 10, padding: "8px 10px", borderRadius: 10, background: "rgba(36,38,44,0.95)", border: "1px solid " + LINE, zIndex: 4 }}>
                <span style={{ fontSize: 11, color: MUTED, fontWeight: 600 }}>Opacity</span>
                <div style={{ position: "relative", flex: 1, height: 4, borderRadius: 9, background: "rgba(255,255,255,0.12)" }}>
                    <motion.div initial={false} animate={{ width: op * 100 + "%" }} transition={SPRING} style={{ position: "absolute", left: 0, top: 0, bottom: 0, borderRadius: 9, background: accent }} />
                    <motion.div initial={false} animate={{ left: op * 100 + "%" }} transition={SPRING} style={{ position: "absolute", top: -4, width: 12, height: 12, marginLeft: -6, borderRadius: 12, background: "#fff" }} />
                </div>
                <span style={{ fontSize: 11, color: INK, fontWeight: 600, width: 30, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{Math.round(op * 100)}%</span>
            </div>
        </>
    )
}

/* ---------- Scrolling capture ---------- */
function Scroll({ live, accent }: Ctx): React.ReactElement {
    const step = useStep(live, 7, 1100, 6)
    const blocks = Array.from({ length: 12 }, (_, i) => i)
    return (
        <>
            <Box l={7} t={8} w={44} h={84} style={{ background: SURF, border: "1px solid " + LINE, borderRadius: 12, overflow: "hidden" }}>
                <motion.div
                    animate={live ? { y: ["0%", "-55%"] } : { y: "-18%" }}
                    transition={live ? { duration: 7.7, ease: "linear", repeat: Infinity } : { duration: 0 }}
                    style={{ position: "absolute", left: 0, right: 0, top: 30, height: "300%" }}
                >
                    {blocks.map((i) => (
                        <div key={i} style={{ position: "absolute", left: "10%", right: "10%", top: i * 8.2 + "%", height: "7%" }}>
                            {i % 3 === 0 ? (
                                <div style={{ width: "100%", height: "100%", borderRadius: 6, background: i % 2 ? "rgba(255,255,255,0.08)" : "color-mix(in srgb, var(--token-e8nrHowCo, #FF5A1F) 22%, transparent)" }} />
                            ) : (
                                <>
                                    <div style={{ width: "70%", height: 6, borderRadius: 9, background: "rgba(255,255,255,0.18)", marginBottom: 7 }} />
                                    <div style={{ width: "92%", height: 5, borderRadius: 9, background: "rgba(255,255,255,0.08)", marginBottom: 6 }} />
                                    <div style={{ width: "60%", height: 5, borderRadius: 9, background: "rgba(255,255,255,0.08)" }} />
                                </>
                            )}
                        </div>
                    ))}
                </motion.div>
                <div style={{ position: "absolute", left: 0, right: 0, top: 0, height: 30, background: SURF2, borderBottom: "1px solid " + LINE, display: "flex", alignItems: "center", gap: 6, padding: "0 10px" }}>
                    <span style={{ width: 8, height: 8, borderRadius: 8, background: accent }} />
                    <span style={{ height: 5, width: "40%", borderRadius: 9, background: "rgba(255,255,255,0.2)" }} />
                </div>
                <div style={{ position: "absolute", inset: 0, border: "1.5px solid " + accent, borderRadius: 12, pointerEvents: "none" }} />
            </Box>
            <div style={{ position: "absolute", left: "9.5%", top: "79%", fontSize: 11, fontWeight: 600, color: DARK, background: accent, padding: "3px 8px", borderRadius: 6, fontVariantNumeric: "tabular-nums", zIndex: 3 }}>
                Frame {step + 1}
            </div>
            <Box l={57} t={8} w={36} h={130} style={{ display: "flex", flexDirection: "column", gap: 0 }}>
                {[0, 1, 2, 3, 4, 5, 6].map((i) => (
                    <motion.div
                        key={i}
                        initial={false}
                        animate={{ opacity: step >= i ? 1 : 0, y: step >= i ? 0 : -8 }}
                        transition={SOFT}
                        style={{ height: "13%", background: SURF, borderLeft: "1px solid " + LINE, borderRight: "1px solid " + LINE, borderTop: i === 0 ? "1px solid " + LINE : "1px dashed color-mix(in srgb, var(--token-e8nrHowCo, #FF5A1F) 55%, transparent)", borderRadius: i === 0 ? "10px 10px 0 0" : 0, padding: "8% 10%", boxSizing: "border-box" }}
                    >
                        <div style={{ width: i % 2 ? "70%" : "85%", height: 5, borderRadius: 9, background: i === 0 ? accent : "rgba(255,255,255,0.16)", marginBottom: 6 }} />
                        <div style={{ width: "55%", height: 4, borderRadius: 9, background: "rgba(255,255,255,0.08)" }} />
                    </motion.div>
                ))}
            </Box>
        </>
    )
}

/* ---------- Screen Draw ---------- */
function Draw({ live, accent }: Ctx): React.ReactElement {
    const step = useStep(live, 4, 1500, 3)
    const xs = [22, 34, 48, 60, 72, 66, 50, 34, 22]
    const ys = [56, 44, 52, 40, 48, 62, 66, 60, 56]
    const tools: ToolKind[] = ["pen", "text", "rect", "arrow", "spot", "laser", "eraser"]
    return (
        <>
            <Win l={4} t={6} w={92} h={100} />
            <Bar l={10} t={18} w={36} px={10} o={0.22} />
            <Bar l={10} t={26} w={24} px={6} o={0.1} />
            {[30, 46, 38, 58, 42].map((h, i) => (
                <div key={i} style={{ position: "absolute", left: 12 + i * 8 + "%", bottom: "28%", width: "5%", height: h * 0.6 + "%", borderRadius: 3, background: "rgba(255,255,255,0.13)" }} />
            ))}
            <Box l={64} t={34} w={24} h={26} style={{ background: SURF2, borderRadius: 10, border: "1px solid " + LINE, display: "flex", flexDirection: "column", justifyContent: "center", paddingLeft: "6%", boxSizing: "border-box" }}>
                <div style={{ fontSize: 10, color: MUTED, fontWeight: 600 }}>Retention</div>
                <div style={{ fontSize: 20, color: INK, fontWeight: 700, letterSpacing: "-0.03em" }}>+38%</div>
            </Box>
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", zIndex: 3 }}>
                <motion.path
                    d="M 62 33 C 70 26, 92 28, 92 46 C 92 64, 70 66, 61 58 C 56 52, 58 38, 70 31"
                    fill="none"
                    stroke={accent}
                    strokeWidth={2.4}
                    strokeLinecap="round"
                    vectorEffect="non-scaling-stroke"
                    initial={false}
                    animate={{ opacity: step >= 1 ? 1 : 0 }}
                    transition={{ duration: 0.9, ease: [0.65, 0, 0.35, 1] }}
                />
                <motion.path
                    d="M 10 31.5 Q 26 34, 44 30.5"
                    fill="none"
                    stroke={accent}
                    strokeWidth={2.4}
                    strokeLinecap="round"
                    vectorEffect="non-scaling-stroke"
                    initial={false}
                    animate={{ opacity: step >= 2 ? 1 : 0 }}
                    transition={{ duration: 0.6, ease: [0.65, 0, 0.35, 1] }}
                />
            </svg>
            {[0, 1, 2, 3, 4, 5].map((i) => (
                <motion.div
                    key={i}
                    animate={live ? { left: xs.map(pct), top: ys.map(pct) } : { left: pct(xs[3]), top: pct(ys[3]) }}
                    transition={live ? { duration: 4.2, repeat: Infinity, ease: "easeInOut", delay: i * 0.05 } : { duration: 0 }}
                    style={{ position: "absolute", zIndex: 4, width: 10 - i * 1.2, height: 10 - i * 1.2, marginLeft: -(5 - i * 0.6), marginTop: -(5 - i * 0.6), borderRadius: 20, background: accent, opacity: 1 - i * 0.16, boxShadow: i === 0 ? "0 0 14px 4px color-mix(in srgb, var(--token-e8nrHowCo, #FF5A1F) 65%, transparent)" : "none" }}
                />
            ))}
            <div style={{ position: "absolute", left: "50%", top: "78%", transform: "translateX(-50%)", zIndex: 5 }}>
                <Toolbar tools={tools} active={step === 0 ? 5 : step === 3 ? 5 : 0} accent={accent} />
            </div>
        </>
    )
}

/* ---------- Record & Studio ---------- */
function Record({ live, accent, hover }: Ctx): React.ReactElement {
    const step = useStep(live, 5, 1300, 2)
    const sec = useStep(live, 40, 1000, 12)
    const zoom = step === 2 || step === 3
    return (
        <>
            <Box l={5} t={7} w={90} h={60} style={{ background: SURF, border: "1px solid " + LINE, borderRadius: 12, overflow: "hidden" }}>
                <motion.div
                    initial={false}
                    animate={{ scale: zoom ? 1.55 : hover ? 1.06 : 1 }}
                    transition={{ duration: 1.1, ease: [0.65, 0, 0.35, 1] }}
                    style={{ position: "absolute", inset: 0, transformOrigin: "72% 42%" }}
                >
                    <Bar l={6} t={14} w={22} px={8} o={0.2} />
                    {[30, 42, 54, 66].map((t) => (
                        <Bar key={t} l={6} t={t} w={t === 42 ? 30 : 40} o={0.08} />
                    ))}
                    <Box l={62} t={33} w={20} h={18} style={{ borderRadius: 7, background: accent, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 10, fontWeight: 700, color: DARK }}>
                        Publish
                    </Box>
                    <motion.div
                        initial={false}
                        animate={{ scale: step === 1 ? [0.4, 2.2] : 0.4, opacity: step === 1 ? [0.8, 0] : 0 }}
                        transition={{ duration: 0.9 }}
                        style={{ position: "absolute", left: "72%", top: "42%", width: 20, height: 20, marginLeft: -10, marginTop: -10, borderRadius: 20, border: "2px solid #fff" }}
                    />
                    <Cursor x={step === 0 ? 30 : 71.5} y={step === 0 ? 70 : 41} transition={{ duration: 1.1, ease: [0.65, 0, 0.35, 1] }} />
                </motion.div>
                <div style={{ position: "absolute", left: 10, top: 10, display: "flex", alignItems: "center", gap: 6, background: "rgba(24,25,29,0.85)", padding: "4px 8px", borderRadius: 7, fontSize: 11, color: INK, fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>
                    <motion.span animate={live ? { opacity: [1, 0.25, 1] } : { opacity: 1 }} transition={live ? { duration: 1.2, repeat: Infinity } : { duration: 0 }} style={{ width: 7, height: 7, borderRadius: 7, background: "#FF3B30" }} />
                    00:{String(10 + sec).padStart(2, "0")}
                </div>
                <div style={{ position: "absolute", right: 12, bottom: 12, width: 46, height: 46, borderRadius: 46, overflow: "hidden", border: "2px solid rgba(255,255,255,0.85)", background: "linear-gradient(160deg, #3A3E46, #2C2F35)" }}>
                    <div style={{ position: "absolute", left: "50%", top: 9, width: 16, height: 16, marginLeft: -8, borderRadius: 16, background: "#8B909A" }} />
                    <div style={{ position: "absolute", left: "50%", top: 28, width: 32, height: 24, marginLeft: -16, borderRadius: 16, background: "#8B909A" }} />
                </div>
            </Box>
            <Box l={5} t={73} w={90} h={22} style={{ borderRadius: 10, background: SURF, border: "1px solid " + LINE }}>
                <div style={{ position: "absolute", left: "2%", right: "2%", top: "22%", height: 7, borderRadius: 4, background: "rgba(255,255,255,0.12)" }} />
                <div style={{ position: "absolute", left: "2%", right: "2%", top: "56%", height: 3, borderRadius: 4, background: "rgba(255,255,255,0.06)" }} />
                {[
                    { l: 24, w: 16 },
                    { l: 58, w: 12 },
                ].map((z, i) => (
                    <motion.div key={i} initial={false} animate={{ opacity: step >= 2 || i === 0 ? 1 : 0.4 }} style={{ position: "absolute", left: pct(z.l), width: pct(z.w), top: "18%", height: 11, borderRadius: 4, background: "color-mix(in srgb, var(--token-e8nrHowCo, #FF5A1F) 28%, transparent)", border: "1px solid " + accent, fontSize: 8, fontWeight: 700, color: accent, display: "flex", alignItems: "center", paddingLeft: 4 }}>
                        ZOOM
                    </motion.div>
                ))}
                <motion.div
                    animate={live ? { left: ["2%", "98%"] } : { left: "44%" }}
                    transition={live ? { duration: 6.5, ease: "linear", repeat: Infinity } : { duration: 0 }}
                    style={{ position: "absolute", top: -4, bottom: -4, width: 2, marginLeft: -1, background: INK, borderRadius: 2 }}
                />
            </Box>
        </>
    )
}

/* ---------- Showcase ---------- */
function Showcase({ live, accent, hover }: Ctx): React.ReactElement {
    const step = useStep(live, 3, 1800, 0)
    const pads = [14, 20, 10]
    const radii = [12, 18, 6]
    const pad = pads[step]
    const rows = [
        { k: "Padding", v: [64, 96, 40][step], f: [0.45, 0.7, 0.3][step] },
        { k: "Radius", v: radii[step], f: [0.5, 0.8, 0.25][step] },
        { k: "Shadow", v: [60, 80, 40][step], f: [0.6, 0.8, 0.4][step] },
    ]
    return (
        <>
            <Box l={5} t={8} w={60} h={84} style={{ borderRadius: 14, overflow: "hidden", background: "radial-gradient(120% 120% at 0% 0%, color-mix(in srgb, var(--token-e8nrHowCo, #FF5A1F) 72%, white) 0%, " + accent + " 32%, color-mix(in srgb, var(--token-e8nrHowCo, #FF5A1F) 55%, black) 66%, color-mix(in srgb, var(--token-e8nrHowCo, #FF5A1F) 14%, #18191D) 100%)", perspective: 900 }}>
                <motion.div
                    initial={false}
                    animate={{ left: pct(pad), right: pct(pad), top: pct(pad * 1.2), bottom: pct(pad * 1.2), borderRadius: radii[step], rotateX: hover ? 8 : 0, rotateY: hover ? -12 : 0 }}
                    transition={SPRING}
                    style={{ position: "absolute", background: "#202227", overflow: "hidden", boxShadow: "0 30px 60px rgba(0,0,0,0.45), 0 0 0 1px rgba(255,255,255,0.06)" }}
                >
                    <div style={{ height: 20, display: "flex", alignItems: "center", gap: 5, padding: "0 9px", borderBottom: "1px solid " + LINE, background: "#26282E" }}>
                        {[0, 1, 2].map((i) => (
                            <span key={i} style={{ width: 6, height: 6, borderRadius: 6, background: "rgba(255,255,255,0.2)" }} />
                        ))}
                        <span style={{ marginLeft: 8, height: 8, width: "40%", borderRadius: 9, background: "rgba(255,255,255,0.08)" }} />
                    </div>
                    {[0, 1, 2, 3].map((i) => (
                        <div key={i} style={{ margin: i === 0 ? "12px 12px 8px" : "0 12px 8px", height: i === 0 ? 8 : 5, width: i === 0 ? "45%" : 50 + i * 10 + "%", borderRadius: 9, background: i === 0 ? "rgba(255,255,255,0.3)" : "rgba(255,255,255,0.1)" }} />
                    ))}
                </motion.div>
            </Box>
            <Box l={69} t={8} w={26} h={84} style={{ borderRadius: 14, background: SURF, border: "1px solid " + LINE, padding: "14px 12px", boxSizing: "border-box", display: "flex", flexDirection: "column", gap: 14 }}>
                {rows.map((r) => (
                    <div key={r.k}>
                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, fontWeight: 600, color: MUTED, marginBottom: 7 }}>
                            <span>{r.k}</span>
                            <span style={{ color: INK, fontVariantNumeric: "tabular-nums" }}>{r.v}</span>
                        </div>
                        <div style={{ position: "relative", height: 4, borderRadius: 9, background: "rgba(255,255,255,0.1)" }}>
                            <motion.div initial={false} animate={{ width: r.f * 100 + "%" }} transition={SPRING} style={{ position: "absolute", left: 0, top: 0, bottom: 0, borderRadius: 9, background: accent }} />
                        </div>
                    </div>
                ))}
                <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
                    {["Browser", "Glass", "Device"].map((f, i) => (
                        <span key={f} style={{ fontSize: 10, fontWeight: 600, padding: "3px 7px", borderRadius: 6, color: i === 0 ? DARK : MUTED, background: i === 0 ? accent : "rgba(255,255,255,0.06)" }}>{f}</span>
                    ))}
                </div>
            </Box>
        </>
    )
}

/* ---------- OCR + sensitive text ---------- */
function Ocr({ live, accent }: Ctx): React.ReactElement {
    const step = useStep(live, 5, 1100, 4)
    const found = Math.min(step, 3)
    const hl = (i: number, text: string): React.ReactElement => (
        <motion.span
            initial={false}
            animate={{ backgroundColor: found > i ? "color-mix(in srgb, var(--token-e8nrHowCo, #FF5A1F) 22%, transparent)" : "color-mix(in srgb, var(--token-e8nrHowCo, #FF5A1F) 0%, transparent)", boxShadow: found > i ? "0 0 0 1.5px " + accent : "0 0 0 1.5px color-mix(in srgb, var(--token-e8nrHowCo, #FF5A1F) 0%, transparent)" }}
            transition={SOFT}
            style={{ borderRadius: 3, padding: "0 2px", color: INK }}
        >
            {text}
        </motion.span>
    )
    return (
        <>
            <Box l={7} t={8} w={86} h={62} style={{ background: SURF, border: "1px solid " + LINE, borderRadius: 12, overflow: "hidden", padding: "5% 6%", boxSizing: "border-box", fontSize: 12, lineHeight: "23px", color: MUTED, fontWeight: 500 }}>
                <div style={{ color: INK, fontWeight: 600 }}>Deploy notes — staging</div>
                <div>Ask {hl(0, "ops@example.com")} for access.</div>
                <div>export KEY={hl(1, "sk_live_51Hx8Kq2")}</div>
                <div>Card on file {hl(2, "4242 4242 4242 4242")}</div>
                <motion.div
                    animate={live ? { top: ["0%", "100%"] } : { top: "62%" }}
                    transition={live ? { duration: 2.2, ease: "easeInOut", repeat: Infinity, repeatType: "reverse" } : { duration: 0 }}
                    style={{ position: "absolute", left: 0, right: 0, height: 2, background: "linear-gradient(90deg, transparent, " + accent + ", transparent)", boxShadow: "0 0 18px 3px color-mix(in srgb, var(--token-e8nrHowCo, #FF5A1F) 45%, transparent)" }}
                />
            </Box>
            <div style={{ position: "absolute", left: "7%", right: "7%", top: "76%", display: "flex", alignItems: "center", justifyContent: "space-between", padding: "8px 8px 8px 12px", borderRadius: 10, background: SURF, border: "1px solid " + LINE }}>
                <span style={{ fontSize: 12, fontWeight: 600, color: INK, fontVariantNumeric: "tabular-nums" }}>
                    {found} finding{found === 1 ? "" : "s"}
                </span>
                <motion.span initial={false} animate={{ opacity: found === 3 ? 1 : 0.4 }} style={{ fontSize: 11, fontWeight: 700, color: DARK, background: accent, padding: "5px 9px", borderRadius: 7 }}>
                    Black out all
                </motion.span>
            </div>
        </>
    )
}


/* ---------- Page notes ---------- */
function Notes({ live, accent }: Ctx): React.ReactElement {
    const step = useStep(live, 5, 1300, 4)
    const pin = (n: number, l: number, t: number, on: boolean): React.ReactElement => (
        <motion.span
            initial={false}
            animate={{ opacity: on ? 1 : 0, scale: on ? 1 : 0.4 }}
            transition={SPRING}
            style={{ position: "absolute", zIndex: 4, left: pct(l), top: pct(t), width: 22, height: 22, marginLeft: -11, marginTop: -11, borderRadius: 22, background: accent, color: DARK, fontSize: 11, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 6px 16px rgba(0,0,0,0.45)" }}
        >
            {n}
        </motion.span>
    )
    return (
        <>
            <Win l={6} t={5} w={88} h={66} />
            <Bar l={11} t={16} w={14} o={0.16} />
            <Bar l={60} t={16} w={8} o={0.08} />
            <Bar l={72} t={16} w={8} o={0.08} />
            <Bar l={11} t={27} w={38} px={10} o={0.16} />
            <Bar l={11} t={36} w={30} o={0.08} />
            <Box l={11} t={45} w={20} h={9} style={{ borderRadius: 7, background: "rgba(255,255,255,0.16)", border: step >= 1 ? "1.5px dashed " + accent : "1.5px dashed transparent", transition: "border-color 0.3s" }} />
            <Box l={54} t={25} w={34} h={34} style={{ borderRadius: 9, background: SURF2, border: step >= 2 ? "1.5px dashed " + accent : "1px solid " + LINE, transition: "border-color 0.3s" }}>
                <Bar l={10} t={18} w={50} o={0.14} />
                <Bar l={10} t={38} w={70} o={0.08} />
                <Bar l={10} t={54} w={60} o={0.08} />
            </Box>
            {pin(1, 31, 45, step >= 1)}
            {pin(2, 88, 25, step >= 2)}
            <motion.div
                initial={false}
                animate={{ opacity: step >= 1 && step < 3 ? 1 : 0, y: step >= 1 && step < 3 ? 0 : 6 }}
                transition={SOFT}
                style={{ position: "absolute", zIndex: 5, left: "13%", top: "58%", fontSize: 11, fontWeight: 600, color: INK, background: "rgba(36,38,44,0.96)", border: "1px solid rgba(255,255,255,0.12)", padding: "6px 9px", borderRadius: 8, whiteSpace: "nowrap", boxShadow: "0 12px 30px rgba(0,0,0,0.45)" }}
            >
                CTA wraps on mobile
            </motion.div>
            <motion.div
                initial={false}
                animate={{ opacity: step >= 3 ? 1 : 0, y: step >= 3 ? 0 : 14 }}
                transition={SOFT}
                style={{ position: "absolute", zIndex: 6, left: "9%", right: "9%", top: "64%", padding: "10px 12px", borderRadius: 10, background: "rgba(30,32,37,0.97)", border: "1px solid rgba(255,255,255,0.12)", boxShadow: "0 20px 50px rgba(0,0,0,0.5)", fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace", fontSize: 10.5, lineHeight: "17px", color: MUTED }}
            >
                <div><span style={{ color: accent }}>## 1</span> <span style={{ color: INK }}>button.cta</span> · 132×40</div>
                <div>CTA wraps on mobile</div>
                <div><span style={{ color: accent }}>## 2</span> <span style={{ color: INK }}>section.pricing</span></div>
                <motion.span initial={false} animate={{ opacity: step === 4 ? 1 : 0 }} style={{ position: "absolute", right: 10, top: 10, fontFamily: FONT, fontSize: 10.5, fontWeight: 700, color: DARK, background: accent, padding: "3px 7px", borderRadius: 6 }}>
                    Copied for AI
                </motion.span>
            </motion.div>
        </>
    )
}

/* ---------- Browser Inspector ---------- */
function Inspector({ live, accent }: Ctx): React.ReactElement {
    const step = useStep(live, 4, 1300, 2)
    const targets = [
        { l: 10, t: 22, w: 80, h: 8, tag: "nav.top", size: "1120×56" },
        { l: 10, t: 35, w: 46, h: 13, tag: "h1.hero-title", size: "640×88" },
        { l: 10, t: 52, w: 18, h: 8, tag: "button.primary", size: "132×40" },
        { l: 60, t: 35, w: 30, h: 25, tag: "img.preview", size: "420×300" },
    ]
    const tg = targets[step]
    return (
        <>
            <Win l={5} t={5} w={90} h={66} />
            <Box l={24} t={9} w={52} h={6} style={{ borderRadius: 6, background: "rgba(255,255,255,0.06)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 10, color: DIM, fontWeight: 600 }}>localhost:3000</Box>
            <Box l={10} t={22} w={80} h={8} style={{ borderRadius: 6, background: "rgba(255,255,255,0.05)" }} />
            <Bar l={10} t={36} w={40} px={9} o={0.16} />
            <Bar l={10} t={43} w={30} px={9} o={0.16} />
            <Box l={10} t={52} w={18} h={8} style={{ borderRadius: 6, background: "rgba(255,255,255,0.18)" }} />
            <Box l={60} t={35} w={30} h={25} style={{ borderRadius: 8, background: "linear-gradient(135deg, rgba(255,255,255,0.12), rgba(255,255,255,0.03))" }} />
            <motion.div
                initial={false}
                animate={{ left: pct(tg.l - 0.8), top: pct(tg.t - 1.2), width: pct(tg.w + 1.6), height: pct(tg.h + 2.4) }}
                transition={SPRING}
                style={{ position: "absolute", zIndex: 4, border: "1.5px solid " + accent, borderRadius: 7, background: "color-mix(in srgb, var(--token-e8nrHowCo, #FF5A1F) 10%, transparent)" }}
            >
                <span style={{ position: "absolute", left: -1.5, bottom: "100%", marginBottom: 4, fontSize: 10, fontWeight: 700, color: DARK, background: accent, padding: "2px 6px", borderRadius: 5, whiteSpace: "nowrap" }}>
                    {tg.tag} · {tg.size}
                </span>
            </motion.div>
            <Cursor x={tg.l + tg.w * 0.7} y={tg.t + tg.h * 0.6} />
            <div style={{ position: "absolute", left: "5%", right: "5%", top: "77%", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "8px 10px", borderRadius: 10, background: SURF, border: "1px solid " + LINE }}>
                <span style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 11.5, fontWeight: 600, color: INK, whiteSpace: "nowrap" }}>
                    <span style={{ width: 7, height: 7, borderRadius: 7, background: accent, boxShadow: "0 0 8px " + accent }} />
                    Inspector paired
                </span>
                <span style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 10.5, color: MUTED, fontWeight: 600, whiteSpace: "nowrap" }}>
                    <Key label="Alt" /> <Key label="Shift" /> <Key label="C" /> Pick
                </span>
            </div>
        </>
    )
}

export function FeatureVisual(props: Props): React.ReactElement {
    const { feature = "selection", accent = "#FF5A1F", style } = props
    const ref = useRef<HTMLDivElement>(null)
    const inView = useInView(ref, { amount: 0.35 })
    const reduce = useReducedMotion()
    const [hover, setHover] = useState(false)
    const live = inView && !reduce
    const ctx: Ctx = { live, accent, hover }
    return (
        <div
            ref={ref}
            aria-hidden="true"
            onMouseEnter={() => setHover(true)}
            onMouseLeave={() => setHover(false)}
            style={{ position: "relative", width: "100%", height: "100%", minWidth: 200, minHeight: 160, overflow: "hidden", fontFamily: FONT, userSelect: "none", WebkitMaskImage: MASK, maskImage: MASK, ...style }}
        >
            <motion.div
                initial={false}
                animate={{ opacity: inView ? 1 : 0, y: inView ? 0 : 12 }}
                transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
                style={{ position: "absolute", inset: 0 }}
            >
                {feature === "selection" && <Selection {...ctx} />}
                {feature === "edit" && <Edit {...ctx} />}
                {feature === "redact" && <Redact {...ctx} />}
                {feature === "pin" && <Pin {...ctx} />}
                {feature === "scroll" && <Scroll {...ctx} />}
                {feature === "draw" && <Draw {...ctx} />}
                {feature === "record" && <Record {...ctx} />}
                {feature === "showcase" && <Showcase {...ctx} />}
                {feature === "ocr" && <Ocr {...ctx} />}
                {feature === "notes" && <Notes {...ctx} />}
                {feature === "inspector" && <Inspector {...ctx} />}
            </motion.div>
        </div>
    )
}
