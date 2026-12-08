"use client";

import * as React from "react"
import { useEffect, useRef, useState } from "react"
import { useInView, useReducedMotion } from "framer-motion"

interface Props {
    color: string
    cell: number
    intensity: number
    speed: number
    flip: boolean
    style?: React.CSSProperties
}

// 4x4 Bayer matrix, normalised to (0, 1) thresholds.
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16)
const SUB = 3
const FPS = 30

function toRgb(input: string): [number, number, number] {
    const hex = /#([0-9a-f]{6})/i.exec(input)
    if (hex) {
        const n = parseInt(hex[1], 16)
        return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
    }
    const rgb = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i.exec(input)
    if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])]
    return [255, 90, 31]
}

function resolveColor(input: string, el: HTMLElement): string {
    const m = /var\((--[^,)\s]+)/.exec(input)
    if (!m) return input
    const v = getComputedStyle(el).getPropertyValue(m[1]).trim()
    return v || input
}

function smooth(a: number, b: number, x: number): number {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)
}

function orb(u: number, v: number, cu: number, cv: number, aspect: number, k: number): number {
    const dx = (u - cu) * aspect
    const dy = v - cv
    return Math.exp(-(dx * dx + dy * dy) * k)
}

function field(u: number, v: number, aspect: number, t: number, intensity: number): number {
    // Two corner glows and a faint top arc; the centre stays clear for the headline.
    const drift = Math.sin(t * 0.35) * 0.04
    const left = orb(u, v, 0.02 + drift, -0.08, aspect, 2.6)
    const right = orb(u, v, 0.98 - drift, -0.08, aspect, 2.6)
    const arc = orb(u, v, 0.5, -0.55, aspect, 1.4) * 0.55
    const base = Math.max(left, right, arc)
    const waves = 0.12 * Math.sin(u * 9 + t * 0.7 + Math.sin(v * 4 - t * 0.45) * 1.8) + 0.08 * Math.sin(v * 13 - t * 0.55 + u * 5)
    const cx = ((u - 0.5) * aspect) / 0.75
    const cy = (v - 0.42) / 0.34
    const clear = 1 - smooth(0.0, 1.0, Math.exp(-(cx * cx + cy * cy)) * 1.6)
    const fade = 1 - smooth(0.35, 0.85, v)
    return (base * intensity + waves * base) * clear * fade
}

export function Dither(props: Props): React.ReactElement {
    const { color = "#FF5A1F", cell = 4.5, intensity = 0.95, speed = 1, flip = false, style } = props
    const wrap = useRef<HTMLDivElement>(null)
    const canvas = useRef<HTMLCanvasElement>(null)
    const inView = useInView(wrap, { amount: 0.05 })
    const reduce = useReducedMotion()
    const animate = inView && !reduce
    const [tick, setTick] = useState(0)

    useEffect(() => {
        const bump = (): void => setTick((t) => t + 1)
        window.addEventListener("capkit-accent", bump)
        return () => window.removeEventListener("capkit-accent", bump)
    }, [])

    useEffect(() => {
        const el = wrap.current
        const cv = canvas.current
        if (!el || !cv) return
        const ctx = cv.getContext("2d")
        if (!ctx) return
        const [r, g, b] = toRgb(resolveColor(color, el))
        let cols = 0
        let rows = 0
        let img: ImageData | null = null
        let raf = 0
        let last = 0
        const start = performance.now()

        const resize = (): void => {
            const w = el.clientWidth
            const h = el.clientHeight
            cols = Math.max(1, Math.ceil(w / cell))
            rows = Math.max(1, Math.ceil(h / cell))
            cv.width = cols * SUB
            cv.height = rows * SUB
            img = ctx.createImageData(cv.width, cv.height)
        }

        const draw = (t: number): void => {
            if (!img) return
            const data = img.data
            data.fill(0)
            const aspect = cols / Math.max(1, rows)
            const stride = cols * SUB
            for (let y = 0; y < rows; y++) {
                const v = flip ? 1 - (y + 0.5) / rows : (y + 0.5) / rows
                for (let x = 0; x < cols; x++) {
                    const val = field((x + 0.5) / cols, v, aspect, t, intensity)
                    if (val <= 0.02) continue
                    const thr = BAYER[(y & 3) * 4 + (x & 3)]
                    let a = 0
                    if (val > thr) a = 200
                    else if (val * 1.8 > thr) a = 46
                    if (!a) continue
                    for (let sy = 0; sy < SUB - 1; sy++) {
                        let i = ((y * SUB + sy) * stride + x * SUB) * 4
                        for (let sx = 0; sx < SUB - 1; sx++) {
                            data[i] = r
                            data[i + 1] = g
                            data[i + 2] = b
                            data[i + 3] = a
                            i += 4
                        }
                    }
                }
            }
            ctx.putImageData(img, 0, 0)
        }

        resize()
        draw(0)
        const ro = new ResizeObserver(() => {
            resize()
            draw(((performance.now() - start) / 1000) * speed)
        })
        ro.observe(el)

        if (animate) {
            const loop = (now: number): void => {
                raf = requestAnimationFrame(loop)
                if (now - last < 1000 / FPS) return
                last = now
                draw(((now - start) / 1000) * speed)
            }
            raf = requestAnimationFrame(loop)
        }
        return () => {
            cancelAnimationFrame(raf)
            ro.disconnect()
        }
    }, [animate, color, cell, intensity, speed, flip, tick])

    return (
        <div ref={wrap} aria-hidden="true" style={{ position: "relative", width: "100%", height: "100%", overflow: "hidden", pointerEvents: "none", ...style }}>
            <canvas ref={canvas} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", imageRendering: "pixelated" }} />
        </div>
    )
}
