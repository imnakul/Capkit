"use client";

import * as React from "react"
import { useEffect, useRef, useState } from "react"
import { AnimatePresence, motion } from "framer-motion"

interface Props {
    startView: "screenshots" | "record"
    style?: React.CSSProperties
}

interface Swatch {
    name: string
    hex: string
}

const DEFAULT: Swatch = { name: "Ember", hex: "#E2774F" }
// Presets mirror the CapKit app (SettingsView accentColors), plus the page default.
const PRESETS: Swatch[] = [
    DEFAULT,
    { name: "Lime", hex: "#D9FF43" },
    { name: "Green", hex: "#39FF88" },
    { name: "Cyan", hex: "#39E7FF" },
    { name: "Violet", hex: "#7C5CFF" },
    { name: "Pink", hex: "#FF4FD8" },
    { name: "Amber", hex: "#FFB547" },
]
const INK = "#F2F2F3"
const MUTED = "#8B909A"
const DIM = "#6B707A"
const LINE = "rgba(255,255,255,0.08)"
// Plus Jakarta Sans draws mixed-case text ~0.08em below the centre of its line box.
// --font-pjs-optical (next/font/local in app/v2/fonts.ts) aliases the same file with rebalanced ascent and descent,
// so text in pills, keycaps and buttons sits optically centred.
const FONT = 'var(--font-pjs-optical), "Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif'
const STYLE_ID = "capkit-accent"
const WIDE = 760

function rgbOf(hex: string): [number, number, number] {
    const m = /#?([0-9a-f]{6})/i.exec(hex)
    const n = m ? parseInt(m[1], 16) : 0xe2774f
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function toHex(r: number, g: number, b: number): string {
    return "#" + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("").toUpperCase()
}

// Neon app presets are tuned for overlays on busy screenshots; on the page they are toned down a little.
function soften(hex: string): string {
    const [r, g, b] = rgbOf(hex)
    const k = 0.26
    return toHex(r * (1 - k) + 201 * k, g * (1 - k) + 203 * k, b * (1 - k) + 209 * k)
}

function onColor(hex: string): string {
    const [r, g, b] = rgbOf(hex).map((v) => {
        const c = v / 255
        return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
    })
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
    return lum > 0.32 ? "#15130F" : "#FFFFFF"
}

function applyPage(hex: string | null): void {
    if (typeof document === "undefined") return
    let tag = document.getElementById(STYLE_ID)
    if (hex === null) {
        tag?.remove()
    } else {
        if (!tag) {
            tag = document.createElement("style")
            tag.id = STYLE_ID
            document.head.appendChild(tag)
        }
        tag.textContent = "* { --token-e8nrHowCo: " + hex + " !important; --token-ATIq2UhXP: " + onColor(hex) + " !important; }"
    }
    window.dispatchEvent(new Event("capkit-accent"))
}

function useWidth(ref: React.RefObject<HTMLDivElement | null>): number {
    const [w, setW] = useState(1072)
    useEffect(() => {
        const el = ref.current
        if (!el || typeof ResizeObserver === "undefined") return
        const ro = new ResizeObserver((e) => setW(e[0].contentRect.width))
        ro.observe(el)
        return () => ro.disconnect()
    }, [ref])
    return w
}

function Thumb({ i, accent, selected }: { i: number; accent: string; selected: boolean }): React.ReactElement {
    const looks = [
        "linear-gradient(135deg, #2D3A4A, #1E2430)",
        "linear-gradient(160deg, #3A2F45, #22202B)",
        "linear-gradient(135deg, #2A3B33, #1D2420)",
        "linear-gradient(135deg, #43352B, #251F1B)",
        "linear-gradient(160deg, #2B3446, #1A1F2A)",
        "linear-gradient(135deg, #3B2B34, #221A1F)",
    ]
    return (
        <div style={{ borderRadius: 8, overflow: "hidden", background: "rgba(255,255,255,0.04)", border: "1px solid " + (selected ? accent : LINE), boxShadow: selected ? "0 0 0 2px " + accent + "33" : "none", transition: "border-color 0.4s, box-shadow 0.4s" }}>
            <div style={{ position: "relative", aspectRatio: "16 / 10", background: looks[i % looks.length] }}>
                <div style={{ position: "absolute", left: "12%", top: "18%", width: "46%", height: 5, borderRadius: 4, background: "rgba(255,255,255,0.22)" }} />
                <div style={{ position: "absolute", left: "12%", top: "34%", width: "70%", height: 4, borderRadius: 4, background: "rgba(255,255,255,0.1)" }} />
                <div style={{ position: "absolute", left: "12%", top: "46%", width: "58%", height: 4, borderRadius: 4, background: "rgba(255,255,255,0.1)" }} />
                {i === 1 && (
                    <svg width="12" height="12" viewBox="0 0 24 24" style={{ position: "absolute", right: 6, top: 6 }}>
                        <path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" fill={accent} style={{ transition: "fill 0.4s" }} />
                    </svg>
                )}
            </div>
            <div style={{ padding: "6px 8px 7px" }}>
                <div style={{ height: 5, width: "70%", borderRadius: 4, background: "rgba(255,255,255,0.2)" }} />
                <div style={{ height: 4, width: "40%", borderRadius: 4, marginTop: 5, background: "rgba(255,255,255,0.08)" }} />
            </div>
        </div>
    )
}

type View = "screenshots" | "record"

const VIEWS: { id: View; label: string }[] = [
    { id: "screenshots", label: "Screenshots" },
    { id: "record", label: "Screen record" },
]

const RECORDINGS = [
    { time: "1:21", size: "1432×930", meta: "60 fps · 233.8 MB · cursor track", look: "linear-gradient(135deg, #2B3446, #191D26)" },
    { time: "2:34", size: "2560×1392", meta: "60 fps · 880.7 MB · cursor track", look: "linear-gradient(160deg, #2E2A3E, #1B1924)" },
    { time: "0:14", size: "1340×906", meta: "60 fps · 39.9 MB · cursor track", look: "linear-gradient(135deg, #283A33, #18211D)" },
]

function VideoCard({ r, compact }: { r: (typeof RECORDINGS)[number]; compact: boolean }): React.ReactElement {
    return (
        <div style={{ borderRadius: 8, overflow: "hidden", background: "rgba(255,255,255,0.04)", border: "1px solid " + LINE }}>
            <div style={{ position: "relative", aspectRatio: "16 / 10", background: r.look }}>
                <div style={{ position: "absolute", left: "8%", top: "12%", width: "28%", height: 4, borderRadius: 4, background: "rgba(255,255,255,0.18)" }} />
                <div style={{ position: "absolute", left: "8%", top: "24%", right: "8%", bottom: "14%", borderRadius: 5, background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.06)" }} />
                <span style={{ position: "absolute", left: "50%", top: "50%", width: 26, height: 26, marginLeft: -13, marginTop: -13, borderRadius: 26, background: "rgba(20,21,25,0.6)", border: "1px solid rgba(255,255,255,0.18)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                    <svg width="9" height="10" viewBox="0 0 9 10"><path d="M1 1 L8 5 L1 9 Z" fill="#F2F2F3" /></svg>
                </span>
                <span style={{ position: "absolute", right: 6, bottom: 6, fontSize: 9.5, fontWeight: 700, color: INK, background: "rgba(20,21,25,0.7)", padding: "2px 5px", borderRadius: 4, fontVariantNumeric: "tabular-nums" }}>{r.time}</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "6px 8px 7px" }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 10.5, fontWeight: 700, color: INK, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", fontVariantNumeric: "tabular-nums" }}>{r.size}</div>
                    {!compact && <div style={{ fontSize: 9.5, fontWeight: 500, color: MUTED, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", marginTop: 2 }}>{r.meta}</div>}
                </div>
                <span style={{ fontSize: 9.5, fontWeight: 700, color: INK, background: "rgba(255,255,255,0.08)", padding: "3px 7px", borderRadius: 5 }}>Edit</span>
            </div>
        </div>
    )
}

export function Personalise(props: Props): React.ReactElement {
    const ref = useRef<HTMLDivElement>(null)
    const width = useWidth(ref)
    const wide = width >= WIDE
    const [accent, setAccent] = useState(DEFAULT.hex)
    const [glass, setGlass] = useState(50)
    const [view, setView] = useState<View>(props.startView ?? "screenshots")

    const choose = (hex: string): void => {
        const clean = toHex(...rgbOf(hex))
        setAccent(clean)
        applyPage(clean === DEFAULT.hex ? null : soften(clean))
    }
    const reset = (): void => {
        setAccent(DEFAULT.hex)
        setGlass(50)
        applyPage(null)
    }
    const isPreset = PRESETS.some((p) => p.hex === accent)
    const nav: { label: string; view?: View }[] = [
        { label: "Screenshots", view: "screenshots" },
        { label: "Screen record", view: "record" },
        { label: "Page notes" },
        { label: "Showcase" },
        { label: "Settings" },
    ]
    const windowAlpha = 1 - (glass / 100) * 0.72
    const cols = width >= 520 ? 3 : 2
    const tint = (pct: number): string => "color-mix(in srgb, " + accent + " " + pct + "%, transparent)"

    const tabs = (
        <div role="tablist" aria-label="CapKit window view" style={{ display: "flex", gap: 2, padding: 3, borderRadius: 9, background: "rgba(0,0,0,0.22)", border: "1px solid " + LINE }}>
            {VIEWS.map((v) => {
                const on = v.id === view
                return (
                    <button
                        key={v.id}
                        type="button"
                        role="tab"
                        aria-selected={on}
                        onClick={() => setView(v.id)}
                        style={{ position: "relative", fontFamily: FONT, fontSize: 11, fontWeight: 600, color: on ? INK : MUTED, background: "transparent", border: "none", padding: "5px 11px", borderRadius: 7, cursor: "pointer", whiteSpace: "nowrap", transition: "color 0.25s" }}
                    >
                        {on && <motion.span layoutId="ck-tab" transition={{ type: "spring", stiffness: 380, damping: 32 }} style={{ position: "absolute", inset: 0, borderRadius: 7, background: "rgba(255,255,255,0.09)", boxShadow: "inset 0 0 0 1px " + tint(55) }} />}
                        <span style={{ position: "relative" }}>{v.label}</span>
                    </button>
                )
            })}
        </div>
    )

    const screenshots = (
        <>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <span style={{ fontSize: 14, fontWeight: 700, color: INK }}>Screenshots</span>
                <span style={{ display: "flex", gap: 4, fontSize: 10.5, fontWeight: 600, color: MUTED }}>
                    <span style={{ padding: "4px 8px", borderRadius: 6, background: "rgba(255,255,255,0.08)", color: INK }}>All</span>
                    <span style={{ padding: "4px 8px" }}>Favourites</span>
                </span>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(" + cols + ", 1fr)", gap: 10 }}>
                {[0, 1, 2, 3, 4, 5].map((i) => (
                    <Thumb key={i} i={i} accent={accent} selected={i === 0} />
                ))}
            </div>
        </>
    )

    const record = (
        <>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <span style={{ fontSize: 14, fontWeight: 700, color: INK, whiteSpace: "nowrap" }}>Screen record</span>
                <span style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 10.5, fontWeight: 700, color: onColor(accent), background: accent, padding: "5px 10px", borderRadius: 7, whiteSpace: "nowrap", transition: "background 0.4s" }}>
                    <span style={{ width: 8, height: 8, borderRadius: 8, border: "1.5px solid " + onColor(accent) }} />
                    Start recording
                </span>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(" + cols + ", 1fr)", gap: 10 }}>
                {RECORDINGS.slice(0, cols === 3 ? 3 : 2).map((r) => (
                    <VideoCard key={r.time} r={r} compact={width < 640} />
                ))}
            </div>
        </>
    )

    const mock = (
        <div style={{ position: "relative", flex: 1, minHeight: 0, borderRadius: 18, overflow: "hidden", border: "1px solid " + LINE, background: "radial-gradient(55% 70% at 12% 18%, #3E6E92 0%, transparent 62%), radial-gradient(50% 60% at 88% 26%, #95506F 0%, transparent 60%), radial-gradient(70% 60% at 55% 110%, #4F7D5C 0%, transparent 62%), #23252B" }}>
            <div
                style={{
                    position: "absolute",
                    left: "5%",
                    right: "5%",
                    top: "8%",
                    bottom: "-6%",
                    display: "flex",
                    flexDirection: "column",
                    borderRadius: 14,
                    overflow: "hidden",
                    background: "rgba(36,38,44," + windowAlpha.toFixed(3) + ")",
                    backdropFilter: "blur(18px) saturate(1.2)",
                    WebkitBackdropFilter: "blur(18px) saturate(1.2)",
                    border: "1px solid rgba(255,255,255,0.12)",
                    boxShadow: "0 30px 80px rgba(0,0,0,0.45)",
                    transition: "background 0.25s",
                }}
            >
                <div style={{ position: "relative", height: 40, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", borderBottom: "1px solid " + LINE }}>
                    {tabs}
                    {width >= 520 && (
                        <div aria-hidden="true" style={{ position: "absolute", right: 12, top: 0, bottom: 0, display: "flex", alignItems: "center", gap: 14, color: DIM }}>
                            <svg width="10" height="10" viewBox="0 0 10 10"><path d="M1 5 H9" stroke="currentColor" strokeWidth="1.2" /></svg>
                            <svg width="10" height="10" viewBox="0 0 10 10"><rect x="1.5" y="1.5" width="7" height="7" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.2" /></svg>
                            <svg width="10" height="10" viewBox="0 0 10 10"><path d="M2 2 L8 8 M8 2 L2 8" stroke="currentColor" strokeWidth="1.2" /></svg>
                        </div>
                    )}
                </div>
                <div style={{ flex: 1, minHeight: 0, display: "flex" }}>
                    {width >= 520 && (
                        <div style={{ width: "27%", padding: "14px 12px", borderRight: "1px solid " + LINE, display: "flex", flexDirection: "column", gap: 6 }}>
                            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10, fontSize: 13, fontWeight: 700, color: INK }}>
                                <span style={{ width: 20, height: 20, borderRadius: 6, background: accent, display: "flex", alignItems: "center", justifyContent: "center", transition: "background 0.4s" }}>
                                    <span style={{ width: 9, height: 9, borderRadius: 2, border: "1.5px solid " + onColor(accent) }} />
                                </span>
                                CapKit
                            </div>
                            {nav.map((n) => {
                                const on = n.view === view
                                const itemStyle: React.CSSProperties = { textAlign: "left", fontFamily: FONT, fontSize: 11.5, fontWeight: 600, color: on ? INK : MUTED, padding: "7px 9px", borderRadius: 8, border: "1.5px solid " + (on ? accent : "transparent"), background: on ? tint(12) : "transparent", transition: "border-color 0.4s, background 0.4s, color 0.25s", whiteSpace: "nowrap" }
                                const nv = n.view
                                return nv ? (
                                    <button key={n.label} type="button" aria-pressed={on} onClick={() => setView(nv)} style={{ ...itemStyle, cursor: "pointer" }}>
                                        {n.label}
                                    </button>
                                ) : (
                                    <div key={n.label} style={itemStyle}>
                                        {n.label}
                                    </div>
                                )
                            })}
                        </div>
                    )}
                    <div style={{ position: "relative", flex: 1, minWidth: 0, padding: "14px 16px 0" }}>
                        <AnimatePresence mode="wait" initial={false}>
                            <motion.div
                                key={view}
                                initial={{ opacity: 0, y: 8 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: -6 }}
                                transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                                style={{ display: "flex", flexDirection: "column", gap: 12 }}
                            >
                                {view === "screenshots" ? screenshots : record}
                            </motion.div>
                        </AnimatePresence>
                    </div>
                </div>
            </div>
        </div>
    )

    const panel = (
        <div style={{ width: wide ? 324 : "100%", flexShrink: 0, boxSizing: "border-box", padding: 20, borderRadius: 18, background: "#1F2025", border: "1px solid " + LINE, display: "flex", flexDirection: "column", gap: 16 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <span style={{ fontSize: 13, fontWeight: 600, color: INK }}>Accent</span>
                <span style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 500, color: MUTED, fontVariantNumeric: "tabular-nums" }}>
                    <span style={{ width: 8, height: 8, borderRadius: 8, background: accent }} />
                    {accent}
                </span>
            </div>
            <div role="radiogroup" aria-label="Accent colour" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {PRESETS.map((p) => {
                    const on = p.hex === accent
                    return (
                        <button
                            key={p.hex}
                            type="button"
                            role="radio"
                            aria-checked={on}
                            aria-label={p.name + (p === DEFAULT ? " (page default)" : "")}
                            title={p.name}
                            onClick={() => choose(p.hex)}
                            style={{ width: 28, height: 28, borderRadius: 28, padding: 0, cursor: "pointer", background: p.hex, border: "none", boxShadow: on ? "0 0 0 2px #1F2025, 0 0 0 4px " + p.hex : "inset 0 0 0 1px rgba(0,0,0,0.25)", display: "flex", alignItems: "center", justifyContent: "center", transition: "box-shadow 0.25s", outlineOffset: 4 }}
                        >
                            {on && (
                                <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke={onColor(p.hex)} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M2.5 6.2 L5 8.5 L9.5 3.5" />
                                </svg>
                            )}
                        </button>
                    )
                })}
                <label title="Custom colour" style={{ position: "relative", width: 28, height: 28, borderRadius: 28, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", color: MUTED, background: isPreset ? "transparent" : accent, border: isPreset ? "1px dashed rgba(255,255,255,0.3)" : "none", boxShadow: isPreset ? "none" : "0 0 0 2px #1F2025, 0 0 0 4px " + accent }}>
                    {isPreset && (
                        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
                            <path d="M6 2 V10 M2 6 H10" />
                        </svg>
                    )}
                    <input type="color" aria-label="Custom accent colour" value={accent.toLowerCase()} onChange={(e) => choose(e.target.value)} style={{ position: "absolute", inset: 0, opacity: 0, cursor: "pointer", width: "100%", height: "100%", border: "none", padding: 0 }} />
                </label>
            </div>
            <div style={{ height: 1, background: LINE }} />
            <label style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <span style={{ display: "flex", justifyContent: "space-between", fontSize: 13, fontWeight: 600, color: INK }}>
                    Glass strength
                    <span style={{ color: MUTED, fontWeight: 500, fontVariantNumeric: "tabular-nums" }}>{glass}%</span>
                </span>
                <input type="range" min={0} max={100} value={glass} onChange={(e) => setGlass(Number(e.target.value))} aria-label="Glass strength" style={{ width: "100%", accentColor: accent, cursor: "pointer" }} />
            </label>
            <p style={{ margin: 0, fontSize: 12, lineHeight: 1.55, color: DIM }}>Presets match the app. Pick one and this page follows, slightly toned down for reading.</p>
            <button type="button" onClick={reset} style={{ alignSelf: "flex-start", fontFamily: FONT, fontSize: 12, fontWeight: 600, color: INK, background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 8, padding: "7px 12px", cursor: "pointer" }}>
                Reset to default
            </button>
        </div>
    )

    return (
        <div ref={ref} style={{ width: "100%", height: "100%", display: "flex", flexDirection: wide ? "row" : "column", gap: 16, fontFamily: FONT, ...props.style }}>
            {mock}
            {panel}
        </div>
    )
}
