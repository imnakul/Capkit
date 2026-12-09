"use client";

import * as React from "react"
import { useEffect, useRef, useState } from "react"
import { motion, useInView, useReducedMotion, type Transition } from "framer-motion"

interface Props {
    style?: React.CSSProperties
}

// Plus Jakarta Sans draws mixed-case text ~0.08em below the centre of its line box.
// --font-pjs-optical (next/font/local in app/v2/fonts.ts) aliases the same file with rebalanced ascent and descent,
// so text in pills, keycaps and buttons sits optically centred.
const FONT = 'var(--font-pjs-optical), "Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif'
const MONO = 'ui-monospace, "Geist Mono", "JetBrains Mono", Consolas, monospace'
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
const STAGE_H = 520
const STEPS = 7
const STEP_MS = 1400
const STATIC_STEP = 5
const SOFT: Transition = { duration: 0.5, ease: [0.22, 1, 0.36, 1] }
const SPRING: Transition = { type: "spring", stiffness: 260, damping: 22 }
const SURF = "#222429"
const MASK_V = "linear-gradient(to bottom, #000 86%, transparent 100%)"

function useStep(live: boolean): number {
    const [step, setStep] = useState(0)
    const [wasLive, setWasLive] = useState(live)
    // Restart from the first step whenever the loop resumes (render-time reset, not an effect).
    if (live !== wasLive) {
        setWasLive(live)
        setStep(0)
    }
    useEffect(() => {
        if (!live) return
        const id = window.setInterval(() => setStep((v) => (v + 1) % STEPS), STEP_MS)
        return () => window.clearInterval(id)
    }, [live])
    return live ? step : STATIC_STEP
}

function Pin({ n, l, t, on }: { n: number; l: number; t: number; on: boolean }): React.ReactElement {
    return (
        <motion.span initial={false} animate={{ opacity: on ? 1 : 0, scale: on ? 1 : 0.4 }} transition={SPRING} style={{ position: "absolute", zIndex: 4, left: pct(l), top: pct(t), width: 22, height: 22, marginLeft: -11, marginTop: -11, borderRadius: 22, background: ACC, color: ON, fontSize: 11, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 6px 16px rgba(0,0,0,0.45)" }}>
            {n}
        </motion.span>
    )
}

function Bubble({ l, t, on, children }: { l: number; t: number; on: boolean; children: React.ReactNode }): React.ReactElement {
    return (
        <motion.div initial={false} animate={{ opacity: on ? 1 : 0, y: on ? 0 : 6 }} transition={SOFT} style={{ position: "absolute", zIndex: 5, left: pct(l), top: pct(t), fontSize: 11.5, fontWeight: 600, color: INK, background: "rgba(36,38,44,0.97)", border: "1px solid rgba(255,255,255,0.12)", padding: "7px 10px", borderRadius: 9, whiteSpace: "nowrap", boxShadow: "0 14px 34px rgba(0,0,0,0.45)" }}>
            {children}
        </motion.div>
    )
}

function Card({ l, title, price, hot }: { l: number; title: string; price: string; hot?: boolean }): React.ReactElement {
    return (
        <Box l={l} t={37} w={26} h={50} style={{ borderRadius: 10, background: hot ? "rgba(255,255,255,0.06)" : "rgba(255,255,255,0.035)", border: "1px solid " + LINE }}>
            <div style={{ position: "absolute", left: "10%", top: "9%", fontSize: 11, fontWeight: 700, color: MUTED }}>{title}</div>
            <div style={{ position: "absolute", left: "10%", top: "20%", fontSize: 20, fontWeight: 700, color: INK, letterSpacing: "-0.02em" }}>{price}</div>
            <Bar l={10} t={44} w={70} h={5} o={0.1} />
            <Bar l={10} t={53} w={56} h={5} o={0.1} />
            <Bar l={10} t={62} w={64} h={5} o={0.1} />
            <Box l={10} t={76} w={56} h={14} style={{ borderRadius: 7, background: hot ? "rgba(255,255,255,0.22)" : "rgba(255,255,255,0.1)" }} />
        </Box>
    )
}

export function AgentDemo(props: Props): React.ReactElement {
    const ref = useRef<HTMLDivElement>(null)
    const size = useSize(ref, STAGE_W, STAGE_H)
    const scale = Math.min(size.w / STAGE_W, size.h / STAGE_H)
    const inView = useInView(ref, { amount: 0.3 })
    const reduce = useReducedMotion()
    const step = useStep(inView && !reduce)
    const pick1 = step >= 1
    const pick2 = step >= 2
    const copied = step === 3
    const pasted = step >= 4
    const replied = step >= 5

    return (
        <div ref={ref} role="img" aria-label="Pick and comment: two elements on a pricing page are picked and commented, copied as compact text, and pasted into an AI agent chat that replies with the fix." style={{ position: "relative", width: "100%", height: "100%", minWidth: 280, minHeight: 160, overflow: "hidden", fontFamily: FONT, userSelect: "none", WebkitMaskImage: MASK_V, maskImage: MASK_V, ...props.style }}>
            <div style={{ position: "absolute", left: "50%", top: 0, width: STAGE_W, height: STAGE_H, transform: "translateX(-50%) scale(" + scale + ")", transformOrigin: "top center" }}>
                {/* browser */}
                <Box l={0} t={2} w={60} h={96} style={{ borderRadius: 14, background: SURF, border: "1px solid " + LINE, boxShadow: "0 40px 100px rgba(0,0,0,0.45)" }}>
                    <div style={{ position: "absolute", left: 14, top: 13, display: "flex", gap: 6 }}>
                        {[0, 1, 2].map((i) => (
                            <span key={i} style={{ width: 8, height: 8, borderRadius: 8, background: "rgba(255,255,255,0.14)" }} />
                        ))}
                    </div>
                    <Box l={22} t={2.2} w={56} h={6} style={{ borderRadius: 6, background: "rgba(255,255,255,0.06)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 10.5, color: DIM, fontWeight: 600 }}>localhost:3000/pricing</Box>
                    <Bar l={5} t={14} w={10} h={7} o={0.2} />
                    <Bar l={62} t={14} w={8} h={5} o={0.08} />
                    <Bar l={73} t={14} w={8} h={5} o={0.08} />
                    <Bar l={84} t={14} w={9} h={5} o={0.08} />
                    <div style={{ position: "absolute", left: "5%", top: "22.5%", fontSize: 22, fontWeight: 700, color: INK, letterSpacing: "-0.02em" }}>Simple pricing</div>
                    <motion.span initial={false} animate={{ opacity: pick2 ? 1 : 0 }} style={{ position: "absolute", left: "4%", top: "21%", width: "37%", height: "10%", border: "1.5px solid " + ACC, borderRadius: 7, background: tint(8) }} />
                    <Card l={5} title="Starter" price="$0" />
                    <Card l={37} title="Pro" price="$29" hot />
                    <Card l={69} title="Team" price="$12" />
                    <motion.span initial={false} animate={{ opacity: pick1 ? 1 : 0 }} style={{ position: "absolute", left: "39.2%", top: "73.6%", width: "16.6%", height: "8.4%", border: "1.5px solid " + ACC, borderRadius: 8, background: tint(10) }} />
                    <Pin n={1} l={56} t={73.6} on={pick1} />
                    <Pin n={2} l={41} t={21} on={pick2} />
                    <Bubble l={57.5} t={62} on={pick1 && step < 4}>Make this full width on mobile</Bubble>
                    <Bubble l={43} t={10.5} on={pick2 && step < 4}>Point only, keep as is</Bubble>
                    {/* extension bar */}
                    <div style={{ position: "absolute", left: "50%", bottom: "3.5%", transform: "translateX(-50%)", display: "flex", alignItems: "center", gap: 10, padding: "6px 6px 6px 12px", borderRadius: 12, background: "rgba(30,32,37,0.97)", border: "1px solid rgba(255,255,255,0.12)", boxShadow: "0 16px 40px rgba(0,0,0,0.5)", whiteSpace: "nowrap" }}>
                        <span style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 11.5, fontWeight: 700, color: INK }}>
                            <span style={{ width: 14, height: 14, borderRadius: 4, background: ACC }} />
                            Pick and comment
                        </span>
                        <span style={{ fontSize: 11, color: MUTED, fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{pick2 ? 2 : pick1 ? 1 : 0} picked</span>
                        <motion.span initial={false} animate={{ background: copied ? ACC : "rgba(255,255,255,0.08)", color: copied ? ON : INK }} transition={{ duration: 0.25 }} style={{ fontSize: 11, fontWeight: 700, padding: "6px 11px", borderRadius: 8 }}>
                            {copied ? "Copied" : "Copy"}
                        </motion.span>
                    </div>
                </Box>
                {/* agent chat */}
                <Box l={62} t={2} w={38} h={96} style={{ borderRadius: 14, background: "#1E2024", border: "1px solid " + LINE, boxShadow: "0 40px 100px rgba(0,0,0,0.45)" }}>
                    <div style={{ position: "absolute", left: 16, right: 16, top: 14, display: "flex", alignItems: "center", gap: 9, fontSize: 12.5, fontWeight: 700, color: INK }}>
                        <span style={{ width: 24, height: 24, borderRadius: 7, background: "rgba(255,255,255,0.08)", border: "1px solid " + LINE, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: MONO, fontSize: 10, color: MUTED }}>&gt;_</span>
                        Your AI agent
                    </div>
                    <div style={{ position: "absolute", left: 0, right: 0, top: 50, height: 1, background: LINE }} />
                    <motion.div initial={false} animate={{ opacity: pasted ? 1 : 0, y: pasted ? 0 : 10 }} transition={SOFT} style={{ position: "absolute", right: 16, top: 66, left: 34, padding: "10px 12px", borderRadius: "12px 12px 4px 12px", background: tint(14), border: "1px solid " + tint(40), fontFamily: MONO, fontSize: 10.5, lineHeight: "17px", color: MUTED }}>
                        <div style={{ color: INK }}>Fix on localhost:3000/pricing</div>
                        <div><span style={{ color: ACC }}>1</span> <span style={{ color: INK }}>button.cta</span> (Pro card)</div>
                        <div style={{ paddingLeft: 14 }}>Make this full width on mobile</div>
                        <div><span style={{ color: ACC }}>2</span> <span style={{ color: INK }}>h2.section-title</span></div>
                        <div style={{ paddingLeft: 14 }}>Point only, keep as is</div>
                    </motion.div>
                    <motion.div initial={false} animate={{ opacity: replied ? 1 : 0, y: replied ? 0 : 10 }} transition={{ ...SOFT, delay: replied ? 0.15 : 0 }} style={{ position: "absolute", left: 16, right: 40, top: 214, padding: "10px 12px", borderRadius: "12px 12px 12px 4px", background: "rgba(255,255,255,0.05)", border: "1px solid " + LINE, fontSize: 11.5, lineHeight: "18px", color: INK, fontWeight: 500 }}>
                        On it. Making <span style={{ fontFamily: MONO, fontSize: 10.5, color: ACC }}>button.cta</span> full width below 640px and leaving the heading unchanged.
                    </motion.div>
                    <div style={{ position: "absolute", left: 16, right: 16, bottom: 16, height: 40, borderRadius: 10, background: "rgba(0,0,0,0.25)", border: "1px solid " + (copied ? ACC : LINE), display: "flex", alignItems: "center", paddingLeft: 12, fontSize: 11.5, color: DIM, fontWeight: 500, transition: "border-color 0.3s" }}>
                        {copied ? "Paste from CapKit (Ctrl+V)" : "Message your agent"}
                    </div>
                </Box>
            </div>
        </div>
    )
}
