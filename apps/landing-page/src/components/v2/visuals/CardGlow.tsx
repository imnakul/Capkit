"use client";

import * as React from "react"
import { useEffect, useRef } from "react"

interface Props {
    radius: number
    intensity: number
    style?: React.CSSProperties
}

const ACC = "var(--token-e8nrHowCo, #E2774F)"
const IRIS = "#8F8CF2"
const CYAN = "#6CCFDC"
const DRIFT = 0.05 // how slowly the lit area drifts toward the pointer inside a card
const FADE = 0.1 // fade-in/out speed per frame

// Each card owns its light: it appears where the pointer enters, drifts slowly while the
// pointer stays, and fades out in place on leave. It never travels between cards.
interface Card {
    el: HTMLDivElement
    inside: boolean
    lx: number
    ly: number
    tx: number
    ty: number
    a: number
}
const cards = new Set<Card>()
let attached = false
let raf = 0
let px = -1e5
let py = -1e5

function tick(): void {
    raf = 0
    let busy = false
    const reads: { c: Card; r: DOMRect }[] = []
    cards.forEach((c) => reads.push({ c, r: c.el.getBoundingClientRect() }))
    for (const { c, r } of reads) {
        const hit = px >= r.left && px <= r.right && py >= r.top && py <= r.bottom
        if (hit) {
            c.tx = px - r.left
            c.ty = py - r.top
            if (!c.inside) {
                // Light up where the pointer came in, rather than sliding in from elsewhere.
                c.lx = c.tx
                c.ly = c.ty
            }
        }
        c.inside = hit
        const target = hit ? 1 : 0
        c.a += (target - c.a) * FADE
        if (Math.abs(target - c.a) < 0.005) c.a = target
        if (hit) {
            c.lx += (c.tx - c.lx) * DRIFT
            c.ly += (c.ty - c.ly) * DRIFT
        }
        if (c.a !== target || (hit && (Math.abs(c.tx - c.lx) > 0.5 || Math.abs(c.ty - c.ly) > 0.5))) busy = true
        c.el.style.setProperty("--ga", c.a.toFixed(3))
        c.el.style.setProperty("--gx", c.lx.toFixed(1) + "px")
        c.el.style.setProperty("--gy", c.ly.toFixed(1) + "px")
    }
    if (busy) raf = requestAnimationFrame(tick)
}
function kick(): void {
    if (!raf) raf = requestAnimationFrame(tick)
}
function onMove(e: PointerEvent): void {
    if (e.pointerType === "touch") return
    px = e.clientX
    py = e.clientY
    kick()
}
function onLeave(): void {
    px = -1e5
    py = -1e5
    kick()
}
function add(el: HTMLDivElement): () => void {
    const c: Card = { el, inside: false, lx: 0, ly: 0, tx: 0, ty: 0, a: 0 }
    cards.add(c)
    if (!attached && typeof window !== "undefined") {
        window.addEventListener("pointermove", onMove, { passive: true })
        window.addEventListener("scroll", kick, { passive: true })
        document.documentElement.addEventListener("pointerleave", onLeave)
        attached = true
    }
    return () => {
        cards.delete(c)
        if (attached && cards.size === 0) {
            window.removeEventListener("pointermove", onMove)
            window.removeEventListener("scroll", kick)
            document.documentElement.removeEventListener("pointerleave", onLeave)
            attached = false
        }
    }
}

/**
 * Card light: the card lights up softly where the pointer is, with a faintly lit edge.
 * The light belongs to the card, fading in and out in place. Pointer events pass through.
 */
export function CardGlow(props: Props): React.ReactElement {
    const { radius = 16, intensity = 1, style } = props
    const ref = useRef<HTMLDivElement>(null)

    useEffect(() => {
        const el = ref.current
        if (!el) return
        return add(el)
    }, [])

    const g = Math.round(9 * intensity)
    // A small, soft brightening under the cursor: a faint white core with a hint of accent, no wide spotlight.
    const fill = "radial-gradient(130px circle at var(--gx, 50%) var(--gy, 0%), color-mix(in srgb, #ffffff " + Math.round(5 * intensity) + "%, transparent) 0%, color-mix(in srgb, " + ACC + " " + g + "%, transparent) 35%, transparent 100%)"
    const ring = "radial-gradient(110px circle at var(--gx, 50%) var(--gy, 0%), color-mix(in srgb, " + ACC + " 70%, #ffffff) 0%, color-mix(in srgb, " + ACC + " 45%, " + IRIS + ") 45%, color-mix(in srgb, " + IRIS + " 55%, " + CYAN + ") 70%, transparent 100%)"

    return (
        <div ref={ref} aria-hidden="true" style={{ position: "relative", width: "100%", height: "100%", pointerEvents: "none", borderRadius: radius, ...style }}>
            <div style={{ position: "absolute", inset: 0, borderRadius: radius, background: fill, mixBlendMode: "screen", opacity: "var(--ga, 0)" as unknown as number }} />
            <div
                style={{
                    position: "absolute",
                    inset: 0,
                    borderRadius: radius,
                    padding: 1,
                    background: ring,
                    WebkitMask: "linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)",
                    WebkitMaskComposite: "xor",
                    mask: "linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0)",
                    // Assertion: React types opacity as number, but a CSS variable string is valid at runtime.
                    opacity: "calc(var(--ga, 0) * 0.5)" as unknown as number,
                }}
            />
        </div>
    )
}
